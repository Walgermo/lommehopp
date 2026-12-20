import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, freshRun, replay } from '../src/krasj/run.js'
import { HZ, step, createRun } from '../src/krasj/physics.js'
import { crashRate, sweep } from '../src/krasj/cinematic.js'
import { scoreSound } from '../src/krasj/score-sound.js'

test('Krasj stays slow from takeoff through the finish, even after landing or seeking', () => {
  const run = freshRun()
  const reference = createRun()
  const inputs = [[12, 16], [13, 0]]
  let arc = 0, landed = false, hit
  while (!run.done) {
    const mask = run.tick === 12 ? 16 : 0
    advance(run, mask)
    step(reference, mask)
    const rate = crashRate(run, false)
    if (run.tick <= 12) assert.equal(rate, 1)
    else {
      assert.ok(rate > 0 && rate <= 0.4)
      assert.equal(crashRate(run, true), 0.5)
      if (!run.air) landed = true
    }
    if (run.burstAt === run.tick) {
      hit ??= run.tick
      assert.ok(rate < 0.15)
    }
    arc = Math.max(arc, sweep(run))
  }
  assert.ok(landed && arc > 0.99)
  assert.deepEqual(run.events, reference.events)
  assert.equal(run.score, reference.score)
  const film = replay(run, inputs, false)
  const at = (hit + 15) / HZ
  const before = sweep(film.seek(at).frame)
  assert.ok(before > 0)
  assert.equal(crashRate(film.seek(0).frame, false), 1)
  assert.equal(sweep(film.seek(at).frame), before)
})

test('A pile-up gets one rising tick and a two-note chain cue per audio window', () => {
  const notes = []
  const sound = scoreSound({ modes: (seconds) => seconds }, (...note) => notes.push(note))
  sound.hit(0, 1, false)
  assert.equal(notes.length, 1)
  for (let i = 2; i < 100; i++) sound.hit(0.1, i, true)
  assert.equal(notes.length, 4)
  assert.ok(notes[1][2] > notes[0][2])
  assert.ok(notes[2][2] < notes[3][2] && notes[2][3] < notes[3][3])
  sound.hit(0.2, 100, true)
  assert.equal(notes.length, 5)
  sound.reset()
  sound.hit(0.21, 1, true)
  assert.equal(notes.length, 8)
})
