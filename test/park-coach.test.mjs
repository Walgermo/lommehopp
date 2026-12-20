import assert from 'node:assert/strict'
import test from 'node:test'
import { createRun, HZ, step, lips } from '../src/park/physics.js'
import { judgeLine, judgeRecord, meets, styles } from '../src/park/judges.js'
import { practiceJump } from '../src/park/replay.js'

test('double flip + 720 has no green cue when the first jump runs out of air', () => {
  const r = createRun()
  let blocked = 0
  while (!r.results.length) {
    if (r.tick >= 595) {
      assert.equal(r.pending, 1950)
      assert.ok(r.unsafe && !r.ready)
      blocked++
    }
    step(r, r.air ? 6 : 0)
  }
  assert.equal(blocked, 15)
})

test('every green release in single, combined and reversing holds survives touchdown', () => {
  const greens = [0, 0, 0]
  for (const pop of [false, true]) {
    for (const mask of [2, 4, 6, 9, 10]) {
      const r = createRun()
      while (!r.done) {
        const index = r.results.length
        if (r.ready) {
          const copy = { ...r, landings: [...r.landings], results: [...r.results] }
          while (copy.air) step(copy, 0)
          assert.ok(copy.results[index].points > 0, JSON.stringify({ pop, mask, index, tick: r.tick }))
          greens[index]++
        }
        const spin = mask === 10 && r.flight > 0.45 ? 6 : mask
        step(r, r.air ? spin : pop && lips[index] - r.s < 2 ? 16 : 0)
      }
    }
  }
  assert.ok(greens.every((n) => n > 200))
})

function play(line, mirror = false) {
  const r = createRun()
  const inputs = []
  const flip = mirror ? 1 : 2
  const spin = mirror ? 8 : 4
  while (!r.done) {
    const t = r.flight
    const mask = {
      'Kun skru': t < 0.85 ? spin : 0,
      'Kun salto': t < 1 ? flip : 0,
      'Land baklengs': t < 0.44 ? spin : 0,
      'Skru begge veier': t < 0.45 ? spin : t < 0.9 ? (mirror ? 4 : 8) : 0,
      'Salto og skru': t < 1 ? flip | spin : 0,
      'Perfekt kombinasjon': t < 1 ? flip | spin : 0,
      'Dobbel salto': t < 1.98 ? flip : 0,
      '720°': t < 1.62 ? spin : 0,
    }[line[r.results.length]]
    const current = r.air ? mask : 0
    if (current !== r.lastMask) inputs.push([r.tick, current])
    step(r, current)
  }
  return { r, inputs }
}

test('all seven daily cards have two valid directions and cannot be swept by repeated combos', () => {
  const days = new Set()
  const memory = new Map()
  const local = { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) }
  const repeat = play(['Salto og skru', 'Salto og skru', 'Salto og skru']).r
  for (let i = 10; i < 17; i++) {
    const day = '2026-12-' + i
    const line = judgeLine(day)
    days.add(line.join())
    assert.equal(judgeRecord(local, 'test', day).best, 0)
    assert.ok(!line.every((target, index) => meets(target, repeat.results[index])))
    for (const mirror of [false, true]) {
      const { r } = play(line, mirror)
      const saved = judgeRecord(local, 'test', day, r.results)
      assert.deepEqual(saved.marks, [true, true, true])
    }
    judgeRecord(local, 'test', day, repeat.results)
    assert.equal(judgeRecord(local, 'test', day).best, 3)
    assert.equal(judgeRecord(local, 'other', day).best, 0)
  }
  assert.equal(days.size, 7)
  assert.equal(judgeRecord(local, 'test', '2026-12-17').styles.length, styles.length)
})

test('practice reconstructs switch approach speed and heading, keeps the previous release and isolates the original', () => {
  const { r, inputs } = play(['Land baklengs', 'Kun salto', '720°'])
  const saved = structuredClone({ r, inputs })
  for (let i = 0; i < 3; i++) {
    const { frame, lastRelease } = practiceJump(r, inputs, i)
    assert.ok(lastRelease > 0)
    assert.ok(frame.s < lips[i] && frame.results.length === i)
    const begin = frame.tick
    while (!frame.air) step(frame, 0)
    assert.ok(Math.abs((frame.tick - begin) / HZ - 1.35) < 0.02)
    assert.equal(r.landings[i].v, frame.v)
    assert.equal(Math.cos(frame.yaw) < 0, i > 0)
    while (frame.air) step(frame, 1)
  }
  assert.deepEqual({ r, inputs }, saved)
})
