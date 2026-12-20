import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PICNIC_FRUIT_DESIGN_RADIUS,
  PICNIC_FRUIT_RADIUS,
  PICNIC_SCALE,
} from '../src/diorama-scale.js'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { glovePose, pyramid, rollFruit, stepPicnic, passFruit } from '../src/rush/spill.js'

test('The mitten touches the top of the intact stack at the shared cue', () => {
  const course = createCourse(893617)
  const p = course.picnic
  const race = {
    course,
    tick: 310,
    riders: [
      { s: p.s - 121, v: 41 },
      { s: p.s - 125, v: 39 },
    ],
  }
  stepPicnic(race)
  assert.equal(race.spill, undefined)
  race.riders[0].s += 2
  stepPicnic(race)
  assert.equal(race.fruit.length, 14)
  const at = race.spill.at
  assert.ok(at > race.tick)
  race.riders[1].s += 6
  stepPicnic(race)
  assert.equal(race.spill.at, at)
  assert.deepEqual(race.fruit, pyramid(p))
  const apex = race.fruit.at(-1)
  const pose = glovePose(0)
  // glovePose stays in design space; apex height is craft-scaled world units.
  assert.ok(Math.abs(pose.x - 0.65 - PICNIC_FRUIT_DESIGN_RADIUS) < 1e-6)
  assert.ok(Math.abs(apex.y - p.y - pose.y * PICNIC_SCALE) < 0.002)
  for (race.tick = at; race.tick < at + 120; race.tick++) stepPicnic(race)
  assert.ok(race.fruit.filter((f) => Math.abs(f.x - course.line(f.s)) < 6).length >= 3)
  for (const f of race.fruit) assert.ok(Math.abs(Math.hypot(f.qx, f.qy, f.qz, f.qw) - 1) < 1e-9)
})

function approach(x, s = PICNIC_FRUIT_RADIUS * (1.69 / 0.47)) {
  const r = { x: 0, s: 0, y: 0, v: 42, vx: 0, vy: 0, yaw: 0, pitch: 0, air: 0 }
  const race = {
    tick: 120,
    spill: { at: 0, kicks: [] },
    course: { picnic: { s: 0 } },
    fruit: [{ x, y: PICNIC_FRUIT_RADIUS, s, vx: 0, vy: 0, v: 0 }],
  }
  return { r, race }
}

test('Edge contact deflects the skier, a square hit brakes harder, a jump clears the stack', () => {
  const head = approach(0),
    // Ski probe radii are unchanged; offset for a soft peel on craft fruit.
    edge = approach(0.32, 0.65),
    high = approach(0)
  high.r.y = high.r.air = 2
  assert.equal(passFruit(head.r, head.race, 1), 'crash')
  assert.equal(passFruit(edge.r, edge.race, 1), 'graze')
  assert.ok(edge.r.vx < 0 && edge.r.v > head.r.v)
  assert.equal(passFruit(high.r, high.race, 1), undefined)
  assert.equal(passFruit(edge.r, edge.race, 1), undefined)
  assert.equal(edge.race.spill.kicks.length, 1)
  assert.equal(edge.race.spill.kicks[0][0], 121)
  assert.ok(edge.race.spill.kicks[0][2] > 0)
})

test('A near miss pays once after tail clearance, never for contact or a wide pass', () => {
  for (const x of [0.96 * PICNIC_SCALE, 2.25 * PICNIC_SCALE]) {
    const { r, race } = approach(x, -0.15 * PICNIC_SCALE)
    assert.equal(passFruit(r, race, 1), undefined)
    race.tick += 9
    r.s += 7
    assert.equal(passFruit(r, race, 1), x < PICNIC_SCALE ? 'miss' : undefined)
    assert.equal(passFruit(r, race, 1), undefined)
  }
})

test('An actual spill can trigger a tumble or a glancing hit and replays from just the wire data', () => {
  // Seeded deck sides and the upper boost both affect arrival at the picnic.
  for (const [seed, expected] of [
    [100008, 'crash'],
    [100001, 'graze'],
  ]) {
    const course = createCourse(seed)
    const race = createRace(course, [{ id: 'one', start: 0 }])
    const [r] = race.riders
    const keys = new Map()
    while (!r.event?.fruit && race.time < 16) stepRace(race, keys)
    assert.equal(r.event?.fruit, expected)
    assert.equal(!!r.fall, expected === 'crash')
    for (let j = 0; j < 20; j++) {
      stepRace(race, keys)
      if (expected === 'crash') assert.ok(r.air < 2, 'a soft fruit must not launch the skier uphill')
    }
    const wire = JSON.parse(JSON.stringify(race.spill))
    assert.ok(wire.kicks.length > 0)
    const replica = pyramid(course.picnic)
    for (let i = 0; i < race.tick - wire.at; i++) rollFruit(replica, course, i, wire.kicks)
    assert.deepEqual(replica, race.fruit)
  }
})

test('Clementines compress the ski snow bed on contact, with gaps in flight and separate split views', async () => {
  const { fruitTracks, snowBed } = await import('../src/rush/snow-bed.js')
  const course = createCourse(123456)
  const fruit = pyramid(course.picnic)
  const trail = fruitTracks(course)
  const bed = snowBed(course)
  const second = snowBed(course)
  const { s } = course.picnic
  const bytes = bed.map.image.data
  for (let i = 0; i < 120; i++) {
    rollFruit(fruit, course, i, [], trail.trace)
    if (i === 0) assert.equal(trail.marks.length, 0, 'no marks on the board')
    bed.update(s, i / 60, [], trail)
    second.update(s - 90, i / 60, [], trail)
  }
  assert.ok(bytes.some((v, i) => i % 2 === 0 && v > 0), 'depressed centre')
  assert.ok(bytes.some((v, i) => i % 2 === 1 && v > 0), 'raised edges')
  assert.ok(!second.map.image.data.some(Boolean))
  for (let i = 1; i <= 3; i++) second.update(s - 90 + 30 * i, 2 + i / 2, [], trail)
  assert.deepEqual(second.map.image.data, bytes)
  const plain = pyramid(course.picnic)
  for (let i = 0; i < 120; i++) rollFruit(plain, course, i, [])
  assert.deepEqual(fruit, plain, 'recording tracks must not change the shared physics')
  bed.update(s, 0, [])
  assert.ok(!bytes.some(Boolean), 'no stale traces on rewind')
  const line = fruitTracks({ surface: x => x === 1 ? 'ice' : 'powder' })
  const f = {}
  line.trace(f, 0, 0, 1)
  line.trace(f, 1, 0, 1)
  line.trace(f, 2, 0, 1)
  line.trace(f)
  line.trace(f, 3, 0, 1)
  assert.equal(line.marks.length, 3)
  assert.ok(line.marks.every(([a, b]) => a === b))
})

test('Rush uploads only changed two-channel snow beds, including when a used row is recycled', async () => {
  const { snowBed } = await import('../src/rush/snow-bed.js')
  const bed = snowBed({ height: () => 0, surface: () => 'snow', length: 1050 })
  const { width, height, data } = bed.map.image
  assert.equal(data.byteLength, width * height * 2)
  const initial = bed.map.version
  bed.update(12, 0, [])
  assert.equal(bed.map.version, initial)
  const skier = { id: 1, x: 0, s: 12, y: 0, lean: 0, yaw: 0 }
  bed.update(12, 0.1, [skier])
  assert.equal(bed.map.version, initial + 1)
  bed.update(52, 0.2, [skier])
  assert.equal(bed.map.version, initial + 1)
  bed.update(79, 0.3, [skier])
  assert.equal(bed.map.version, initial + 2)
  assert.ok(!data.some(Boolean))
  bed.map.dispose()
})
