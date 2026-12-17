import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { HZ, createRun, step, lips, height } from '../src/park/physics.js'
import { replay } from '../src/park/replay.js'
import { positionReplay } from '../src/park/replay-camera.js'
import { compression } from '../src/park/snow.js'

function record(straight = false) {
  const run = createRun()
  const inputs = []
  while (!run.done) {
    const i = run.results.length
    const pop = !run.air && lips[i] - run.s < 2 ? 16 : 0
    const trick = run.flight < [0.5, 0.9, 0.9][i] ? [2, 6, 2][i] : 0
    const mask = straight ? 0 : pop | trick
    if (mask !== run.lastMask) inputs.push([run.tick, mask])
    step(run, mask)
  }
  return { run, inputs }
}

test('Full reprise gjenskaper svev, fall og landing etter spoling uten å endre forsøket', () => {
  const { run, inputs } = record()
  const before = structuredClone(run)
  const movie = replay(run, inputs, false)
  assert.equal(movie.duration, run.tick / HZ)
  movie.seek(99)
  assert.deepEqual(movie.frame, run)
  assert.ok(run.landings[0].skid > 0)
  assert.ok(movie.seek(4).cut)
  assert.ok(movie.frame.air > 0)
  assert.equal(movie.frame.landings.length, 0)
  movie.seek(5.5)
  assert.ok(movie.frame.landings[0].skid < run.landings[0].skid)
  movie.seek(-1)
  assert.deepEqual(movie.frame, createRun())
  movie.seek(movie.duration)
  assert.deepEqual(movie.frame, run)
  assert.deepEqual(run, before)
})

test('Høydepunkter viser alle satsene og landingene og senker farten på det beste hoppet', () => {
  for (const straight of [true, false]) {
    const { run, inputs } = record(straight)
    const movie = replay(run, inputs, true)
    const shots = new Set(),
      slow = new Set(),
      cuts = [],
      flights = new Set()
    assert.ok(movie.duration < run.tick / HZ)
    for (let t = 0; t < movie.duration; t += 1 / 30) {
      const { camera, jump, speed, cut } = movie.seek(t)
      if (cut) cuts.push(jump.i)
      if (movie.frame.air) flights.add(jump.i)
      if (speed < 1) slow.add(jump.i)
      shots.add(camera)
    }
    assert.deepEqual(cuts, [0, 1, 2])
    assert.deepEqual([...flights], [0, 1, 2])
    assert.deepEqual([...slow], straight ? [2] : [1])
    assert.deepEqual(movie.frame.results, run.results)
    assert.deepEqual(shots, new Set(['drone', 'action', 'side']))
    assert.equal(movie.seek(0, 'auto', true).camera, 'side')
    assert.equal(movie.seek(0, 'action', true).camera, 'action')
  }
})

test('Alle kameravinklene holder hopperen i bildet og linsen over bakken', () => {
  const { run, inputs } = record()
  const movie = replay(run, inputs, false)
  for (const aspect of [0.46, 1.78]) {
    const cam = new PerspectiveCamera(43, aspect, 0.07, 5700)
    const target = new Vector3()
    for (let t = 0; t <= movie.duration; t += 1 / 30) {
      movie.seek(t)
      const r = movie.frame
      for (const camera of ['action', 'drone', 'side']) {
        positionReplay(cam, target, r, camera, compression(r), false)
        cam.updateMatrixWorld()
        assert.ok(cam.position.y > height(-cam.position.z))
        const point = new Vector3(0, r.y + 0.8, -r.s).project(cam)
        assert.ok(Math.abs(point.x) < 0.5 && Math.abs(point.y) < 0.5 && point.z < 1)
      }
    }
  }
})
