import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { startTrial, challengeLine, trialRank, trialBest } from '../src/rush/trial.js'
import { sectorLink, readChallenge, mostToGain, sectorTime, unpackTape, readCode } from '../src/rush/sector.js'

const player = { id: 'solo', start: 0 }

test('Gold rewards active line choices, including on the hill that funnels an idle ski through both glades', () => {
  const run = startTrial(createCourse(280939), player, null)
  run.advance(123)
  assert.ok(run.splits[2] <= 31000)
  assert.equal(run.shortcuts, 0)
  assert.equal(run.result.rank, 1)
  assert.equal(trialRank(31000, 2, 0), 0)
  assert.equal(trialRank(31000, 0, 2), 0)
  assert.equal(trialRank(31000, 1, 1), 0)
  assert.equal(trialRank(31000, 1, 0), 1)
  assert.equal(trialRank(31001, 3, 2), 1)
  assert.equal(trialRank(45000, 0, 0), 2)
  assert.equal(trialRank(null, 4, 2), -1)
})

test('Daily hills vary the order and side of each choice, preserving legacy room and reel layouts', () => {
  const orders = new Set(), sides = new Set()
  for (let seed = 600000; seed < 600100; seed++) {
    const course = createCourse(seed)
    const pattern = course.sections.map(o => o.kind).join()
    const rails = course.decks.filter(d => d.rail).map(d => Math.sign(d.x - course.line(d.s)))
    orders.add(pattern)
    sides.add(rails.join())
    assert.deepEqual(createCourse(seed, 2).decks, course.decks)
    for (const [i, o] of course.sections.entries()) {
      assert.ok(o.s - (course.sections[i - 1]?.s ?? 0) >= 70)
    }
    const old = createCourse(seed, 1)
    assert.deepEqual(old.sections.map(o => o.s), [70, 191, 281, 378, 494, 591, 694, 783, 861, 942])
    assert.ok(old.decks.filter(d => d.rail).every(d => d.x > old.line(d.s)))
  }
  assert.equal(orders.size, 4)
  assert.equal(sides.size, 8)
})

test('Practice restores each real checkpoint and shares its inputs without records or profile data', () => {
  const course = createCourse(123456)
  let saved
  const store = { getItem: () => saved, setItem: (_, value) => { saved = value } }
  const run = startTrial(course, player, store)
  run.advance(3)
  for (const steer of [-1, 1, 0]) {
    run.control({ steer, jump: true, tilt: steer })
    run.advance(0.3)
  }
  run.control({ steer: 0, tilt: 0 })
  run.advance(120)
  const best = trialBest(store, null, course.seed)
  const ticks = unpackTape(best.tape)
  for (let sector = 0; sector < 3; sector++) {
    const url = sectorLink('https://example.org/fjordrush.html?rom=AAAAAA', course.seed, sector, best.tape)
    assert.ok(!url.includes('AAAAAA'))
    const challenge = readChallenge(new URL(url).hash)
    const reference = challengeLine(course, player, challenge)
    const practice = startTrial(course, player, { getItem: assert.fail, setItem: assert.fail }, null, { sector, reference })
    practice.advance(1.5)
    assert.equal(practice.frame.phase, 'race')
    for (let i = practice.frame.tick; !practice.result && i < ticks.length; i++) {
      practice.control(readCode(ticks[i]))
      practice.advance(1 / 60)
    }
    assert.equal(practice.result.pb, false)
    assert.equal(practice.result.rank, -1)
    assert.equal(practice.delta(), 0)
    assert.equal(sectorTime(practice.splits, sector), sectorTime(best.splits, sector))
    if (sector < 2) assert.equal(practice.splits[sector + 1], null)
  }
})

test('Sector gaps are not cumulative and challenge input is bounded', () => {
  assert.equal(mostToGain([11000, 23000, 33500], { splits: [10000, 20000, 30000] }), 1)
  for (const hash of ['#s2.123456.3.E_', '#s2.123456.0.E', '#s2.123456.2.X_', '#s2.123456.0.' + 'E_'.repeat(113)])
    assert.equal(readChallenge(hash), undefined)
  assert.equal(challengeLine(createCourse(123456), player, { tape: 'EA', sector: 1 }), undefined)
})

test('Mixed gold and deep-snow recovery reproduce both December 27 lines', () => {
  const course = createCourse(547451)
  // 10 Hz inputs recorded from the upper and lower shortcut pilots.
  const upper = 'E_E_EnH_HZEdBXEdB_BZEXHXE_ENB7ERBRELB_BrE_E_EDHLELH_H_HVERHRE_E_E_E_EBHFELH_HlE7DS'
  const lower = 'E_E_EtBLEpBFE1H7E1HXERHLEXHFE_ElB_B9ELBdELBRELBdEXBRE_ETBFELBdEFBXE_ENH_H_H_H_HrEpBFE_EfBFE_E_EJHFEdHFELH_HTE_E3Da'
  for (const tape of [upper, lower]) {
    const trial = startTrial(course, player, null)
    trial.advance(3)
    const [r] = trial.frame.riders
    let falls = 0
    for (const code of unpackTape(tape)) {
      trial.control(readCode(code))
      const previous = r.fall, safe = r.safeS
      trial.advance(1 / 60)
      if (r.fall && !previous) falls++
      if (previous && !r.fall) {
        assert.equal(r.s, safe)
        assert.ok(Math.abs(r.x - course.line(safe)) <= 3)
        assert.ok(trial.recovering)
      }
    }
    assert.equal(trial.carves, 1)
    assert.equal(trial.shortcuts, 1)
    assert.equal(falls, tape === upper ? 0 : 1)
    assert.equal(trial.splits[2], tape === upper ? 26213 : 33045)
    assert.equal(trial.result.rank, tape === upper ? 0 : 1)
  }
})

test('Old and new sector links replay their own recovery and rolling start rules', () => {
  const course = createCourse(123456)
  const run = startTrial(course, player, null)
  run.advance(3)
  run.control({ steer: 1 })
  run.advance(2)
  run.control({})
  run.advance(120)
  const { tape } = run.trace()
  for (const version of [2, 3]) {
    const link = sectorLink('https://example.org', course.seed, 2, tape, version)
    const reference = challengeLine(course, player, readChallenge(new URL(link).hash))
    assert.equal(reference.splits[2], version === 2 ? 39125 : 40936)
    const practice = startTrial(course, player, null, null, { sector: 2, reference })
    practice.advance(122)
    assert.equal(practice.delta(), 0)
    assert.equal(practice.goal.kind, 'ice')
    assert.equal(practice.alternate, false)
  }
})

test('A slower finish can earn an independently shareable sector without erasing a faster full run', () => {
  let data
  const store = { getItem: () => data, setItem: (_, value) => { data = value } }
  const course = createCourse(123456)
  const first = startTrial(course, player, store)
  first.advance(123)
  const second = startTrial(course, player, store)
  second.advance(3)
  second.control({ steer: 1 })
  second.advance(1.2)
  second.control({})
  second.advance(120)
  const best = trialBest(store, null, course.seed)
  assert.equal(second.result.pb, false)
  assert.equal(best.tape, first.trace().tape)
  assert.ok(sectorTime(first.splits, 2) > sectorTime(second.splits, 2))
  assert.deepEqual(best.sectors[2], second.result.sectors[2])
  const challenge = challengeLine(course, player, { sector: 2, ...best.sectors[2] })
  assert.deepEqual(challenge.splits, second.splits)
  assert.equal(sectorTime(challenge.splits, 2), best.sectors[2].ms)
})
