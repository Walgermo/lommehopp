// The obstacle broadphase in src/contact.js must return exactly what the
// original full scan returned, including which of two equal-depth contacts
// wins. The reference below is the pre-broadphase implementation.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nearby, plateContact, surface } from '../src/contact.js'
import { obstacles, height } from '../src/physics.js'
import { createMountain } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'

function fullScan(r, terrain) {
  let best
  for (const o of terrain.obstacles) {
    if (Math.abs(o[1] - r.s) > o[3] + 1.6 || Math.abs(o[0] - r.x) > o[3] + 1.6) continue
    const base = terrain.height(o[0], o[1])
    const sy = Math.sin(r.yaw),
      cy = Math.cos(r.yaw),
      sp = Math.sin(r.pitch),
      cp = Math.cos(r.pitch)
    const sr = Math.sin(r.roll),
      cr = Math.cos(r.roll)
    for (let k = 0; k <= 12; k++)
      for (const side of [-0.16, 0.16]) {
        const along = 1.36 - k * 0.196
        const f = along * cp - side * sr * sp
        const x = r.x + sy * f + side * cy * cr,
          y = r.y + along * sp + side * sr * cp + (k === 0 ? 0.092 : 0.049),
          z = -r.s - cy * f + side * sy * cr
        const c = surface(o, base, x, y, z, 0.066)
        if (c && (!best || best.depth < c.depth)) best = { ...c, x, y, z, hit: o, side, along }
      }
  }
  return best
}

let seed = 99
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647)

test('Bredfasen gir nøyaktig samme kontakt som full gjennomgang', () => {
  const mountain = createMountain(314159)
  const descent = createDescent(123456)
  descent.focus(0, 300)
  const terrains = [{ obstacles, height }, mountain, descent]
  let contacts = 0
  for (const terrain of terrains) {
    assert.ok(terrain.obstacles.length >= 16, 'exercises the bucketed path')
    for (let i = 0; i < 6000; i++) {
      const o = terrain.obstacles[Math.floor(rnd() * terrain.obstacles.length)]
      // Poses around an obstacle, including exactly on bucket and reach edges.
      const edge = rnd() < 0.1
      const s = edge ? o[1] + (rnd() < 0.5 ? -1 : 1) * (o[3] + 1.6) : o[1] + (rnd() - 0.5) * 2 * (o[3] + 2.5)
      const x = o[0] + (rnd() - 0.5) * 2 * (o[3] + 1.2)
      const r = {
        x,
        s: rnd() < 0.05 ? Math.round(s / 4) * 4 : s,
        y: terrain.height(x, s) + (rnd() - 0.2) * (o[2] === 'rock' ? 2 : 8),
        yaw: (rnd() - 0.5) * 1.2,
        pitch: (rnd() - 0.5) * 0.8,
        roll: (rnd() - 0.5) * 0.9,
      }
      const got = plateContact(r, terrain)
      assert.deepEqual(got, fullScan(r, terrain))
      if (got) contacts++
    }
  }
  assert.ok(contacts > 1000, 'many real contacts compared: ' + contacts)
})

test('Frikjøring beholder rekkefølgen på treff og passeringer over bøttegrenser', () => {
  const rocks = Array.from({ length: 32 }, (_, i) => [0, (i * 13) % 32, 'rock', 0.4, 1])
  for (const s of [4, 7.99, 8, 8.01, 12, 20.5]) {
    const hit = (o) => Math.abs(o[1] - s) < o[3] + 0.23
    assert.deepEqual(nearby(rocks, s).filter(hit), rocks.filter(hit))
    for (const from of [s, s - 0.3, s - 1.6, s - 10]) {
      const pass = (o) => o[1] > from && o[1] <= s
      assert.deepEqual(nearby(rocks, s, from).filter(pass), rocks.filter(pass))
    }
  }
})
