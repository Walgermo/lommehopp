import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { createAssets, parseModel, restoreFloatAttributes, PRIORITY } from '../src/core/assets.js'
import {
  BufferAttribute,
  BufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Group,
} from 'three'
import variants from '../src/core/asset-variants.json' with { type: 'json' }

const publicDir = new URL('../public/', import.meta.url).pathname

// A fake network: each URL resolves when the test releases it.
function network() {
  const calls = []
  const fetch = (url, init) => {
    let release
    const done = new Promise((resolve, reject) => {
      release = (bytes = new Uint8Array([1, 2, 3])) =>
        resolve({
          ok: true,
          headers: new Map([['content-length', String(bytes.length)]]),
          arrayBuffer: async () => bytes.buffer,
        })
      init.signal.addEventListener('abort', () => reject(init.signal.reason))
    })
    calls.push({ url, init, release: (b) => release(b) })
    return done
  }
  return { calls, fetch }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('Concurrent loads of one URL share a single request and result', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch })
  const a = assets.bytes('/a.bin')
  const b = assets.bytes('/a.bin')
  await tick()
  assert.equal(net.calls.length, 1)
  net.calls[0].release()
  assert.equal(await a, await b)
  assert.equal(assets.progress.done, 1)
  assert.equal(assets.progress.loaded, 3)
  // Cached: no new request.
  await assets.bytes('/a.bin')
  assert.equal(net.calls.length, 1)
})

// A real Response whose body streams `chunks`, as the browser's fetch returns.
function streamed(chunks, headers) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(Uint8Array.from(chunk))
      controller.close()
    },
  })
  return new Response(body, { headers })
}

// Vercel serves .glb files brotli-compressed and chunked, without a length.
test('A streamed response without Content-Length downloads whole', async () => {
  const assets = createAssets({
    fetch: async () =>
      streamed(
        [
          [1, 2, 3],
          [4, 5],
        ],
        { 'content-encoding': 'br' },
      ),
  })
  assert.deepEqual([...new Uint8Array(await assets.bytes('/hopper.glb'))], [1, 2, 3, 4, 5])
  const { loaded, total, done, failed } = assets.progress
  assert.deepEqual({ loaded, total, done, failed }, { loaded: 5, total: 5, done: 1, failed: 0 })
})

test('The Content-Length of a compressed response is not taken as the decoded size', async () => {
  const assets = createAssets({
    fetch: async () =>
      streamed(
        [
          [1, 2, 3],
          [4, 5],
        ],
        { 'content-encoding': 'br', 'content-length': '2' },
      ),
  })
  assert.deepEqual([...new Uint8Array(await assets.bytes('/hopper.glb'))], [1, 2, 3, 4, 5])
  const { loaded, total, done, failed } = assets.progress
  assert.deepEqual({ loaded, total, done, failed }, { loaded: 5, total: 5, done: 1, failed: 0 })
})

test('An uncompressed response with Content-Length reports progress per chunk', async () => {
  for (const encoding of [{}, { 'content-encoding': 'identity' }]) {
    const assets = createAssets({
      fetch: async () =>
        streamed(
          [
            [1, 2, 3],
            [4, 5],
          ],
          { 'content-length': '5', ...encoding },
        ),
    })
    const seen = []
    assets.onProgress(({ loaded, total }) => loaded && seen.push(`${loaded}/${total}`))
    assert.deepEqual([...new Uint8Array(await assets.bytes('/a.bin'))], [1, 2, 3, 4, 5])
    assert.deepEqual([...new Set(seen)], ['3/5', '5/5'])
  }
})

test('Downloads start by priority within the concurrency limit', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch, concurrency: 1 })
  assets.bytes('/first.bin', { priority: 'low' })
  assets.bytes('/low.bin', { priority: 'low' })
  assets.bytes('/critical.bin', { priority: 'critical' })
  assets.bytes('/normal.bin')
  await tick()
  assert.deepEqual(
    net.calls.map((c) => c.url),
    ['/first.bin'],
  )
  assert.equal(net.calls[0].init.priority, 'low')
  for (let i = 0; i < 3; i++) {
    net.calls.at(-1).release()
    await tick()
    await tick()
  }
  assert.deepEqual(
    net.calls.map((c) => c.url),
    ['/first.bin', '/critical.bin', '/normal.bin', '/low.bin'],
  )
  assert.equal(net.calls[1].init.priority, 'high')
  assert.ok(PRIORITY.critical < PRIORITY.low)
})

test('A shared download is cancelled only when every waiting caller aborts', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch })
  const one = new AbortController(),
    two = new AbortController()
  const a = assets.bytes('/big.bin', { signal: one.signal })
  const b = assets.bytes('/big.bin', { signal: two.signal })
  await tick()
  one.abort()
  await assert.rejects(a)
  assert.equal(net.calls[0].init.signal.aborted, false)
  two.abort()
  await assert.rejects(b)
  assert.equal(net.calls[0].init.signal.aborted, true)
  // The entry is gone: a later load requests it again.
  assets.bytes('/big.bin')
  await tick()
  assert.equal(net.calls.length, 2)
})

test('Releasing a scope disposes and evicts what only it owned', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch })
  const mode = assets.scope('mode')
  const shared = assets.bytes('/shared.bin', { scope: mode })
  assets.bytes('/shared.bin')
  const own = assets.bytes('/own.bin', { scope: mode })
  await tick()
  for (const c of net.calls) c.release()
  await Promise.all([shared, own])
  mode.release()
  assert.ok(assets.entries.has('bytes:/shared.bin'), 'still owned by the page')
  assert.ok(!assets.entries.has('bytes:/own.bin'))
})

test('settled() waits for urgent downloads, including ones they trigger', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch })
  let chained = false
  assets.bytes('/rider.glb', { priority: 'high' }).then(() => {
    assets.bytes('/lantern.glb', { priority: 'high' }).then(() => (chained = true))
  })
  assets.bytes('/music.webm', { priority: 'low' })
  let done = false
  assets.settled('high').then(() => (done = true))
  await tick()
  net.calls[0].release()
  await tick()
  await tick()
  assert.equal(done, false)
  net.calls.find((c) => c.url === '/lantern.glb').release()
  for (let i = 0; i < 6 && !done; i++) await tick()
  assert.ok(done && chained, 'low-priority music does not hold the warm-up')
})

test('Packed vertex attributes are restored to plain float32', () => {
  const geometry = new BufferGeometry()
  geometry.setAttribute('normal', new BufferAttribute(new Int16Array([0, 32767, 0]), 3, true))
  const interleaved = new InterleavedBuffer(new Float32Array([1, 2, 3, 0, 4, 5, 6, 0]), 4)
  geometry.setAttribute('position', new InterleavedBufferAttribute(interleaved, 3, 0))
  geometry.setAttribute('mask', new BufferAttribute(new Uint8Array([0, 1]), 1))
  const root = new Group().add(new Mesh(geometry))
  restoreFloatAttributes(root)
  assert.deepEqual([...geometry.attributes.normal.array], [0, 1, 0])
  assert.ok(geometry.attributes.position.array instanceof Float32Array)
  assert.deepEqual([...geometry.attributes.position.array], [1, 2, 3, 4, 5, 6])
  assert.ok(geometry.attributes.mask.array instanceof Uint8Array, 'non-normalized data is left alone')
})

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

test('Every model is meshopt-compressed and decodes to float geometry', async () => {
  const files = walk(publicDir).filter((f) => f.endsWith('.glb'))
  assert.ok(files.length > 20)
  for (const file of files) {
    const data = readFileSync(file)
    const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)))
    assert.ok(json.extensionsUsed?.includes('EXT_meshopt_compression'), file + ': run `npm run assets`')
  }
  const data = readFileSync(publicDir + 'hytta/feast.glb')
  const { scene } = await parseModel(new Uint8Array(data).buffer)
  let meshes = 0
  scene.traverse((node) => {
    if (!node.isMesh) return
    meshes++
    for (const attribute of Object.values(node.geometry.attributes)) {
      assert.ok(!attribute.isInterleavedBufferAttribute)
      if (attribute.normalized) assert.fail(node.name + ' kept a normalized attribute')
    }
    const n = node.geometry.attributes.normal
    const len = Math.hypot(n.getX(0), n.getY(0), n.getZ(0))
    assert.ok(Math.abs(len - 1) < 2e-3, 'normals stay unit length')
  })
  assert.ok(meshes > 10)
})

test('Every Opus variant sits next to its MP3', () => {
  for (const [mp3, kinds] of Object.entries(variants)) {
    assert.ok(statSync(publicDir + mp3.slice(1)).size > 0)
    if (kinds.opus)
      assert.ok(statSync(publicDir + kinds.opus.slice(1)).size < statSync(publicDir + mp3.slice(1)).size)
  }
})

test('Position rounding keeps float32 within the mantissa budget, and the alignment check finds a shift', async () => {
  const { roundPositions, bestLag } = await import('../tools/build-assets.mjs')
  const source = Float32Array.from([1.23456789, -0.000123, 0.5, 12.3456, 7.25, -3.1])
  const rounded = roundPositions(source, 16)
  for (let i = 0; i < source.length; i += 3) {
    const m = Math.max(...[0, 1, 2].map((c) => Math.abs(source[i + c])))
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(rounded[i + c] - source[i + c]) <= m * 2 ** -15)
  }
  const a = Float32Array.from({ length: 20000 }, (_, i) => Math.sin(i * 0.05) * Math.sin(i * 0.0021))
  const b = new Float32Array(a.length)
  b.set(a.subarray(0, a.length - 7), 7)
  assert.equal(bestLag(a, b, 4000, 2400, 48).lag, 7)
})

test('Low-priority downloads wait while anything urgent is in flight', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch })
  assets.bytes('/rider.glb', { priority: 'critical' })
  assets.bytes('/sound.mp3', { priority: 'low' })
  assets.bytes('/maps.webp')
  await tick()
  assert.deepEqual(
    net.calls.map((c) => c.url),
    ['/rider.glb', '/maps.webp'],
  )
  net.calls[0].release()
  await tick()
  await tick()
  assert.deepEqual(
    net.calls.map((c) => c.url),
    ['/rider.glb', '/maps.webp', '/sound.mp3'],
  )
})

test('Stalled low-priority downloads leave room for later scene assets', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch, concurrency: 3 })
  const sounds = ['a', 'b', 'c'].map((id) => assets.bytes('/' + id, { priority: 'low' }))
  const model = assets.bytes('/model', { priority: 'high' })
  assert.deepEqual(net.calls.map((c) => c.url), ['/a', '/b', '/model'])
  net.calls[2].release()
  await model
  await tick()
  assert.equal(net.calls.length, 3)
  net.calls[0].release()
  await tick()
  assert.equal(net.calls[3].url, '/c')
  net.calls[1].release()
  net.calls[3].release()
  await Promise.all(sounds)
})

test('Promoting a queued download immediately uses the reserved slot', async () => {
  const net = network()
  const assets = createAssets({ fetch: net.fetch, concurrency: 2 })
  const sound = assets.bytes('/sound', { priority: 'low' })
  const model = assets.bytes('/model', { priority: 'low' })
  assert.equal(net.calls.length, 1)
  const urgent = assets.bytes('/model', { priority: 'critical' })
  assert.equal(net.calls[1].init.priority, 'high')
  net.calls[1].release()
  assert.equal(await model, await urgent)
  net.calls[0].release()
  await sound
})
