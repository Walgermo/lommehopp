import { controls } from '../src/physics.js'
import { startFree, stepFree } from '../src/freeride.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { contacts, powderImpact, snowBed } from '../src/rush/snow-bed.js'
import { jointNames } from '../src/rush/joints.js'
import { between } from '../src/rush/client.js'
import { skiDepth, waterline } from '../src/rush/buoyancy.js'
import { waveHeight } from '../src/rush/waves.js'

test('Trykk på seks kontaktpunkter fordeler snø etter belastning, underlag og kant', () => {
  function ride(type, steer) {
    const race = createRace(
      { length: 1050, width: 65, height: (x, s) => 600 - 0.6 * s, surface: () => type, obstacles: [] },
      [{ id: 'a', start: 0 }],
    )
    const inputs = new Map([['a', { steer }]])
    for (let i = 0; i < 35; i++) stepRace(race, inputs)
    return race.riders[0]
  }
  const left = ride('powder', -0.65),
    right = ride('powder', 0.65)
  assert.equal(left.support.gaps.length, 6)
  assert.ok(left.bed.every((h) => h >= 0))
  assert.ok(left.edgeDepth < 0 && right.edgeDepth > 0)
  assert.ok(Math.abs(left.throwR - right.throwL) < 1e-6)
  assert.ok(left.sink > ride('snow', -0.65).sink)
  assert.ok(left.resistance > ride('ice', -0.65).resistance)
})

test('En hard landing i pudder presser skiene dypere og skyver snø ut mot sidene', () => {
  const course = { length: 1050, height: () => 0, surface: () => 'powder' }
  const r = Object.freeze({ x: 0, s: 100, y: 0, yaw: 0, lean: 0, sink: 0.05, shock: 0.75 })
  const impact = contacts(r, course)
  const settled = contacts({ ...r, shock: 0 }, course)
  assert.equal(impact.length, 2)
  assert.deepEqual(contacts(r, course), impact)
  assert.ok(powderImpact(r, course) > powderImpact({ ...r, shock: 0.3 }, course))
  for (const [i, p] of impact.entries()) {
    assert.equal(p.plunge, powderImpact(r, course))
    assert.ok(p.depth > settled[i].depth && p.radius > settled[i].radius && p.volume > settled[i].volume)
  }
  assert.deepEqual(contacts(r, { ...course, surface: () => 'snow' }), settled)
  assert.deepEqual(contacts({ ...r, air: 0.2 }, course), [])
  for (const state of [{ air: 0.2 }, { y: 1 }, { onDeck: true }, { fall: 1 }, { grind: true }, { shock: 0.04 }])
    assert.equal(powderImpact({ ...r, ...state }, course), 0)
})

test('Et fall etter svev lager spor først ved leddkontakt og frigjør kroppen ved retur', () => {
  // Controlled airborne contact with a trunk keeps this independent of the
  // daily hill, steering tune and the optional lines through the course.
  const c = {length: 1050, width: 65, height: (x,s) => 600 - s * 0.55,
    surface: () => 'snow', obstacles: [{type:'pine', x:0.24, s:42, r:0.45, h:10}]}
  const state = createRace(c, [{ id: 'a', start: 0 }])
  const input = new Map()
  Object.assign(state.riders[0], {s:40, v:27, vy:-16, y:c.height(0,40)+1.7, air:1.7, flight:9})
  const [r] = state.riders
  const bed = snowBed(c)
  let airborne = false,
    printed = false
  for (let i = 0; i < 720; i++) {
    stepRace(state, input)
    if (!r.fall) {
      if (printed) break
      continue
    }
    assert.equal(r.joints.length, jointNames.length * 3)
    assert.ok(r.joints.every(Number.isFinite))
    const patches = contacts(r, c)
    bed.update(r.s, state.time, [r])
    if (!r.touch && !printed) {
      airborne = true
      assert.equal(patches.length, 0)
    }
    if (!printed && patches.length) {
      assert.ok(airborne && r.touch)
      assert.ok(patches.every((p) => r.touch & (1 << p.id)))
      assert.ok(bed.map.image.data.some((value) => value > 0))
      printed = true
    }
  }
  assert.ok(printed && r.stats.spin > 90 && r.stats.fall > 0)
  assert.equal(state.tumbles.size, 0)
  assert.equal(r.joints, undefined)
  bed.update(0, 0, [])
  assert.ok(bed.map.image.data.every((value) => !value))
  bed.map.dispose()
})

test('Fall kan rulle oppover mellom nettverkspakker uten å blande inn returen', () => {
  const state = (time, s, joints) => ({
    time,
    round: 1,
    phase: 'race',
    riders: [
      {
        id: 'a',
        s,
        fall: joints ? 1 : 0,
        joints,
        x: 0,
        y: 0,
        v: 0,
        vx: 0,
        vy: 0,
        tilt: 0,
        lean: 0,
        air: 0,
        spin: 0,
      },
    ],
  })
  const a = state(1, 90, [0, 10, 0]),
    b = state(1.1, 89, [0, 20, 0])
  const r = between(a, b, 0.05).riders[0]
  assert.equal(r.s, 89.5)
  assert.ok(Math.abs(r.joints[1] - 15) < 1e-6)
  assert.equal(between(b, state(1.2, 88), 0.05).riders[0].joints, undefined)
})

test('Hopperen følger vannet i repriser med utjevning av korte bølger', () => {
  const racers = [{ finish: 5000, finishX: 2, finishS: 1077, stats: { splash: 190 } }]
  const probe = (t) => waterline(2, 1077, 0.8, 0.75, 0.28, t, racers)
  const a = probe(5.36)
  assert.ok(Object.values(a).every(Number.isFinite))
  assert.notDeepEqual(probe(7.2), a)
  assert.deepEqual(probe(5.36), a)
  assert.ok(Math.abs(a.height - waveHeight(2, 1077, 5.36, racers)) < 0.15)
})

test('Metallskien synker etter plasket og beholder dybden ved spoling', () => {
  for (const power of [0, 0.5, 1]) {
    assert.equal(skiDepth(0, power), 0)
    const early = skiDepth(0.5, power)
    let previous = 0
    for (let i = 1; i <= 480; i++) {
      const depth = skiDepth(i / 60, power)
      assert.ok(depth > previous)
      previous = depth
    }
    assert.ok(previous > 8)
    assert.equal(skiDepth(0.5, power), early)
  }
  assert.ok(skiDepth(0.5, 1) > skiDepth(0.5, 0))
})

test('Fjordrush følger solo steg for steg gjennom skjær, hopp, luftkontroll, landing og løssnø', () => {
  const course = {
    seed: 557856,
    length: 1050,
    width: 65,
    obstacles: [],
    height: (x, s) => 650 - 0.6 * s + 0.04 * x,
    surface: (x, s) => (s < 15 ? 'snow' : s < 26 ? 'ice' : 'powder'),
  }
  const race = createRace(course, [{ id: 'a', start: 0 }])
  const [r] = race.riders
  const terrain = {
    ...course,
    free: true,
    endless: true,
    alpine: true,
    LENGTH: Infinity,
    limit: 10000,
    shoots: [],
    center: () => 0,
    width: () => Infinity,
    slope: race.terrain.slope,
    ice: race.terrain.ice,
    powder: race.terrain.powder,
  }
  const solo = startFree(0, terrain)
  // Compare the same flying start, with one rider and no drafting.
  Object.assign(solo, { y: r.y, v: r.v, vy: r.vy, air: 0, pitch: r.tilt, load: 1 })
  const keys = [
    'x',
    's',
    'y',
    'v',
    'vx',
    'vy',
    'yaw',
    'pitch',
    'roll',
    'lean',
    'load',
    'bed',
    'edgeDepth',
    'sink',
    'throwL',
    'throwR',
    'resistance',
    'air',
    'shock',
    'touchdown',
    'snowLoad',
    'snowRoll',
  ]
  let air = false,
    landed = false,
    sluff = false
  for (let i = 0; i < 220; i++) {
    const steer = i < 60 ? 1 : i >= 105 && i < 145 ? -1 : 0
    const tilt = i > 77 && i < 96 ? -1 : 0
    const jump = i === 75
    stepRace(race, new Map([['a', { steer, tilt, jump }]]))
    stepFree(solo, controls(steer, tilt, jump), terrain)
    stepFree(solo, controls(steer, tilt), terrain)
    for (const key of keys) assert.deepEqual(r[key], solo[key], key + ' på steg ' + i)
    if (r.air > 0.05) air = true
    if (air && !r.air && r.touchdown > 0) landed = true
    if (r.slide) sluff = true
  }
  assert.ok(air && landed && sluff)
})
