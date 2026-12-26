import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, PerspectiveCamera, Scene } from 'three/webgpu'
import { particles } from '../src/krasj/hytta/particles.js'
import { freshRun, ground, HZ, step } from '../src/krasj/hytta/physics.js'

function sample(reduced) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const rider = new Object3D()
  const draw = particles({ scene, camera, mobile: true, tier: 0, reduced, rider })
  const spray = scene.getObjectByName('Hytta powder and sparks').geometry
  return (s) => {
    const run = freshRun()
    while (!run.done && run.s < s && run.tick < 10 * HZ) step(run, 0)
    rider.position.set(run.x, run.y, -run.s)
    camera.position.set(run.x, run.y + 1.7, 3.1 - run.s)
    draw(run, run.tick / HZ)
    const { billowPhase, particleCenter, span, ink } = spray.attributes
    const used = (a) => a.array.slice(0, a.itemSize * spray.instanceCount)
    return { phase: used(billowPhase), centers: used(particleCenter), spans: used(span), ink: used(ink) }
  }
}

test('Hytta replays powder and table dust identically after a seek and keeps reduced motion on simple sprites', () => {
  const play = sample(false)
  const reduced = sample(true)
  const feast = play(28)
  const approach = play(3)
  for (const frame of [approach, feast]) {
    assert.ok(frame.phase.some((value) => value > 0))
    assert.ok(frame.phase.some((value) => value === 0))
    for (const values of Object.values(frame)) assert.ok(values.every(Number.isFinite))
  }
  assert.deepEqual(play(28), feast)
  assert.deepEqual(play(3), approach)
  for (const s of [3, 28]) {
    const frame = reduced(s)
    assert.ok(frame.phase.length && frame.phase.every((value) => value === 0))
  }
})

test('Near wake uses bounded exposure samples following the slope, without starving spindrift', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const rider = new Object3D()
  const draw = particles({ scene, camera, mobile: true, tier: 0, reduced: false, rider })
  const spray = scene.getObjectByName('Hytta powder and sparks').geometry
  const { billowPhase, particleCenter, ink } = spray.attributes
  const run = freshRun()
  let groups = 0
  while (run.s < 13) {
    step(run, run.tick > 260 && run.tick < 282 ? 8 : 0)
    if (run.tick % 8) continue
    rider.position.set(run.x, run.y, -run.s)
    camera.position.set(run.x, ground(run.s - 0.36, run.x) + 0.16, 0.36 - run.s)
    draw(run, run.tick / HZ)
    assert.ok(spray.instanceCount < billowPhase.count)
    for (let i = 1; i + 1 < spray.instanceCount; i++) {
      const phase = billowPhase.getX(i)
      if (!phase || phase !== billowPhase.getX(i - 1) || phase !== billowPhase.getX(i + 1)) continue
      groups++
      for (const j of [i - 1, i, i + 1]) {
        assert.ok(particleCenter.getY(j) >= ground(-particleCenter.getZ(j), particleCenter.getX(j)))
        assert.ok(ink.getW(j) > 0 && ink.getW(j) <= 0.29 / 3)
      }
      assert.ok(particleCenter.getZ(i + 1) > particleCenter.getZ(i - 1))
    }
  }
  assert.ok(groups > 0)
})
