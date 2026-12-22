import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  applyKnock,
  clearHit,
  crashKind,
  crashShot,
  directCrash,
  fallClock,
  knock,
  knocks,
  materialOf,
  still,
} from '../src/crash-camera.js'
import { collision } from '../src/fall.js'
import { createRun, step } from '../src/physics.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { createCourse } from '../src/rush/course.js'
import { FALL, struck } from '../src/rush/crash-kind.js'
import { OBJECTS as village } from '../src/krasj/layout.js'

const kinds = ['pine', 'rock', 'slide', 'landing', 'drift', 'cabin', 'fence', 'flask', 'mug', 'fruit', 'rider']
const materials = ['wood', 'stone', 'metal', 'glass', 'snow', 'water', 'soft', 'cloth']

test('a knock starts and ends at rest and never exceeds a comfortable tilt', () => {
  for (const material of materials) {
    assert.deepEqual(knock(still(), material, -0.1, 1), still())
    const first = knock(still(), material, 0, 1)
    for (const key in first) assert.ok(Math.abs(first[key]) < 1e-9, material + ' ' + key)
    let peak = 0
    for (let t = 0; t < 1; t += 1 / 120) {
      const k = knock(still(), material, t, 1)
      peak = Math.max(peak, Math.abs(k.roll), Math.abs(k.nod))
    }
    assert.ok(peak > 0.004 && peak < 0.06, material + ' ' + peak)
    assert.deepEqual(knock(still(), material, 6, 1), still())
  }
})

test('materials feel different: steel rings on after wood has settled, water is slowest', () => {
  const energy = (material, from, to) => {
    let sum = 0
    for (let t = from; t < to; t += 1 / 240) sum += Math.abs(knock(still(), material, t, 1).roll)
    return sum
  }
  assert.ok(energy('metal', 0.6, 1) > 2 * energy('wood', 0.6, 1))
  assert.ok(energy('stone', 0.6, 1) < energy('wood', 0.6, 1))
  const turns = (material) => {
    let n = 0
    for (let t = 1 / 240, last = 0; t < 0.4; t += 1 / 240) {
      const roll = knock(still(), material, t, 1).roll
      if (roll * last < 0) n++
      last = roll
    }
    return n
  }
  assert.ok(turns('water') < turns('soft') && turns('soft') < turns('stone'))
})

test('every kind of obstacle has its own shot, continuous in time', () => {
  const openings = new Set()
  for (const kind of kinds) {
    let last
    for (let t = 0; t < 10; t += 1 / 60) {
      const shot = directCrash(crashShot(), kind, t)
      assert.ok(shot.radius > 2 && shot.height >= 0.5, kind)
      if (last) {
        assert.ok(Math.abs(shot.radius - last.radius) < 0.12, kind)
        assert.ok(Math.abs(shot.azimuth - last.azimuth) < 0.05, kind)
        assert.ok(Math.abs(shot.field - last.field) < 0.7, kind)
        assert.ok(Math.abs(shot.powder - last.powder) < 0.2, kind)
      }
      last = shot
    }
    const { azimuth, radius, height, field } = directCrash(crashShot(), kind, 0)
    openings.add([azimuth, radius, height, field].join())
  }
  // The mug and the vacuum flask share one.
  assert.equal(openings.size, kinds.length - 1)
})

test('reduced motion holds one composed shot: no moves, roll, snow or frozen frame', () => {
  for (const kind of kinds) {
    const a = directCrash(crashShot(), kind, 0, true)
    assert.deepEqual(directCrash(crashShot(), kind, 3, true), a)
    assert.equal(a.roll, 0)
    assert.equal(a.powder, 0)
    assert.equal(fallClock(0.1, kind, true), 0.1 / 3)
  }
})

test('the film clock freezes on impact, never runs backwards and rejoins the plain clock', () => {
  for (const kind of [...kinds, null]) {
    let last = 0
    for (let post = 0; post < 3; post += 1 / 120) {
      const t = fallClock(post, kind)
      assert.ok(t >= last && t <= post / 3 + 1e-12, kind)
      if (post > 1) assert.equal(t, post / 3)
      last = t
    }
  }
  assert.equal(fallClock(0.1, 'rock'), 0)
  assert.equal(fallClock(0.1, 'slide'), 0.1 / 3)
})

test('the solo crash is named from the run that ended', () => {
  const found = new Set()
  for (const [x, mask, every] of [[-6, 1, 90], [-7, 1, 210], [1, 2, 90], [-4, 1, 90]]) {
    const r = createRun(x)
    assert.equal(crashKind(r, null), null)
    for (let n = 0; r.status === 'running' && n < 9000; n++) step(r, n % every < 30 ? mask : 0)
    found.add(crashKind(r, collision(r)))
  }
  assert.deepEqual([...found], ['pine', 'rock', 'slide', 'drift'])
  assert.equal(crashKind({ status: 'crash', reason: 'Tiden løp ut' }, null), null)
  assert.equal(crashKind({ status: 'crash', jump: true }, null), 'landing')
})

test('the lens steps out from behind the thing that was hit, and only then', () => {
  const focus = new Vector3(0, 0, 0)
  const eye = new Vector3(0, 1, 5)
  clearHit(eye, focus, [0.1, -2.5, 'rock', 1, 1], 1)
  const line = Math.abs(0.1 * eye.z - 2.5 * eye.x) / Math.hypot(eye.x, eye.z)
  assert.ok(line > 1, String(line))
  const open = new Vector3(0, 1, 5)
  clearHit(open, focus, [4, -2.5, 'rock', 1, 1], 1)
  clearHit(open, focus, [0, 3, 'rock', 1, 1], 1)
  assert.deepEqual(open.toArray(), [0, 1, 5])
})

test('Fjordrush names the obstacle the race stopped a skier on', () => {
  const course = createCourse(2)
  const seen = {}
  for (const k of [0, 2, 3]) {
    const players = ['a', 'b'].map((id, i) => ({ id, name: id, color: '#f00', start: (k - 5) / 5 + i * 0.05 }))
    const race = createRace(course, players)
    const inputs = new Map()
    const was = [0, 0]
    for (let t = 0; t < 520; t++) {
      inputs.set('a', { steer: Math.sign(Math.sin(t / (40 + k * 7) + k)), tilt: 0 })
      inputs.set('b', { steer: Math.sign(Math.sin(t / (33 + k * 5) + k * 2)), tilt: -1 })
      stepRace(race, inputs)
      race.riders.forEach((r, i) => {
        if (r.fall && !was[i] && r.hit?.hit) {
          const kind = r.hit.hit[2]
          assert.equal(struck(r, race, course, race.time - (FALL - r.fall)).kind, kind)
          seen[kind] = true
        }
        was[i] = r.fall
      })
    }
  }
  assert.ok(seen.pine && seen.rock && seen.mug, Object.keys(seen).join())
})

test('Fjordrush sees a fruit, a slide and two skiers going down together', () => {
  const course = { obstacles: [] }
  const a = { id: 'a', x: 0, s: 50, v: 20, fall: 1.98 }
  const b = { id: 'b', x: 1, s: 50.5, fall: 1.98 }
  assert.equal(struck(a, { riders: [a, b] }, course, 3).rival, 'b')
  assert.equal(struck(a, { riders: [a, { ...b, fall: 1 }] }, course, 3).kind, 'drift')
  assert.equal(struck(a, { riders: [a], slides: [{ x: 0, s: 48, r: 3 }] }, course, 3).kind, 'slide')
  const event = { kind: 'fruit', fruit: 'crash', time: 3 }
  assert.equal(struck({ ...a, event }, { riders: [a] }, course, 3).kind, 'fruit')
})

test('a covered bridge post is wood, not a snowy pine', () => {
  const post = { type: 'pine', bridge: true, x: -1, s: 50.5, r: 0.34, h: 6 }
  const a = { id: 'a', x: 0, s: 50, v: 20, fall: 1.98 }
  const hit = struck(a, { riders: [a] }, { obstacles: [post] }, 3)
  assert.equal(hit.kind, 'wood')
  assert.equal(hit.x, -1)
  assert.equal(hit.collider[3], 0.34)
  assert.equal(struck(a, { riders: [a] }, { obstacles: [{ ...post, bridge: undefined }] }, 3).kind, 'pine')
  assert.equal(directCrash(crashShot(), hit.kind, 0.6).powder, 0)
})

test('a pile-up is limited, starts smoothly and is the same after a seek', () => {
  const describe = (e) => (e.own ? { material: 'wood', force: 1, side: 1 } : null)
  const events = Array.from({ length: 40 }, (_, i) => ({ tick: i * 2, own: i % 3 > 0 }))
  let last = still()
  for (let tick = 0; tick < 400; tick++) {
    const out = still()
    knocks(out, { tick, events }, 120, describe)
    assert.ok(Math.abs(out.roll) <= 0.045 && Math.abs(out.punch) <= 6)
    assert.ok(Math.abs(out.roll - last.roll) < 0.03)
    last = out
  }
  assert.equal(knocks(still(), { tick: 30, events: [{ tick: 40, own: true }] }, 120, describe), false)
  const camera = new PerspectiveCamera(50, 1.6)
  applyKnock(camera, still())
  assert.equal(camera.fov, 50)
})

test('everything in the village has a material', () => {
  const kindsThere = new Set(village.map((o) => o.kind))
  for (const kind of kindsThere) assert.ok(materials.includes(materialOf(kind)), kind)
  assert.equal(materialOf('bell'), 'metal')
  assert.equal(materialOf('glass'), 'glass')
  assert.equal(materialOf('cake'), 'soft')
})
