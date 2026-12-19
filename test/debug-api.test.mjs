import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cameraSnapshot,
  collectPerf,
  debugEnabled,
  installGameDebug,
  snapshotRun,
} from '../src/debug-api.js'

test('debugEnabled reads ?debug=', () => {
  assert.equal(debugEnabled(''), false)
  assert.equal(debugEnabled('?grafikk=kvalitet'), false)
  assert.equal(debugEnabled('?debug=1'), true)
  assert.equal(debugEnabled('?debug=true'), true)
  assert.equal(debugEnabled('?debug=on'), true)
  assert.equal(debugEnabled('?debug=0'), false)
})

test('snapshotRun copies inspectable fields only', () => {
  assert.equal(snapshotRun(null), null)
  assert.deepEqual(
    snapshotRun({ s: 12, tick: 4, status: 'running', secret: 9, nested: { a: 1 } }),
    { s: 12, tick: 4, status: 'running' },
  )
})

test('cameraSnapshot serialises pose', () => {
  assert.equal(cameraSnapshot(null), null)
  assert.deepEqual(
    cameraSnapshot({
      fov: 50,
      aspect: 1.6,
      position: { toArray: () => [1, 2, 3] },
      quaternion: { toArray: () => [0, 0, 0, 1] },
    }),
    { fov: 50, aspect: 1.6, position: [1, 2, 3], quaternion: [0, 0, 0, 1] },
  )
})

test('collectPerf reads canvas dataset and subsystem hooks', () => {
  const previous = globalThis.window
  globalThis.window = {
    __LOMMEHOPP_PASS__: { stats: { frames: 3 } },
    __LOMMEHOPP_WATER__: { reflection: 'ssr' },
  }
  try {
    const perf = collectPerf(
      { dataset: { rendererBackend: 'webgpu', rendererApi: 'webgpu' } },
      { info: { render: { calls: 4 }, memory: { geometries: 2 } } },
    )
    assert.equal(perf.backend, 'webgpu')
    assert.equal(perf.render.calls, 4)
    assert.equal(perf.memory.geometries, 2)
    assert.equal(perf.hooks.pass.frames, 3)
    assert.equal(perf.hooks.water.reflection, 'ssr')
  } finally {
    globalThis.window = previous
  }
})

test('installGameDebug exposes read API and gates writes', async () => {
  const previousWindow = globalThis.window
  const previousLocation = globalThis.location
  globalThis.window = {}
  globalThis.location = { search: '' }
  let paused = false
  let blur = true
  const storage = { shutter: 'yes' }
  const api = installGameDebug({
    mode: 'pond',
    ready: () => true,
    state: () => ({ phase: 'ready', paused }),
    camera: () => ({ follow: null, shot: '' }),
    canvas: () => ({ dataset: { rendererBackend: 'webgl' } }),
    renderer: () => null,
    scenes: ['ready', 'water'],
    setScene: (name) => ({ scene: name }),
    setPaused: (held) => {
      paused = held
    },
    motionBlur: () => blur,
    setMotionBlur: (on) => {
      blur = on
      storage.shutter = on ? 'yes' : 'no'
    },
  })
  try {
    assert.equal(window.__GAME__, api)
    assert.equal(api.mode, 'pond')
    assert.equal(api.ready, true)
    assert.equal(api.debug, false)
    assert.equal(api.motionBlur, true)
    assert.deepEqual(api.scenes, ['ready', 'water'])
    assert.throws(() => api.setScene('water'), /debug=1/)
    assert.throws(() => api.setPaused(true), /debug=1/)
    assert.equal(paused, false)
    assert.throws(() => api.setMotionBlur(false), /debug=1/)
    assert.equal(blur, true)
    assert.equal(storage.shutter, 'yes')
    assert.equal(api.motionBlur, true)
    assert.equal((await api.waitReady(200)).phase, 'ready')
  } finally {
    globalThis.window = previousWindow
    globalThis.location = previousLocation
  }
})

test('installGameDebug allows named scenes when debug is on', () => {
  const previousWindow = globalThis.window
  const previousLocation = globalThis.location
  globalThis.window = {}
  globalThis.location = { search: '?debug=1' }
  let blur = true
  const storage = { shutter: 'yes' }
  const api = installGameDebug({
    mode: 'park',
    ready: () => true,
    state: () => ({ phase: 'run' }),
    scenes: ['ready', 'lip'],
    setScene: (name) => ({ scene: name }),
    setPaused: () => {},
    motionBlur: () => blur,
    setMotionBlur: (on) => {
      blur = on
      storage.shutter = on ? 'yes' : 'no'
    },
  })
  try {
    assert.equal(api.debug, true)
    assert.deepEqual(api.setScene('lip'), { scene: 'lip' })
    assert.equal(api.setMotionBlur(false), false)
    assert.equal(blur, false)
    assert.equal(storage.shutter, 'no')
  } finally {
    globalThis.window = previousWindow
    globalThis.location = previousLocation
  }
})
