// The obstacle broadphase in src/contact.js must return exactly what the
// original full scan returned, including which of two equal-depth contacts
// wins. The reference below is the pre-broadphase implementation.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freerideCandidates, freezeMountainObstacles, plateContact, surface } from '../src/contact.js'
import { obstacles, height } from '../src/physics.js'
import { createMountain, startFree, stepFree } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'

function fullScan(r, terrain, subdivisions = 1) {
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
    for (let i = 0; i <= 12 * subdivisions; i++)
      for (const side of [-0.16, 0.16]) {
        const k = i / subdivisions
        const along = 1.36 - k * 0.196
        const f = along * cp - side * sr * sp
        const x = r.x + sy * f + side * cy * cr,
          y = r.y + along * sp + side * sr * cp + (k === 0 ? 0.092 : k < 1 ? 0.092 - 0.043 * k : 0.049),
          z = -r.s - cy * f + side * sy * cr
        const c = surface(o, base, x, y, z, 0.066)
        if (c && (!best || best.depth < c.depth)) best = { ...c, x, y, z, hit: o, side, along }
      }
  }
  return best
}

test('Continuous edges catch glancing blows without widening trunks, props or rock caps', () => {
  const rider = { x: 0, s: 0, y: 0, yaw: 0, pitch: 0, roll: 0 }
  for (const type of ['pine', 'rock', 'mug', 'flask']) {
    for (const side of [-0.16, 0.16]) {
      const along = 1.36 - 5.5 * 0.196
      const obstacle = [0, along, type, 0.4, 1]
      const terrain = { obstacles: [obstacle], height: () => 0 }
      const gap = type === 'rock' ? 0.452 : 0.462
      const pose = { ...rider, x: -side - Math.sign(side) * gap }
      assert.equal(fullScan(pose, terrain), undefined)
      const hit = plateContact(pose, terrain)
      assert.equal(hit.side, side)
      assert.ok(Math.abs(hit.along - along) < 1e-9)
      assert.ok(hit.depth > 0 && hit.depth < 0.01)
      assert.equal(plateContact({ ...pose, x: pose.x - Math.sign(side) * 0.01 }, terrain), undefined)
      assert.equal(plateContact({ ...pose, y: 1.2 }, terrain), undefined)
      assert.equal(plateContact(pose, { ...terrain, endless: true, version: 4 }), undefined)
    }
  }
})

test('The shovel rises between the last two probes and clears low obstacles', () => {
  const terrain = { obstacles: [[0, 1.262, 'pine', 0.4, 1]], height: () => 0 }
  const pose = { x: 0.622, s: 0, y: 0, yaw: 0, pitch: 0, roll: 0 }
  const hit = plateContact(pose, terrain)
  assert.ok(Math.abs(hit.y - 0.0705) < 1e-9)
  assert.equal(plateContact({ ...pose, y: 0.96 }, terrain), undefined)
})

let seed = 99
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647)

test('Bredfasen gir nøyaktig samme kontakt som full gjennomgang', () => {
  const mountain = createMountain(314159)
  const descent = createDescent(123456)
  descent.focus(0, 300)
  const terrains = [{ obstacles, height }, mountain, descent]
  let contacts = 0
  let recovered = 0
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
      const original = fullScan(r, terrain)
      if (original) assert.deepEqual(got, original)
      else {
        // Independently sample each gap 128 times, including the raised tip.
        const dense = fullScan(r, terrain, 128)
        assert.equal(got?.hit, dense?.hit)
        if (got) {
          assert.ok(Math.abs(got.along - dense.along) < 0.002)
          recovered++
        }
      }
      if (got) contacts++
    }
  }
  assert.ok(recovered > 0)
  assert.ok(contacts > 1000, 'many real contacts compared: ' + contacts)
})

test('Frikjøring beholder rekkefølgen på treff og passeringer over bøttegrenser', () => {
  const rocks = Array.from({ length: 64 }, (_, i) => [i, ((i * 13) % 32) - 8, 'rock', 0.4, 1])
  freezeMountainObstacles(rocks)
  for (const s of [-4, -0.01, 0, 4, 7.99, 8, 8.01, 12, 20.5]) {
    const hit = (o) => Math.abs(o[1] - s) < o[3] + 0.23
    const candidates = freerideCandidates(rocks, s)
    assert.ok(candidates.length < rocks.length)
    assert.deepEqual(candidates.filter(hit), rocks.filter(hit))
    for (const from of [s, s - 0.3, s - 1.6, s - 1.601, s - 10, s + 0.1, s + 20]) {
      const pass = (o) => o[1] > from && o[1] <= s
      const rows = freerideCandidates(rocks, s, from)
      if (from > s || s - from > 1.6) assert.equal(rows, rocks)
      assert.deepEqual(rows.filter(pass), rocks.filter(pass))
    }
  }
})

test('Utskiftede eller redigerbare hinderlister bruker aldri en gammel indeks', () => {
  const m = createMountain(356777)
  const fixed = m.obstacles
  assert.notEqual(freerideCandidates(fixed, 8), fixed)
  assert.ok(Object.isFrozen(fixed) && fixed.every(Object.isFrozen))
  m.obstacles = fixed.map((o) => [...o])
  const rows = m.obstacles
  assert.equal(freerideCandidates(rows, 8), rows)
  rows.reverse()
  rows[0][1] = 8
  rows[1] = [1, 8, 'pine', 0.5, 4]
  assert.equal(freerideCandidates(rows, 8), rows)
  rows.pop()
  assert.equal(freerideCandidates(rows, 8, 7.8), rows)
})

test('Indekserte frikjøringsløp matcher full gjennomgang på hvert tikk', (t) => {
  let ticks = 0,
    visits = 0,
    scanned = 0,
    crashes = 0,
    finishes = 0
  for (const seed of [356777, 123456, 555555, 999999]) {
    const m = createMountain(seed)
    // Independent mutable rows force both collision and pass loops to scan all obstacles.
    const full = { ...m, obstacles: m.obstacles.map((o) => [...o]) }
    assert.equal(freerideCandidates(full.obstacles, 0), full.obstacles)
    assert.notEqual(freerideCandidates(m.obstacles, 0), m.obstacles)
    for (const start of [0, -6, 6]) {
      const a = startFree(start, m)
      const b = startFree(start, full)
      while (a.status === 'running') {
        const from = a.s
        const turn = a.tick % 250 < 125 ? 1 : -1
        const input = start === 0 ? 0 : start < 0 ? turn : a.tick % 180 === 0 ? 16 : turn / 2
        stepFree(a, input, m)
        stepFree(b, input, full)
        assert.deepEqual(a, b, 'seed ' + seed + ', start ' + start + ', tick ' + a.tick)
        ticks++
        visits += freerideCandidates(m.obstacles, a.s).length
        scanned += full.obstacles.length
        if (a.status !== 'crash' && a.v > 8) {
          visits += freerideCandidates(m.obstacles, a.s, from).length
          scanned += full.obstacles.length
        }
      }
      if (a.status === 'crash') crashes++
      if (a.status === 'finished') finishes++
    }
  }
  assert.ok(crashes > 0 && finishes > 0)
  assert.ok(visits * 10 < scanned)
  t.diagnostic(JSON.stringify({ ticks, visits, scanned, crashes, finishes }))
})
