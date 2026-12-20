import test from 'node:test'
import assert from 'node:assert/strict'
import { freshRun, ground, HZ, step } from '../src/krasj/hytta/physics.js'
import { OBJECTS, TABLE, SILL, LINTEL } from '../src/krasj/hytta/layout.js'

function play(input, watch) {
  const r = freshRun()
  while (!r.done && r.tick < 17 * HZ) {
    step(r, input(r))
    watch?.(r)
  }
  assert.ok(r.done && r.finishAt && !r.tumbling && !r.air)
  assert.ok(r.tick >= 8 * HZ && r.tick <= 16 * HZ)
  assert.equal(r.projectiles.length, 0)
  assert.equal(r.falling.length, 0)
  assert.equal(
    r.score,
    r.events.reduce((sum, e) => sum + e.points, 0),
  )
  assert.equal(r.secondary, r.events.filter((e) => e.source >= 0).length)
  assert.equal(r.events.length, new Set(r.events.map((e) => e.id)).size)
  assert.equal(
    r.events.length,
    r.broken.reduce((sum, marked) => sum + marked, 0),
  )
  return r
}

// Update steering every 83 ms, using the current sideways drift. At the
// first table choose an aisle, then cut back toward the hearth.
function line(start, aisle, exit, taps, speed = 0) {
  let steer = 0,
    next = 0
  return (r) => {
    if (r.tick % 10 === 0) {
      const target = r.s < 23 ? start : r.s < 36 ? aisle : exit
      const error = target - r.x - r.vx * 0.14
      steer = Math.abs(error) < 0.4 ? 0 : error < 0 ? 4 : 8
    }
    const tap = r.s >= taps[next]
    if (tap) next++
    return steer | speed | (tap ? 16 : 0)
  }
}

test('Every setting fits on its own surface and all furniture has clear floor space', () => {
  // Project each rotated footprint onto the local axes of the other one.
  const half = (o, angle) =>
    (o.w * Math.abs(Math.cos(o.angle - angle)) + o.d * Math.abs(Math.sin(o.angle - angle))) / 2
  const apart = (a, b, angle) => Math.abs((a.x - b.x) * Math.cos(angle) + (a.s - b.s) * Math.sin(angle))
  const axes = (o) => [o.angle, o.angle + Math.PI / 2]
  for (const o of OBJECTS) {
    assert.equal(OBJECTS[o.id], o)
    if (o.support >= 0) {
      const base = OBJECTS[o.support]
      const worktop = base.kind === 'island' || base.kind === 'sink'
      assert.equal(o.y, base.y + (worktop ? 0.92 : base.h))
      for (const angle of axes(base)) {
        assert.ok(apart(o, base, angle) + half(o, angle) <= half(base, angle), o.kind)
      }
    }
    for (const other of OBJECTS.slice(0, o.id)) {
      if (other.id === o.support || o.y >= other.y + other.h || other.y >= o.y + o.h) continue
      const separated = [...axes(o), ...axes(other)].some(
        (angle) => apart(o, other, angle) + 1e-10 >= half(o, angle) + half(other, angle),
      )
      assert.ok(separated, `${o.kind} overlaps ${other.kind} at ${o.s}`)
    }
  }
})

test('One continuous Christmas table seats 24 with six separate roast platters', () => {
  assert.equal(TABLE.length, 6)
  for (const [i, bay] of TABLE.entries()) {
    assert.equal(bay.x, 0)
    if (i) {
      const prior = TABLE[i - 1]
      assert.ok(Math.abs(prior.s + prior.d / 2 - (bay.s - bay.d / 2)) < 1e-10)
      assert.equal(bay.h, prior.h)
      assert.equal(bay.w, prior.w)
    }
    const count = (kind) => OBJECTS.filter((o) => o.support === bay.id && o.kind === kind).length
    assert.equal(count('ribbe'), 1)
    assert.equal(count('julplate'), 4)
    assert.equal(count('julglass'), 4)
    assert.equal(count('saus'), 1)
  }
})

test('A centre run catches the first ribbe with the ski, then fractures the table in waves', () => {
  const r = play(() => 0)
  const hits = (kind) => r.events.filter((e) => OBJECTS[e.id].kind === kind)
  const bays = hits('banquet')
  assert.equal(r.events[0].source, -1)
  assert.equal(OBJECTS[r.events[0].id].kind, 'ribbe')
  assert.deepEqual(
    bays.map((e) => e.id),
    TABLE.map((bay) => bay.id),
  )
  assert.ok(bays.at(-1).tick - bays[0].tick > HZ * 2)
  assert.equal(r.platters, 6)
  assert.equal(hits('julplate').length, 24)
  assert.equal(hits('julglass').length, 24)
  assert.ok(r.secondary >= 60)
  assert.deepEqual(
    r.events.filter((e) => e.sweep),
    [hits('ribbe').at(-1)],
  )
  assert.ok(hits('ribbe').at(-1).points > 2500)
  const edge = play(line(4.92, 4.92, 4.92, []))
  assert.ok(edge.platters < 6 && !edge.events.some((e) => e.sweep))
  assert.ok(edge.events.some((e) => e.source < 0 && OBJECTS[e.id].kind === 'gaver'))
  assert.ok(edge.events.some((e) => e.source >= 0 && OBJECTS[e.id].kind === 'juletre'))
  const crossing = play(line(-9.45, 9.45, 0, [29, 44]))
  assert.ok(crossing.events.some((e) => e.source < 0 && OBJECTS[e.id].kind === 'juletre'))
})

test('The television faces the sofas, and a left line can hit the screen directly', () => {
  const tv = OBJECTS.find((o) => o.kind === 'television')
  const seats = OBJECTS.filter((o) => o.kind === 'sofa' && o.zone === tv.zone)
  assert.equal(seats.length, 2)
  for (const seat of seats) {
    assert.ok((seat.x - tv.x) * Math.sin(tv.angle) + (tv.s - seat.s) * Math.cos(tv.angle) > 0)
    assert.ok((tv.x - seat.x) * Math.sin(seat.angle) + (seat.s - tv.s) * Math.cos(seat.angle) > 0)
  }
  assert.ok(tv.x < 0)
  for (const kind of ['cookstove', 'sink', 'juletre', 'gaver', 'pakke'])
    assert.ok(OBJECTS.find((o) => o.kind === kind).x > 0)
  const r = play(line(-9.45, -4, 0, [20, 26, 40]))
  assert.ok(r.events.some((e) => e.id === tv.id && e.source < 0))
})

test('Both sides and all speeds clear the window, with more height from a timed jump', () => {
  assert.equal(ground(0), 6)
  assert.equal(ground(14), 0.6)
  assert.equal(ground(18), 0)
  for (const speed of [0, 1, 2]) {
    for (const direction of [0, 4, 8]) {
      function height(jump) {
        const r = freshRun()
        while (r.s < 18) {
          step(r, speed | direction | (r.s >= jump ? 16 : 0))
          assert.ok(Math.abs(r.x) < 4.5 && r.y >= ground(r.s, r.x))
        }
        assert.ok(r.air && r.y > SILL && r.y + 1.65 < LINTEL)
        assert.equal(r.kicks, 3)
        return r.y
      }
      assert.ok(height(12.5) > height(Infinity) + 1)
    }
  }
})

test('Only a side entry breaks glass, with a flat bonus and no change to motion or chains', () => {
  const panes = OBJECTS.filter((o) => o.kind === 'window')
  assert.equal(panes.length, 2)
  for (const direction of [0, 4, 8]) {
    const open = freshRun()
    for (const pane of panes) open.broken[pane.id] = 1
    const run = play(
      () => direction,
      (r) => {
        step(open, direction)
        assert.equal(r.x, open.x)
        assert.equal(r.y, open.y)
        assert.equal(r.s, open.s)
        assert.equal(r.combo, open.combo)
        const hit = r.events.at(-1)
        if (hit?.tick === r.tick && OBJECTS[hit.id].kind === 'window') {
          assert.ok(r.s >= 17.4 && r.s <= 19.2 && Math.abs(r.x) > 1.36)
          assert.equal(hit.source, -1)
          assert.equal(hit.x, r.x)
          assert.ok(r.shock > 0)
          assert.equal(r.debris[hit.id], undefined)
        }
      },
    )
    const glass = run.events.filter((e) => OBJECTS[e.id].kind === 'window')
    assert.equal(glass.length, direction ? 1 : 0)
    if (direction) assert.equal(OBJECTS[glass[0].id].zone, direction === 4 ? 'games' : 'kitchen')
    assert.equal(run.score - open.score, direction ? 120 : 0)
  }
})

test('The snowman rebounds off the outside wall while the skier clears the opening', () => {
  const snowman = OBJECTS.find((o) => o.kind === 'snowman')
  assert.ok(snowman.s + snowman.d / 2 < 18)
  let previous = snowman.s
  let bounced = false
  play(
    () => 8,
    (r) => {
      const fragment = r.debris[snowman.id]
      if (!fragment) return
      assert.ok(fragment.s <= 18 - fragment.radius && fragment.s > 0)
      assert.ok(Math.abs(fragment.s - previous) <= 16 / HZ)
      if (fragment.v < 0 && previous < fragment.s) bounced = true
      previous = fragment.s
    },
  )
  assert.ok(bounced)
})

test('The dartboard accepts a direct wall hit and the trophy can be knocked down by flying skis', () => {
  for (const speed of [0, 1, 2]) {
    const r = play(line(-9.45, -9.45, -9.45, [], speed))
    assert.ok(r.events.some((e) => e.source === -1 && OBJECTS[e.id].kind === 'dartboard'))
  }
  const bank = play(line(-9.45, -9.45, -9.45, []))
  const trophy = bank.events.find((e) => OBJECTS[e.id].kind === 'trophy')
  assert.ok(trophy && !trophy.fall && trophy.source >= 0)
  assert.equal(OBJECTS[trophy.source].kind, 'skis')
})

test('Crossing routes reward steering, and two timed jumps reach the chandelier and bell', () => {
  const idle = play(() => 0)
  const centre = play(line(0, 0, 0, [29, 45]))
  for (const kind of ['chandelier', 'bell']) {
    const hit = centre.events.find((e) => OBJECTS[e.id].kind === kind)
    assert.ok(hit && hit.charged && hit.source === -1)
    assert.ok(!idle.events.some((e) => e.id === hit.id))
  }
  assert.ok(centre.score > idle.score)
  assert.ok(centre.spin > Math.PI * 4)
  for (const [start, input] of [
    ['kitchen', line(9.45, -9.45, 0, [])],
    ['games', line(-9.45, 9.45, 0, [18.1, 29, 45])],
  ]) {
    const r = play(input)
    const zones = r.events
      .filter((e) => e.source < 0 && OBJECTS[e.id].kind !== 'window')
      .map((e) => OBJECTS[e.id].zone)
    assert.equal(zones[0], start)
    assert.deepEqual(new Set(zones), new Set(['kitchen', 'feast', 'games', 'finale']))
    assert.ok(r.score > idle.score && r.bestCombo >= 25)
  }
  assert.ok(play(line(0.5, -5, 0, [20, 26, 40], 1)).bestCombo >= 45)
})

test('The raised hearth stops the centre line before the two side walls', () => {
  for (const x of [-6, 0, 6]) {
    let finish
    play(line(x, x, x, []), (r) => {
      if (r.tick === r.finishAt) finish = r.s
    })
    assert.equal(finish, x === 0 ? 48.1 : 49.3)
  }
})

test('Grazing opposite edges throws the table in opposite directions and the wall kicks the rider back', () => {
  for (const side of [-1, 1]) {
    const x = side * 1.17
    const { events } = play(line(x, x, x, []))
    assert.equal(OBJECTS[events[0].id].kind, 'banquet')
    assert.ok(events[0].vx * side < -2)
    let banked = false
    play(
      () => (side < 0 ? 4 : 8),
      (r) => {
        if (r.tick === r.wallAt && !r.finishAt) {
          assert.ok(r.air && r.vx * side < 0 && r.x * side > 9)
          banked = true
        }
      },
    )
    assert.ok(banked)
  }
})

test('A held slam costs one kick, aftertouch redirects the skier, and a fourth kick is ignored', () => {
  const r = freshRun()
  while (r.s < 18) step(r, 0)
  step(r, 16 | 4)
  assert.ok(r.slam && r.vy < 0 && r.vx < 0)
  for (let i = 0; i < HZ; i++) step(r, 16)
  assert.equal(r.kicks, 2)
  assert.ok(r.events.some((e) => e.charged))
  for (let i = 0; i < 2; i++) {
    for (let t = 0; t < HZ / 2; t++) step(r, 0)
    const { score, expires } = r
    step(r, 16 | 8)
    assert.ok(r.vx > 0)
    assert.ok(r.expires > expires)
    assert.equal(r.score, score)
  }
  assert.equal(r.kicks, 0)
  const at = r.kickAt
  for (let t = 0; t < HZ; t++) step(r, 0)
  step(r, 16)
  assert.equal(r.kickAt, at)
})

test('Dishes fall from their own table and each projectile must physically reach its target', () => {
  let bank = false,
    falling = false,
    deep = false
  const seen = new Set()
  // Also bank off both walls. A line just inside the left wall can
  // miss the dartboard after clipping the skis.
  const lanes = Array.from({ length: 19 }, (_, i) => i - 9)
  for (const x of [-9.45, ...lanes, 9.45]) {
    for (const speed of [0, 1, 2]) {
      for (const taps of [[], [18.1, 29, 45], [29, 45]]) {
        const r = play(line(x, x, x, taps, speed))
        const hits = new Map()
        for (const e of r.events) {
          const o = OBJECTS[e.id]
          seen.add(o.id)
          hits.set(o.id, e)
          assert.equal(r.broken[o.id], 1)
          if (e.source < 0) continue
          const parent = hits.get(e.source)
          assert.ok(parent && parent.tick < e.tick)
          assert.equal(e.depth, parent.depth + 1)
          if (e.fall) {
            assert.equal(o.support, parent.id)
            falling = true
            continue
          }
          const p = r.debris[parent.id]
          assert.equal(p.tick, e.tick)
          assert.ok(Math.hypot(p.x - o.x, p.s - o.s) <= Math.hypot(o.w, o.d) / 2 + p.radius)
          assert.ok(p.y >= o.y - p.radius && p.y <= o.y + o.h + p.radius)
          if (parent.v > 0 && p.v < 0) bank = true
          if (e.depth >= 3) deep = true
        }
      }
    }
  }
  assert.ok(bank && falling && deep)
  assert.deepEqual(
    OBJECTS.filter((o) => !seen.has(o.id)),
    [],
  )
})

test('Mixed controls remain bounded and replay the same caroms, score and final pose', () => {
  for (let seed = 0; seed < 16; seed++) {
    let random = seed,
      mask = 0
    const inputs = []
    const r = play(
      (state) => {
        if (state.tick % 23 === 0) {
          random = Math.imul(random, 1664525) + 1013904223
          mask = random >>> 27
        }
        inputs.push(mask)
        return mask
      },
      (state) => {
        assert.ok(Math.abs(state.x) < 10 && state.s < 50)
        assert.ok(state.y >= ground(state.s, state.x) && state.y + 1.65 < 10)
        assert.ok(state.chain >= 0 && state.chain <= 1)
        assert.ok(state.multiplier >= 1 && state.multiplier <= 4)
        assert.ok(state.kicks >= 0 && state.kicks <= 3)
      },
    )
    const replay = play(({ tick }) => inputs[tick])
    step(replay, 31)
    assert.deepEqual(replay, r)
  }
})

test('Ungroomed approach has different left and right profiles and a continuous lip', () => {
  assert.ok(Math.abs(ground(6, 3.4) - ground(6, -3.4)) > 0.04)
  for (let x = -4.32; x < 4.33; x += 0.12) {
    assert.ok(Math.abs(ground(13.999, x) - ground(14, x)) < 0.001)
    for (let s = 0; s <= 14; s += 0.05) {
      assert.ok(Math.abs(ground(s, x) - ground(s - 0.05, x)) < 0.09)
    }
  }
})

test('All ten medals can be earned and the highest scoring film survives weaker runs', async () => {
  const { record, bestFilm, goals, filmKey } = await import('../src/krasj/hytta/records.js')
  const { storage } = await import('../src/storage.js')
  let best = 0,
    winner
  // A previous breakfast run has a different layout and scoring scale.
  storage.setItem('hytta.best', '999999')
  storage.setItem('hytta.film.1', '[1,2,3]')
  const earned = new Set()
  for (const input of [
    line(0, 0, 0, [29, 44]),
    line(0, 0, 0, [29, 44], 1),
    line(-4, 0, 0, [29, 44], 1),
    line(-5.5, 1, 0, [20, 26, 40], 2),
    line(2, 0, 0, [13, 20, 28, 44]),
    line(4.92, 4.92, 4.92, []),
    line(-9.45, -9.45, -9.45, []),
    line(9.45, 9.45, 9.45, []),
    line(-9.45, -9.45, -9.45, [22, 33, 44]),
    line(0, 0, 0, [29, 44]),
  ]) {
    const tape = []
    const r = play((state) => {
      const mask = input(state)
      tape.push(mask)
      return mask
    })
    record(r, tape)
    if (r.score > best) {
      winner = tape
      best = r.score
    }
    assert.deepEqual(bestFilm(), winner)
    for (const key of r.earned) {
      assert.equal(earned.has(key), false)
      earned.add(key)
    }
  }
  assert.equal(storage.getItem('hytta.best'), '999999')
  assert.equal(storage.getItem('hytta.film.1'), '[1,2,3]')
  assert.equal(earned.size, 10)
  assert.ok(goals(null).every((medal) => medal.earned && !medal.fresh))
  for (const corrupt of ['bad', '[0,32]', '[]', JSON.stringify(winner.slice(1))]) {
    storage.setItem(filmKey, corrupt)
    assert.equal(bestFilm(), null)
  }
})
