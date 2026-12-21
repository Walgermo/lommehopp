/**
 * Unified playtesting hook (`window.__GAME__`).
 *
 * Read-only inspection is always available so production preview on :4174
 * can wait for ready and sample state. Named-scene jumps and screenshot
 * holds require `?debug=1`.
 */

const RUN_KEYS = [
  'x',
  'y',
  's',
  'v',
  'vx',
  'tick',
  'status',
  'phase',
  'yaw',
  'pitch',
  'roll',
  'air',
  'crash',
  'crashAt',
  'done',
  'success',
  'score',
  'entryAt',
  'exitAt',
  'took',
]

const SUBSYSTEM_HOOKS = [
  ['pass', '__LOMMEHOPP_PASS__'],
  ['mirror', '__LOMMEHOPP_MIRROR__'],
  ['reflection', '__LOMMEHOPP_REFLECTION__'],
  ['ssr', '__LOMMEHOPP_SSR__'],
  ['water', '__LOMMEHOPP_WATER__'],
  ['dynamicGi', '__LOMMEHOPP_DYNAMIC_GI__'],
]

/**
 * @param {string} [search]
 */
export function debugEnabled(search = typeof location !== 'undefined' ? location.search : '') {
  const value = new URLSearchParams(search).get('debug')
  return value === '1' || value === 'true' || value === 'on'
}

/**
 * @param {object | null | undefined} run
 */
export function snapshotRun(run) {
  if (!run || typeof run !== 'object') return null
  const out = {}
  for (const key of RUN_KEYS) {
    if (key in run) out[key] = run[key]
  }
  return out
}

/**
 * @param {{ fov?: number, aspect?: number, position?: { toArray?: () => number[] }, quaternion?: { toArray?: () => number[] } } | null | undefined} camera
 */
export function cameraSnapshot(camera) {
  if (!camera) return null
  return {
    fov: camera.fov ?? null,
    aspect: camera.aspect ?? null,
    position: camera.position?.toArray?.() ?? null,
    quaternion: camera.quaternion?.toArray?.() ?? null,
  }
}

/**
 * @param {HTMLCanvasElement | null | undefined} canvas
 * @param {{ info?: { render?: object, memory?: object } } | null | undefined} renderer
 */
export function collectPerf(canvas, renderer) {
  const hooks = {}
  if (typeof window !== 'undefined') {
    for (const [name, key] of SUBSYSTEM_HOOKS) {
      const hook = window[key]
      if (!hook) continue
      hooks[name] = hook.stats ?? hook
    }
  }
  return {
    backend: canvas?.dataset?.rendererBackend ?? null,
    api: canvas?.dataset?.rendererApi ?? null,
    preference: canvas?.dataset?.rendererPreference ?? null,
    threeRevision: canvas?.dataset?.threeRevision ?? null,
    render: renderer?.info?.render ? { ...renderer.info.render } : null,
    memory: renderer?.info?.memory ? { ...renderer.info.memory } : null,
    hooks,
  }
}

/**
 * @param {object} adapter
 * @param {string} adapter.mode
 * @param {() => boolean} adapter.ready
 * @param {() => object} adapter.state
 * @param {() => object | null} [adapter.camera]
 * @param {() => HTMLCanvasElement | null} [adapter.canvas]
 * @param {() => object | null} [adapter.renderer]
 * @param {string[]} [adapter.scenes]
 * @param {(name: string) => object} [adapter.setScene]
 * @param {(held: boolean) => void} [adapter.setPaused]
 * @param {() => boolean} [adapter.motionBlur]
 * @param {(on: boolean) => void} [adapter.setMotionBlur]
 * @param {object[]} [adapter.bookmarks]
 */
export function installGameDebug(adapter) {
  if (typeof window === 'undefined') return null
  const writable = debugEnabled()
  const api = {
    get mode() {
      return adapter.mode
    },
    get ready() {
      return Boolean(adapter.ready?.())
    },
    get debug() {
      return writable
    },
    get state() {
      return adapter.state?.() ?? null
    },
    get camera() {
      return adapter.camera?.() ?? null
    },
    get perf() {
      return collectPerf(adapter.canvas?.(), adapter.renderer?.())
    },
    get scenes() {
      return adapter.scenes ? [...adapter.scenes] : []
    },
    get bookmarks() {
      return adapter.bookmarks ? [...adapter.bookmarks] : []
    },
    get motionBlur() {
      return adapter.motionBlur ? Boolean(adapter.motionBlur()) : null
    },
    async waitReady(timeoutMs = 30000) {
      const start = Date.now()
      while (!api.ready) {
        if (Date.now() - start > timeoutMs) throw new Error('game not ready')
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      return api.state
    },
    setScene(name) {
      if (!writable) throw new Error('named scenes require ?debug=1')
      if (typeof adapter.setScene !== 'function') throw new Error('named scenes unavailable')
      // A named scene is a new frame. three r188 updates skeletons and shadow
      // maps once per camera and frame; with the draw loop held the frame never
      // advances, so a jump would draw with the previous scene's shadows.
      const renderer = /** @type {any} */ (adapter.renderer?.())
      renderer?.updateFrame?.()
      return adapter.setScene(name)
    },
    setPaused(held) {
      if (!writable) throw new Error('pause hold requires ?debug=1')
      if (typeof adapter.setPaused !== 'function') throw new Error('pause hold unavailable')
      adapter.setPaused(Boolean(held))
      return api.state
    },
    setMotionBlur(on) {
      if (!writable) throw new Error('motion blur toggle requires ?debug=1')
      if (typeof adapter.setMotionBlur !== 'function') throw new Error('motion blur toggle unavailable')
      adapter.setMotionBlur(Boolean(on))
      return api.motionBlur
    },
  }
  window.__GAME__ = api
  return api
}
