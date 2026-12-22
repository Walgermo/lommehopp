import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { prewarm, settleGpu } from '../src/gpu/prewarm.js'
import { excludeFromPass } from '../src/gpu/pass-exclusion.js'
import { warmupStates } from '../src/effect-warmup.js'

function setup() {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera()
  const shown = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicNodeMaterial())
  const spray = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicNodeMaterial())
  spray.visible = false
  const debris = new T.Group()
  debris.visible = false
  const shard = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicNodeMaterial())
  debris.add(shard)
  const lamp = new T.SpotLight()
  lamp.visible = false
  const mirrorOnly = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicNodeMaterial())
  mirrorOnly.visible = false
  mirrorOnly.layers.set(3)
  const skipped = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicNodeMaterial())
  skipped.visible = false
  skipped.userData.prewarm = false
  scene.add(shown, spray, debris, lamp, mirrorOnly, skipped)
  const seen = []
  const renderer = {
    render(s, cam) {
      const visible = []
      s.traverseVisible((o) => o.isMesh && o.layers.test(cam.layers) && visible.push(o))
      seen.push({ visible, culled: visible.map((o) => o.frustumCulled) })
    },
  }
  return { scene, camera, renderer, seen, spray, shard, debris, lamp, mirrorOnly, skipped, shown }
}

test('prewarm reveals hidden objects during each render and restores them', async () => {
  const t = setup()
  const result = await prewarm(t.renderer, {
    scenes: [t.scene],
    draws: [() => t.renderer.render(t.scene, t.camera), () => t.renderer.render(t.scene, t.camera)],
  })
  assert.equal(result.draws, 2)
  for (const { visible, culled } of t.seen) {
    assert.ok(visible.includes(t.spray) && visible.includes(t.shard), 'hidden effects are drawn')
    assert.ok(!visible.includes(t.mirrorOnly), 'other layers are left to their own cameras')
    assert.ok(!visible.includes(t.skipped), 'userData.prewarm = false opts out')
    assert.ok(culled.every((c) => c === false), 'frustum culling is off while warming')
  }
  assert.equal(t.spray.visible, false)
  assert.equal(t.debris.visible, false)
  assert.equal(t.lamp.visible, false, 'lights keep their state: the light set is part of every key')
  assert.equal(t.shown.frustumCulled, true)
  assert.ok(!Object.hasOwn(t.renderer, 'render') || typeof t.renderer.render === 'function')
})

test('prewarm leaves objects a pass excludes hidden, and shows them in the next pass', async () => {
  const t = setup()
  await prewarm(t.renderer, {
    scenes: [t.scene],
    draws: [
      () => {
        // A mirror pass: neither the water it feeds nor the idle spray belongs in it.
        const restore = excludeFromPass([t.shown, t.debris, null])
        try {
          t.renderer.render(t.scene, t.camera)
        } finally {
          restore()
        }
        t.renderer.render(t.scene, t.camera)
      },
    ],
  })
  const [mirror, picture] = t.seen
  assert.ok(!mirror.visible.includes(t.shown) && !mirror.visible.includes(t.shard))
  assert.ok(mirror.visible.includes(t.spray), 'other hidden effects are still warmed in the mirror')
  assert.ok(picture.visible.includes(t.shown) && picture.visible.includes(t.shard))
  assert.equal(t.shown.visible, true)
  assert.equal(t.debris.visible, false)
})

test('a failing draw is skipped and state is still restored', async () => {
  const t = setup()
  const result = await prewarm(t.renderer, {
    scenes: [t.scene],
    draws: [
      () => {
        t.renderer.render(t.scene, t.camera)
        throw Error('boom')
      },
    ],
  })
  assert.equal(result.draws, 0)
  assert.equal(t.spray.visible, false)
  assert.equal(t.shown.frustumCulled, true)
})

test('a spent budget skips to the last draw, which restores the start state', async () => {
  const t = setup()
  const drawn = []
  const slow = (name) => () => {
    drawn.push(name)
    for (const end = performance.now() + 15; performance.now() < end;);
  }
  await prewarm(t.renderer, { scenes: [t.scene], draws: ['a', 'b', 'c', 'gate'].map(slow), budget: 10 })
  assert.deepEqual(drawn, ['a', 'gate'])
})

test('main game warm-up states cover the start, a run and its end', () => {
  // A tiny stand-in course: 3 s straight, airborne at 2 s, crash at 4 s.
  const createRun = (x) => ({ x, s: 0, tick: 0, air: 0, status: 'running' })
  const step = (r) => {
    r.tick++
    r.s += 0.2
    r.air = r.tick > 240 && r.tick < 260 ? 0.3 : 0
    if (r.tick >= 480) r.status = 'crash'
  }
  const record = (r) => ({ ...r })
  const states = warmupStates({ createRun, step, record, start: 0 })
  const modes = states.map((state) => state.mode)
  assert.equal(modes[0], 'ready')
  assert.equal(modes.at(-1), 'ready', 'ends on the start gate, which resets tracks and spray')
  assert.ok(modes.includes('run') && modes.includes('coast') && modes.includes('result'))
  assert.ok(states.some((state) => state.run.air > 0), 'draws a flight frame')
  assert.ok(states.some((state) => state.run.status === 'crash' && state.post > 1), 'draws the crash camera')
})

function fakeGl({ polls = Infinity, lost = false } = {}) {
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    TIMEOUT_EXPIRED: 2,
    CONDITION_SATISFIED: 3,
    waits: 0,
    flushed: false,
    deleted: false,
    fenceSync: () => ({}),
    flush: () => (gl.flushed = true),
    isContextLost: () => lost,
    clientWaitSync: () => (++gl.waits > polls ? gl.CONDITION_SATISFIED : gl.TIMEOUT_EXPIRED),
    deleteSync: () => (gl.deleted = true),
  }
  return gl
}
const webgl = (gl) => ({ backend: { isWebGLBackend: true, gl } })

test('on WebGL the warm-up ends when the GPU has run the queued draws', async () => {
  const gl = fakeGl({ polls: 3 })
  await settleGpu(webgl(gl))
  assert.equal(gl.waits, 4)
  assert.ok(gl.flushed && gl.deleted)
})

test('a stalled or lost WebGL context cannot hold the loading state', async () => {
  const stalled = fakeGl()
  await settleGpu(webgl(stalled), 50)
  assert.ok(stalled.waits > 0 && stalled.deleted)
  const lost = fakeGl({ lost: true })
  await settleGpu(webgl(lost))
  assert.equal(lost.waits, 0)
  await settleGpu(webgl({ ...fakeGl(), fenceSync: () => null }))
})
