import assert from 'node:assert/strict'
import test from 'node:test'
import { createRun, HZ, step, lips } from '../src/park/physics.js'
import { judgeLine, judgeRecord, meets, styles } from '../src/park/judges.js'
import { releaseCoach } from '../src/park/timing.js'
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
          assert.equal(r.preview, copy.results[index].points)
          assert.equal(r.grade, copy.results[index].quality)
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

function play(line, mirror = false, doubleOpening = false) {
  const r = createRun()
  const inputs = []
  const flip = mirror ? 1 : 2
  const spin = mirror ? 8 : 4
  while (!r.done) {
    const t = r.flight
    const style = line[r.results.length]
    const grab = style?.includes('grep') && t > 0.18 && t < 0.56 ? 16 : 0
    const double = doubleOpening && !r.results.length
    const pop = (double || style === 'Sats og 540°') && lips[r.results.length] - r.s < 2 ? 16 : 0
    const mask = {
      'Skru med grep': t < 0.85 ? spin : 0,
      'Salto med grep': t < 1 ? flip : 0,
      'Kombinasjon med grep': t < 1 ? flip | spin : 0,
      'Sats og 540°': t < 1.23 ? spin : 0,
      'Kun skru': t < 0.85 ? spin : 0,
      'Kun salto': t < 1 ? flip : 0,
      'Land baklengs': t < 0.44 ? spin : 0,
      'Skru begge veier': t < 0.45 ? spin : t < 0.9 ? (mirror ? 4 : 8) : 0,
      'Salto og skru': t < 1 ? flip | spin : 0,
      'Perfekt kombinasjon': t < 1 ? flip | spin : 0,
      'Dobbel salto': t < 1.98 ? flip : 0,
      '720°': t < 1.62 ? spin : 0,
    }[style]
    // A second solution adds a full rotation to jump one without changing stance.
    let extra = 0
    if (double) {
      if (style === 'Kun skru' || style === 'Skru med grep') extra = t < 1.62 ? spin : 0
      else extra = t < 1.98 ? flip : 0
    }
    const current = r.air ? mask | extra | grab : pop
    if (current !== r.lastMask) inputs.push([r.tick, current])
    step(r, current)
  }
  return { r, inputs }
}

test('two weeks of daily cards support both directions and reject yesterday’s mirrored input', () => {
  const days = new Set()
  const memory = new Map()
  const local = { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) }
  const repeat = play(['Salto og skru', 'Salto og skru', 'Salto og skru']).r
  for (let i = 10; i < 24; i++) {
    const day = '2026-12-' + i
    const line = judgeLine(day)
    days.add(line.join())
    assert.equal(judgeRecord(local, 'test', day).best, 0)
    assert.ok(!line.every((target, index) => meets(target, repeat.results[index])))
    for (const mirror of [false, true]) {
      const { r } = play(line, mirror)
      const alternate = play(line, mirror, true).r
      assert.notEqual(alternate.results[0].label, r.results[0].label)
      assert.ok(line.every((target, index) => meets(target, alternate.results[index])), line.join())
      const next = judgeLine('2026-12-' + (i + 1))
      assert.ok(!next.every((target, index) => meets(target, r.results[index])))
      const saved = judgeRecord(local, 'test', day, r.results)
      assert.deepEqual(saved.marks, [true, true, true])
    }
    judgeRecord(local, 'test', day, repeat.results)
    assert.equal(judgeRecord(local, 'test', day).best, 3)
    assert.equal(judgeRecord(local, 'other', day).best, 0)
  }
  assert.equal(days.size, 14)
  assert.equal(judgeRecord(local, 'test', '2026-12-24').styles.length, styles.length)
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

test('all 69 audited windows predict the exact award and locate the perfect release band', () => {
  let windows = 0
  for (let jump = 0; jump < lips.length; jump++) {
    for (const pop of [false, true]) {
      for (const mask of [2, 4, 6]) {
        const r = createRun()
        const coach = releaseCoach()
        while (!r.air || r.results.length < jump)
          step(r, pop && lips[jump] - r.s > 0 && lips[jump] - r.s < 2 ? 16 : 0)
        let green = false
        while (r.air) {
          coach.beforeStep(r, mask, true)
          if (r.ready) {
            if (!green) windows++
            const meter = coach.meter(r)
            const inBand = Boolean(meter && Math.abs(meter.offset - 0.5) <= meter.width / 2)
            const landing = { ...r, results: [...r.results], landings: [...r.landings] }
            while (landing.air) step(landing, 0)
            const j = landing.results[jump]
            assert.equal(inBand, j.quality === 'Perfekt')
            assert.equal(r.grade, j.quality)
            assert.equal(r.preview, j.points)
          }
          green = r.ready
          step(r, mask)
        }
      }
    }
  }
  assert.equal(windows, 69)
})

test('the correction from either side of green leads to the exact same perfect landing', () => {
  function attempt(tick, practice) {
    const r = createRun()
    const coach = releaseCoach()
    while (!r.results.length) {
      const input = r.air && r.tick < tick ? 6 : 0
      coach.beforeStep(r, input, practice)
      step(r, input)
    }
    coach.finish(r)
    return [r.results[0].points, coach.advice[0]?.ms]
  }
  assert.equal(attempt(491, true)[0], 1375)
  for (const tick of [479, 522]) {
    const [points, ms] = attempt(tick, false)
    assert.ok(points < 1375)
    assert.equal(Math.sign(ms), tick === 479 ? -1 : 1)
    assert.deepEqual(attempt(tick, true), [points, ms])
    assert.deepEqual(attempt(tick - Math.round((ms * HZ) / 1000), true), [1375, undefined])
  }
})

test('an airborne grab requires a fresh input, lasts 200ms and never changes ranked points', () => {
  function spin(ticks) {
    const r = createRun()
    while (!r.results.length) {
      const input = r.air ? (r.flight < 0.85 ? 4 : 0) | (r.tick >= 400 && r.tick < 400 + ticks ? 16 : 0) : 0
      step(r, input)
    }
    return r.results[0]
  }
  assert.equal(spin(23).grabbed, false)
  assert.deepEqual(spin(24), { ...spin(0), grabbed: true })
  const r = createRun()
  while (!r.done) step(r, 16)
  assert.ok(r.results.every((j) => !j.grabbed))
})
