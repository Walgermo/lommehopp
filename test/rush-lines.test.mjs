import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'

const seeds = [557856, 123456, 999999, 893617]

test('The sheltered line has two powder crossings with usable shoulders, grippy bends and fast ice', () => {
  for (const seed of seeds) {
    const c = createCourse(seed)
    let drifts = 0, last
    const surfaces = new Set()
    for (let s = 210; s <= 930; s++) {
      const x = c.line(s)
      const surface = c.surface(x, s)
      assert.equal(c.shelter(x, s), 1)
      assert.equal(c.shelter(x + 8, s), 0)
      if (surface === 'powder') {
        if (last !== surface) drifts++
        for (const dx of [-4, 4]) {
          assert.notEqual(c.surface(x + dx, s), 'powder')
          assert.ok(c.shelter(x + dx, s) > 0)
        }
      }
      surfaces.add(surface)
      last = surface
    }
    assert.equal(drifts, 2)
    assert.ok(surfaces.has('ice') && surfaces.has('snow'))
  }
})

test('A clean exit saves drag only in the channel, fading out in the air and down the hill', () => {
  const c = createCourse(557856)
  const { windDrag } = createRace(c, []).terrain
  const r = { s: 300, x: c.line(300), air: 0 }
  const normal = windDrag(r)
  assert.ok(normal < 1)
  r.carveS = r.s
  assert.ok(windDrag(r) >= 0.5 && windDrag(r) < normal)
  assert.equal(windDrag({ ...r, air: 2 }), 1)
  assert.equal(windDrag({ ...r, x: r.x + 12 }), 1)
  assert.equal(windDrag({ ...r, s: 440, x: c.line(440) }), normal)
})

// Identical centre starts, isolated to remove drafting and collisions.
// At 10 Hz, tap a single direction based on where the ski is heading.
// Time the shoreline separately to isolate the advantage on snow.
function trial(seed, steer) {
  const c = createCourse(seed)
  const race = createRace(c, [{ id: 'one', start: 0 }])
  const [r] = race.riders
  const keys = new Map()
  const exit = c.line(900)
  const opening = Math.sign(exit) * 14
  let shore, bonus
  while (r.finish == null && race.time < 90) {
    if (steer && race.tick % 6 === 0) {
      const ahead = r.s + r.v * 0.85
      const target = ahead < 900 ? c.line(ahead) : exit + (opening - exit) * (ahead - 900) / 150
      const error = target - (r.x + r.vx * 0.85)
      keys.set(r.id, { steer: Math.abs(error) > 1.56 ? Math.sign(error) : 0, tilt: shore ? -1 : 0 })
    }
    stepRace(race, keys)
    if (r.s >= c.length) shore ??= race.time
    if (r.closeBonus?.carve) bonus = r.closeBonus.points
  }
  assert.ok(r.finish > 0)
  return { shore, finish: r.finish, bonus }
}

test('Following the fast arcs with left/right inputs beats coasting before reaching the ice', () => {
  for (const seed of seeds) {
    const passive = trial(seed, false)
    const active = trial(seed, true)
    assert.equal(passive.bonus, undefined)
    assert.ok(active.bonus > 0)
    assert.ok(active.shore < passive.shore, 'shore ' + seed)
    assert.ok(active.finish < 31000, 'fast line pace ' + seed)
    assert.ok(active.finish < passive.finish, 'finish ' + seed)
  }
})
