import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { replayShot, positionReplay } from '../src/replay-camera.js'
import { createJump, stepJump, hill, EDGE } from '../src/jump.js'
import { jumpReplay } from '../src/jump-replay.js'
import { highlights } from '../src/cuts.js'

function jump(gate = 0) {
  const r = createJump(gate)
  const frames = []
  while (r.status === 'running') {
    stepJump(r, r.took ? (r.angle > -0.37 ? -1 : 0) : r.s >= EDGE - 1.3 ? 2 : 0)
    frames.push(Object.freeze({ ...r }))
  }
  return frames
}

test('Jump replay cuts are repeatable, with one release and landing across batched frames', () => {
  const frames = jump()
  const cuts = highlights(frames)
  assert.ok(cuts.some((c) => c.shot === 'action' && !frames[c.from].took && frames[c.to].took))
  assert.equal(cuts[0].shot, 'drone')
  const sequence = frames.map((r) => replayShot('auto', r, frames, cuts, false))
  assert.deepEqual([...new Set(sequence)], ['drone', 'action', ''])
  assert.ok(frames.every((r) => !replayShot('auto', r, frames, cuts, true)))
  for (const dt of [1 / 120, 1 / 24, 0.117]) {
    const next = jumpReplay(frames)
    let count = 0, landings = 0
    for (let f; (f = next(dt));) {
      if (f.landing) {
        assert.equal(f.frame.status, 'finished')
        landings++
      }
      if (f.release) {
        assert.ok(f.frame.took)
        count++
      }
    }
    assert.equal(landings, 1)
    assert.equal(count, 1)
  }
})

test('Both lenses clear the terrain and keep the jumper in view at each gate, lip and flight sample', () => {
  const frames = Array.from({ length: 19 }, (_, i) => jump(i - 9)).flat()
  for (const aspect of [390 / 844, 16 / 9]) {
    const camera = new PerspectiveCamera(50, aspect, 0.08, 5700)
    for (const shot of ['drone', 'action']) {
      for (const f of frames) {
        positionReplay(camera, f, hill, shot, f.yaw, f.lean, false)
        camera.updateMatrixWorld()
        const eye = camera.position
        assert.ok(eye.y > hill(eye.x, -eye.z))
        const p = new Vector3(f.x, f.y + 0.75, -f.s).project(camera)
        assert.ok(
          Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.95 && Math.abs(p.z) < 1,
          [shot, aspect, f.tick, ...p.toArray()].join(' '),
        )
      }
    }
  }
})
