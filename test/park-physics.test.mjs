import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step, height, lips, length, HZ } from '../src/park/physics.js'

function run(input = () => 0) {
  const r = createRun(),
    times = []
  while (!r.done && r.tick < 23 * HZ) {
    const i = r.results.length,
      before = r.flight
    step(r, input(r, i))
    if (before && !r.flight) times.push(before)
    assert.ok(Math.abs(r.y - height(r.s) - r.air) < 1e-9)
    assert.ok(r.air >= 0)
  }
  assert.ok(r.done)
  assert.equal(r.s, length)
  assert.equal(r.results.length, 3)
  return { r, times }
}

const pop = (r, i) => (!r.air && lips[i] - r.s < 2 ? 16 : 0)
const hold = (mask, seconds) => (r) => (r.flight < seconds ? mask : 0)

test('Tre stigende svevtider. Ingen gratispoeng for rett hopp eller motstridende taster', () => {
  const { r, times } = run()
  assert.ok(r.tick > 17 * HZ)
  assert.ok(times[0] > 1.7 && times[1] > times[0] && times[2] > times[1])
  assert.equal(r.score, 0)
  assert.deepEqual(run(() => 15).r.results, r.results)
  assert.ok(r.results.every((p) => !p.crash && p.quality === 'Rett hopp'))
})

test('Sats krever nytt trykk tett på kanten og gir tid til dobbel salto på første hopp', () => {
  const auto = run(hold(2, 1.98))
  const extra = run((r, i) => pop(r, i) | hold(2, 1.98)(r))
  assert.equal(auto.r.results[0].crash, true)
  assert.equal(extra.r.results[0].label, 'Dobbel baklengs salto')
  assert.ok(extra.r.results.every((p) => p.pop && p.quality === 'Perfekt'))
  for (let i = 0; i < 3; i++) assert.ok(extra.times[i] > auto.times[i] + 0.25)
  assert.deepEqual(run(() => 16).times, auto.times)
  assert.deepEqual(
    run((r) => (r.s > lips[0] - 2 ? 16 : 0)).r.results.map((p) => p.pop),
    [true, false, false],
  )
})

test('Slipp nær hel runde hjelper, og bedre timing gir høyere poeng', () => {
  const results = [0.5, 0.78, 0.85, 1].map((t) => run(hold(2, t)).r.results[0])
  assert.deepEqual(
    results.map((p) => p.quality),
    ['Fall', 'Ustø', 'Stødig', 'Perfekt'],
  )
  assert.deepEqual(
    results.map((p) => p.points),
    [0, 300, 500, 625],
  )
  const r = createRun()
  while (!r.ready && r.tick < 5 * HZ) step(r, 2)
  assert.ok(r.ready && r.flips > 0.75 && r.flips < 0.8)
  assert.equal(r.pending, 500)
  assert.equal(r.score, 0)
  for (let i = 0; i < HZ / 2; i++) step(r, 0)
  assert.ok(Math.abs(1 - r.flips) < 0.01)
})

test('Begge retninger og sammensatte triks. Bare nye triks gir variasjonsbonus', () => {
  const { r } = run((r, i) => hold([6, 9, 6][i], 0.9)(r))
  assert.deepEqual(
    r.results.map((p) => p.label),
    ['Baklengs salto + 360° venstre', 'Forlengs salto + 360° høyre', 'Baklengs salto + 360° venstre'],
  )
  assert.ok(r.results.every((p) => p.quality === 'Perfekt' && Object.isFrozen(p)))
  assert.deepEqual(
    r.results.map((p) => p.variety),
    [false, true, false],
  )
  assert.deepEqual(
    r.results.map((p) => p.multiplier),
    [1, 1.5, 2],
  )
  assert.equal(r.score, 1375 + Math.round(1250 * 1.5 * 1.25) + 2750)
})

test('Begge knapper kan slippes sammen 100–350 ms etter grønt ved første kombinasjon', () => {
  for (const mask of [5, 6, 9, 10]) {
    for (const delay of [12, 24, 30, 36, 42]) {
      const release = []
      const { r } = run((run, i) => {
        if (run.ready) release[i] ??= run.tick + delay
        return run.tick >= release[i] ? 0 : mask
      })
      assert.ok(r.results.every((j) => j.points && Math.abs(j.flips) === 1 && Math.abs(j.spins) === 1))
      assert.ok(r.results.every((j) => j.quality === (delay <= 30 ? 'Perfekt' : 'Stødig')))
    }
  }
})

test('Fall bryter serien, men beholder tidligere poeng og gir automatisk ny sjanse', () => {
  let tumble = false
  const { r } = run((r, i) => {
    if (r.crash) tumble = true
    if (i === 2 && r.air) assert.equal(r.crash, 0)
    return hold(1, i === 1 ? 0.5 : 1)(r)
  })
  assert.ok(tumble)
  assert.deepEqual(
    r.results.map((p) => p.points),
    [625, 0, 625],
  )
  assert.equal(r.score, 1250)
  assert.equal(r.crash, 0)
})

test('Samme tastelogg gir identisk resultat og sluttbildet fryses', () => {
  const log = []
  const { r } = run((r, i) => {
    const mask = pop(r, i) | hold(6, [0.9, 1.75, 3.04][i])(r)
    log.push(mask)
    return mask
  })
  assert.ok(r.results[2].points > 0)
  assert.equal(r.results[2].flips, 3)
  assert.equal(r.results[2].spins, 4)
  const replay = createRun()
  for (const mask of log) step(replay, mask)
  step(replay, 31)
  assert.deepEqual(replay, r)
})

test('180° beholder retningen gjennom neste hopp og tillater både 360° og 540° fra baklengs', () => {
  for (const direction of [4, 8]) {
    const sign = direction === 4 ? 1 : -1
    const { r } = run((r, i) => {
      if (i > 0 && r.flight && r.flight < 0.01) assert.ok(Math.cos(r.yaw) < -0.999)
      return hold(direction, [0.44, 0.85, 1.23][i])(r)
    })
    assert.deepEqual(
      r.results.map((j) => j.spins),
      [sign * 0.5, sign, sign * 1.5],
    )
    assert.deepEqual(
      r.results.map((j) => j.backwards),
      [true, true, false],
    )
    assert.equal(r.results[0].points, Math.round(175 * 1.25 * 1.2))
    assert.deepEqual(
      r.results.map((j) => j.switchBonus),
      [20, 20, 0],
    )
    assert.ok(r.results.every((j) => j.quality === 'Perfekt'))
    assert.ok(Math.cos(r.yaw) > 0.999)
  }
})

test('Baklengs gir ingen gratispoeng for rett hopp, og landing på tvers bryter serien', () => {
  const { r } = run((r, i) => hold(4, [0.44, 0, 0.25][i])(r))
  assert.deepEqual(
    r.results.map((j) => j.quality),
    ['Perfekt', 'Rett hopp', 'Fall'],
  )
  assert.equal(r.results[1].backwards, true)
  assert.equal(r.results[1].switchBonus, 0)
  assert.equal(r.score, r.results[0].points)
  assert.ok(Math.cos(r.yaw) > 0.999)
})

test('Baklengs krever rettere ski. Bare stødig eller perfekt landing gir bonus', () => {
  const results = [36, 40, 52].map((t) => run(hold(4, t / HZ)).r.results[0])
  assert.deepEqual(
    results.map((j) => [j.quality, j.switchBonus, j.points]),
    [
      ['Ustø', 0, 105],
      ['Stødig', 20, 210],
      ['Perfekt', 20, 263],
    ],
  )
  function atContact(spins) {
    const r = createRun()
    Object.assign(r, {
      s: 78,
      air: 0.001,
      y: height(78) + 0.001,
      vy: -10,
      flight: 1.8,
      spins,
      spinRelease: spins,
    })
    step(r, 0)
    return r.results[0]
  }
  assert.equal(atContact(1 - 0.13).crash, false)
  assert.equal(atContact(0.5 - 0.13).crash, true)
})

test('Motsatte skruer teller hver for seg uten å endre landingsretningen', () => {
  for (const [a, b, label] of [[4, 8, '180° venstre + 180° høyre'], [8, 4, '180° høyre + 180° venstre']]) {
    const { r } = run((r, i) => i ? 0 : r.flight < 0.45 ? a : r.flight < 0.9 ? b : 0)
    const first = r.results[0]
    assert.equal(first.label, label)
    assert.equal(first.spins, 0)
    assert.equal(first.turns, 1)
    assert.equal(first.points, 438)
    assert.equal(first.backwards, false)
    assert.equal(r.score, first.points)
  }
  assert.equal(run((r) => r.flight < 0.12 ? 4 : r.flight < 0.24 ? 8 : 0).r.score, 0)
  assert.equal(run((r) => r.flight < 0.8 ? 4 : r.flight < 1.6 ? 8 : 0).r.results[0].points, 875)
})
