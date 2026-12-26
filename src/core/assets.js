/**
 * Shared asset manager: one cache for every mode's models, textures and
 * sounds, as engines and the usual web loaders do it (a resource cache keyed
 * by URL with ref-counted owners):
 *
 * - one request per URL: concurrent and repeated loads share the in-flight
 *   promise and the parsed result;
 * - priorities: `critical` > `high` > `normal` > `low`, at most `CONCURRENCY`
 *   downloads at once, and the browser's own `fetch` priority hint;
 * - abortable: a load takes an AbortSignal; the download is cancelled once
 *   every caller waiting for it has aborted;
 * - progress: bytes received / expected over all downloads, for loading UI;
 * - lifetime: loads made through a `scope` are released together (mode exit);
 *   an entry whose last owner released it is disposed (GPU buffers,
 *   textures) and evicted. Loads without a scope live for the page.
 *
 * Models are glTF with EXT_meshopt_compression (tools/build-assets.mjs). The
 * meshopt decoder is a small WASM module embedded in its JS; the Basis
 * Universal transcoder for KTX2 textures is fetched only when the first
 * KTX2 texture is requested. Compressed vertex attributes are restored to
 * float32 by default, so code that reads, merges or edits geometry on the CPU
 * sees exactly what it saw with the uncompressed files.
 */
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import variants from './asset-variants.json' with { type: 'json' }

export const PRIORITY = { critical: 0, high: 1, normal: 2, low: 3 }
const bitmapKey = (options) => (options.bitmap ? ':' + JSON.stringify(options.bitmap) : '')
export const CONCURRENCY = 6
// Where tools/build-assets.mjs copies three's Basis transcoder (js + wasm).
const TRANSCODER_PATH = '/basis/'

/** Replace normalized-integer and interleaved vertex attributes by plain float32 copies. */
export function restoreFloatAttributes(root) {
  root.traverse((node) => {
    const geometry = node.geometry
    if (!geometry?.attributes) return
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const packed =
        attribute.isInterleavedBufferAttribute ||
        (attribute.normalized && !(attribute.array instanceof Float32Array))
      if (!packed) continue
      const { count, itemSize } = attribute
      const array = new Float32Array(count * itemSize)
      for (let i = 0; i < count; i++)
        for (let c = 0; c < itemSize; c++) array[i * itemSize + c] = attribute.getComponent(i, c)
      geometry.setAttribute(name, new T.BufferAttribute(array, itemSize))
    }
  })
  return root
}

let gltf, ktx2, renderer
/** A glTF loader that reads the compressed files (tests and tools that add plugins). */
export const createGLTFLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
/** The one configured glTF loader (meshopt decoder; KTX2 once a texture needs it). */
export function gltfLoader() {
  return (gltf ??= createGLTFLoader())
}

/** Renderers register themselves so KTX2 transcodes to a format the GPU supports. */
export function useRenderer(value) {
  renderer = value
  ktx2?.then((loader) => loader.detectSupport(value))
}

function ktx2Loader() {
  return (ktx2 ??= import('three/addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) => {
    const loader = new KTX2Loader().setTranscoderPath(TRANSCODER_PATH)
    if (renderer) loader.detectSupport(renderer)
    gltfLoader().setKTX2Loader(loader)
    return loader
  }))
}

// glTF JSON chunk of a GLB, for extension checks before parsing.
function glbJSON(bytes) {
  const view = new DataView(bytes)
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return ''
  return new TextDecoder().decode(new Uint8Array(bytes, 20, view.getUint32(12, true)))
}

/**
 * Parse a glTF/GLB buffer with the shared loader (tests and tools use this
 * directly on files read from disk).
 * @param {ArrayBuffer} bytes
 * @param {{ path?: string, float?: boolean }} [options]
 */
export async function parseModel(bytes, { path = '', float = true } = {}) {
  if (glbJSON(bytes).includes('KHR_texture_basisu')) await ktx2Loader()
  const model = await gltfLoader().parseAsync(bytes, path)
  if (float) restoreFloatAttributes(model.scene)
  return model
}

function disposeValue(value) {
  if (!value) return
  if (value.isTexture || value.isBufferGeometry || value.isMaterial) return value.dispose()
  if (typeof value.close === 'function') return value.close() // ImageBitmap
  if (value instanceof ArrayBuffer || typeof value.getChannelData === 'function') return
  const root = value.scene ?? (value.isObject3D ? value : null)
  root?.traverse((node) => {
    node.geometry?.dispose()
    for (const material of [node.material].flat())
      if (material) {
        for (const key in material) if (material[key]?.isTexture) material[key].dispose()
        material.dispose()
      }
  })
}

/**
 * @param {{ fetch?: typeof fetch, concurrency?: number }} [options]
 */
export function createAssets({
  fetch: get = (input, init) => globalThis.fetch(input, init),
  concurrency = CONCURRENCY,
} = {}) {
  /** @type {Map<string, any>} */
  const entries = new Map()
  const queue = []
  let active = 0
  const progress = { loaded: 0, total: 0, active: 0, queued: 0, done: 0, failed: 0 }
  const listeners = new Set()
  const contexts = new WeakMap()
  let contextCount = 0
  const notify = () => {
    progress.active = active
    progress.queued = queue.length
    for (const listener of listeners) listener(progress)
  }

  // Low-priority downloads (sound effects, scenery that can pop in) wait
  // until nothing more urgent is downloading or queued.
  // Leave one slot for scene assets requested after slow sound effects start.
  const lowLimit = Math.max(1, concurrency - 1)
  let urgent = 0
  function pump() {
    while (active < concurrency && queue.length) {
      queue.sort((a, b) => a.priority - b.priority || a.order - b.order)
      if (queue[0].priority >= PRIORITY.low && (urgent > 0 || active >= lowLimit)) break
      const job = queue.shift()
      const counts = job.priority <= PRIORITY.high
      active++
      if (counts) urgent++
      job.run().finally(() => {
        active--
        if (counts) urgent--
        pump()
        notify()
      })
    }
    notify()
  }

  let order = 0
  // Download bytes with priority, progress and a shared abort controller.
  function download(url, entry) {
    return new Promise((resolve, reject) => {
      const job = {
        priority: entry.priority,
        order: order++,
        run: async () => {
          if (entry.controller.signal.aborted) return reject(entry.controller.signal.reason)
          try {
            const response = await get(url, {
              signal: entry.controller.signal,
              priority:
                entry.priority <= PRIORITY.high ? 'high' : entry.priority >= PRIORITY.low ? 'low' : 'auto',
            })
            if (!response.ok) throw new Error(url + ': HTTP ' + response.status)
            // The body arrives decoded, so the length of a compressed response
            // says nothing about it. Vercel compresses .glb and sends no length.
            const encoding = response.headers?.get?.('content-encoding') || 'identity'
            const expected =
              encoding === 'identity' ? Number(response.headers?.get?.('content-length')) || 0 : 0
            progress.total += expected
            let received = 0
            let bytes
            // getReader() locks the body: take it only when it will be used.
            const reader = expected ? response.body?.getReader?.() : null
            if (reader) {
              const out = new Uint8Array(expected)
              for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                if (received + value.length > out.length) throw new Error(url + ': longer than its length')
                out.set(value, received)
                received += value.length
                progress.loaded += value.length
                notify()
              }
              bytes = received === expected ? out.buffer : out.slice(0, received).buffer
            } else {
              bytes = await response.arrayBuffer()
              received = bytes.byteLength
              progress.loaded += received
              progress.total += received - expected
            }
            progress.done++
            resolve(bytes)
          } catch (error) {
            progress.failed++
            reject(error)
          }
        },
      }
      queue.push(job)
      entry.job = job
      pump()
    })
  }

  /**
   * Load (or join) the entry for `key`. `make(bytes)` turns the downloaded
   * bytes into the cached value.
   * @param {string} key
   * @param {string | ((entry: any) => Promise<any>)} url A URL to download, or a function producing the source value.
   * @param {(source: any) => any} make
   * @param {{ priority?: string, signal?: AbortSignal, scope?: any }} [options]
   */
  function load(key, url, make, { priority = 'normal', signal, scope } = {}) {
    const rank = PRIORITY[priority] ?? PRIORITY.normal
    let entry = entries.get(key)
    if (!entry) {
      entry = {
        key,
        refs: 0,
        waiting: 0,
        priority: rank,
        controller: new AbortController(),
        owners: new Set(),
      }
      entries.set(key, entry)
      entry.promise = (typeof url === 'function' ? url(entry) : download(url, entry))
        .then(make)
        .then((value) => (entry.value = value))
        .catch((error) => {
          if (entries.get(key) === entry) entries.delete(key)
          throw error
        })
    } else if (rank < entry.priority) {
      // A more urgent caller promotes a queued download.
      entry.priority = rank
      if (entry.job) {
        entry.job.priority = rank
        if (queue.includes(entry.job)) pump()
      }
    }
    entry.refs++
    if (scope) {
      entry.owners.add(scope)
      scope.entries.add(entry)
    }
    if (!signal) return entry.promise
    // Only cancel the shared download when every waiting caller has aborted.
    entry.waiting++
    return new Promise((resolve, reject) => {
      const abort = () => {
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        if (--entry.waiting === 0 && entry.value === undefined && entry.refs <= 1) {
          entry.controller.abort()
          entries.delete(key)
        }
        entry.refs--
      }
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort, { once: true })
      entry.promise.then(
        (value) => {
          signal.removeEventListener('abort', abort)
          entry.waiting--
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', abort)
          entry.waiting--
          reject(error)
        },
      )
    })
  }

  function release(entry, scope) {
    entry.owners.delete(scope)
    if (--entry.refs > 0 || entries.get(entry.key) !== entry) return
    entries.delete(entry.key)
    if (entry.value === undefined) entry.controller.abort()
    else disposeValue(entry.value)
  }

  /** @param {string} url */
  const resolveVariant = (url, kind) => variants[url]?.[kind]

  const api = {
    progress,
    entries,
    /** @param {(p: typeof progress) => void} listener */
    onProgress(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Raw bytes (shared; do not detach or modify). */
    bytes(url, options) {
      return load('bytes:' + url, url, (bytes) => bytes, options)
    },
    /** Warm the cache without holding a reference (critical-path hints). */
    prefetch(url, priority = 'low') {
      const entry = entries.get('bytes:' + url)
      if (entry) return entry.promise
      return load('bytes:' + url, url, (bytes) => bytes, { priority }).catch(() => null)
    },
    /**
     * A parsed glTF, shared by every caller: clone what you modify.
     * @param {string} url
     * @param {{ priority?: string, signal?: AbortSignal, scope?: object, float?: boolean, private?: boolean }} [options]
     */
    model(url, options = {}) {
      const float = options.float ?? true
      const path = url.slice(0, url.lastIndexOf('/') + 1)
      const parse = (bytes) => parseModel(bytes, { path, float })
      // A private copy for callers that edit materials or geometry in place;
      // the download is still shared.
      if (options.private) return api.bytes(url, options).then(parse)
      return load('model:' + url + (float ? '' : ':packed'), url, parse, options)
    },
    /**
     * A colour or data texture. Uses the KTX2 variant the asset build made, if any.
     * @param {string} url
     * @param {{ priority?: string, signal?: AbortSignal, scope?: object, bitmap?: ImageBitmapOptions }} [options]
     */
    texture(url, options = {}) {
      const compressed = resolveVariant(url, 'ktx2')
      if (compressed)
        return load(
          'texture:' + compressed,
          compressed,
          async (bytes) => {
            const loader = await ktx2Loader()
            return new Promise((ok, fail) => loader.parse(bytes, ok, fail))
          },
          options,
        )
      return load(
        'texture:' + url + bitmapKey(options),
        () => api.image(url, options),
        (image) => {
          const texture = new T.Texture(image)
          // ImageBitmaps are already oriented (imageOrientation); see three's ImageBitmapLoader.
          if (options.bitmap) texture.flipY = false
          texture.needsUpdate = true
          return texture
        },
        options,
      )
    },
    /**
     * A decoded image: an <img> like TextureLoader's, or an ImageBitmap with `bitmap` options.
     * @param {string} url
     * @param {{ priority?: string, signal?: AbortSignal, scope?: object, bitmap?: ImageBitmapOptions }} [options]
     */
    image(url, options = {}) {
      return load(
        'image:' + url + bitmapKey(options),
        url,
        async (bytes) => {
          const blob = new Blob([bytes])
          if (options.bitmap) return createImageBitmap(blob, options.bitmap)
          const image = new Image()
          const src = URL.createObjectURL(blob)
          try {
            image.src = src
            await image.decode()
          } finally {
            URL.revokeObjectURL(src)
          }
          return image
        },
        options,
      )
    },
    /**
     * Decoded audio for one AudioContext (the bytes are shared between contexts).
     * @param {string} url
     * @param {BaseAudioContext} context
     */
    audio(url, context, options = {}) {
      if (!contexts.has(context)) contexts.set(context, ++contextCount)
      const { priority, signal } = options
      return load(
        'audio:' + url + '#' + contexts.get(context),
        () => api.bytes(url, { priority, signal }),
        // decodeAudioData detaches its input: hand it a copy of the shared bytes.
        (bytes) => context.decodeAudioData(bytes.slice(0)),
        options,
      )
    },
    /** URL for a streamed <audio> track: the Opus variant where the browser plays it. */
    media(url) {
      const opus = resolveVariant(url, 'opus')
      return opus && canPlayOpus() ? opus : url
    },
    /**
     * Resolves once no download at `priority` or more urgent is pending,
     * including ones started by those that finish meanwhile (or after
     * `timeout` ms). Shader warm-up waits for this, so a model requested
     * while the scene is built is compiled with it.
     */
    settled(priority = 'high', timeout = 15000) {
      const rank = PRIORITY[priority] ?? PRIORITY.high
      const end = Date.now() + timeout
      const wait = () => {
        const pending = [...entries.values()].filter((e) => e.value === undefined && e.priority <= rank)
        if (!pending.length || Date.now() >= end) return Promise.resolve()
        let timer
        const expire = new Promise((resolve) => (timer = setTimeout(resolve, end - Date.now())))
        return Promise.race([Promise.all(pending.map((e) => e.promise.catch(() => {}))), expire])
          .finally(() => clearTimeout(timer))
          .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
          .then(wait)
      }
      return wait()
    },
    /** Owner for loads that end together (a mode, a room). */
    scope(name = 'scope') {
      const scope = {
        name,
        entries: new Set(),
        load: (kind, url, options) => api[kind](url, { ...options, scope }),
        release() {
          for (const entry of scope.entries) release(entry, scope)
          scope.entries.clear()
        },
      }
      return scope
    },
  }

  return api
}

let opus
function canPlayOpus() {
  if (opus !== undefined) return opus
  try {
    opus =
      typeof document !== 'undefined' &&
      document.createElement('audio').canPlayType('audio/webm; codecs="opus"') === 'probably'
  } catch {
    opus = false
  }
  return opus
}

/** The page's asset manager. */
export const assets = createAssets()
if (typeof window !== 'undefined') window.__LOMMEHOPP_ASSETS__ = assets
