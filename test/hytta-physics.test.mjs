import test from 'node:test'
import assert from 'node:assert/strict'
import { CHIMNEY_BONUS, FINALE } from '../src/krasj/hytta/chimney.js'
import { freshRun, ground, HZ, START, LIP, step } from '../src/krasj/hytta/physics.js'
import { direct, direction, motionFrames } from '../src/krasj/hytta/direction.js'
import { directTVHit, TV } from '../src/krasj/hytta/signoff.js'
import { OBJECTS, TABLE, SILL, LINTEL } from '../src/krasj/hytta/layout.js'
import { SKI_LENGTH, BODY_HEIGHT, SKI_TIP } from '../src/krasj/hytta/scale.js'

function play(input, watch) {
  const r = freshRun()
  while (!r.done && r.tick < 17 * HZ) {
    step(r, input(r))
    watch?.(r)
  }
  assert.ok(r.done && r.finishAt && !r.tumbling && !r.air)
  assert.ok(r.tick >= 6 * HZ && r.tick <= 14 * HZ)
  assert.equal(Math.hypot(r.v, r.vx, r.vy), 0)
  assert.equal(r.projectiles.length, 0)
  assert.equal(r.falling.length, 0)
  assert.equal(r.score, r.events.reduce((sum, e) => sum + e.points, 0) + (r.chimneyAt ? CHIMNEY_BONUS : 0))
  assert.equal(r.secondary, r.events.filter((e) => e.source >= 0).length)
  assert.equal(r.events.length, new Set(r.events.map((e) => e.id)).size)
  assert.equal(
    r.events.length,
    r.broken.reduce((sum, marked) => sum + marked, 0),
  )
  return r
}

// Aim for a point across the hill. Initiate a final carve or raise
// the nose a given number of ticks before reaching the lip.
function line(x = 0, turn = 0, duration = 0, lift = 0) {
  return (r) => {
    if (r.jumpAt >= 0) return 0
    const remaining = ((LIP - r.s) / r.v) * HZ
    const dx = x - r.x - r.vx * 0.09
    const steer = remaining <= duration ? turn : Math.abs(dx) < 0.14 ? 0 : dx < 0 ? 4 : 8
    return steer | (lift <= 2 ? lift : remaining <= lift ? 1 : 0)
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
    for (const kind of ['fork', 'knife', 'napkin', 'satsuma']) assert.equal(count(kind), 4)
  }
})

test('A ski fits on a dinner plate and clears the open window by centimetres', () => {
  const size = (kind) => OBJECTS.find((o) => o.kind === kind)
  assert.equal(size('julplate').w, 0.28)
  assert.ok(size('fork').d < SKI_LENGTH && size('knife').d > SKI_LENGTH)
  for (const side of [-1, 1]) {
    const through = play(line(side * 1.52))
    const clip = play(line(side * 1.74))
    const pane = (r) => r.events.find((e) => OBJECTS[e.id].kind === 'window')
    assert.equal(pane(through), undefined)
    assert.ok(pane(clip))
  }
})

test('A centre run catches the first ribbe with the ski, then fractures the table in waves', () => {
  const r = play(() => 0)
  const hits = (kind) => r.events.filter((e) => OBJECTS[e.id].kind === kind)
  const bays = hits('banquet')
  assert.equal(r.events[0].source, -1)
  assert.equal(OBJECTS[r.events[0].id].kind, 'ribbe')
  assert.ok(bays.length >= 5)
  assert.ok(bays.at(-1).tick - bays[0].tick > HZ / 2)
  assert.equal(r.platters, 6)
  assert.ok(hits('julplate').length >= 20)
  assert.ok(hits('julglass').length >= 20)
  assert.ok(r.secondary >= 80)
  assert.deepEqual(
    r.events.filter((e) => e.sweep),
    [hits('ribbe').at(-1)],
  )
  assert.ok(hits('ribbe').at(-1).points > 2500)
  const edge = play(line(0, 8, 32))
  assert.ok(edge.platters < 6 && !edge.events.some((e) => e.sweep))
  assert.ok(edge.events.some((e) => e.source < 0 && OBJECTS[e.id].kind === 'juletre'))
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
  const r = play(line(0, 4, 8))
  assert.ok(r.events.some((e) => e.id === tv.id && e.source < 0))
})

test('Only the jumper triggers the TV cutaway, even when debris breaks the set in a chain', () => {
  for (const turn of [0, 8]) {
    let first = 0
    const cuts = []
    const r = play(line(0, 4, turn), (state) => {
      if (directTVHit(state.events, first)) cuts.push(state.tick)
      first = state.events.length
    })
    const hit = r.events.find((e) => e.id === TV.id)
    assert.ok(hit.points > 0 && r.broken[TV.id])
    assert.equal(hit.source === -1, turn === 8)
    assert.deepEqual(cuts, turn === 8 ? [hit.tick] : [])
  }
})

test('Gravity accelerates the skier into automatic takeoff and every angle clears the sill', () => {
  assert.ok(ground(START) - ground(LIP) > 32)
  assert.equal(ground(LIP), 0.6)
  assert.equal(ground(18), 0)
  for (const steer of [0, 4, 8]) {
    const heights = []
    for (const lift of [2, 0, 1]) {
      const r = freshRun()
      const speeds = []
      while (r.s < 18) {
        step(r, steer | lift)
        if (r.tick % HZ === 0) speeds.push(r.speed)
        assert.ok(Math.abs(r.x) < 4.5 && r.y >= ground(r.s, r.x))
        assert.equal(r.jumpAt >= 0, r.s >= LIP)
        if (r.jumpAt === r.tick) {
          assert.ok(r.speed * 3.6 > 85 && r.speed * 3.6 < 100)
          assert.ok(Math.abs(Math.hypot(r.v, r.vx, r.vy) - r.speed) < 0.15)
        }
      }
      assert.ok(speeds[0] < speeds[1] && speeds[1] < speeds[2])
      assert.ok(r.air && r.y > SILL && r.y + BODY_HEIGHT < LINTEL)
      heights.push(r.y)
    }
    assert.ok(heights[0] < heights[1] && heights[2] > heights[0] + 1)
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
          assert.equal(hit.x, hit.contactX)
          assert.ok(Math.abs(hit.x - r.x) <= SKI_TIP + Math.abs(r.vx) / HZ)
          assert.ok(Math.abs(hit.x) >= 1.57)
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
      assert.ok(Math.abs(fragment.s - previous) <= 22 / HZ)
      if (fragment.v < 0 && previous < fragment.s) bounced = true
      previous = fragment.s
    },
  )
  assert.ok(bounced)
})

test('Pitch and entry direction select different targets and reward a cross-room chain', () => {
  const idle = play(line())
  const high = play(() => 1)
  const bell = play(line(-2.65, 8, 1.5, 1))
  const kitchen = play(line(0, 8, 32))
  const cross = play(line(3, 4, 22, 2))
  const hit = (r, kind) => r.events.some((e) => e.source < 0 && OBJECTS[e.id].kind === kind)
  assert.equal(high.angle, 22)
  assert.ok(hit(high, 'chandelier') && !hit(idle, 'chandelier'))
  assert.ok(hit(bell, 'bell') && !hit(high, 'bell'))
  assert.ok(hit(kitchen, 'island'))
  assert.ok(hit(cross, 'ribbe') && hit(cross, 'television'))
  assert.ok(cross.score > idle.score)
  const bank = play(line(0, 8, 8))
  assert.ok(bank.events.some((e) => OBJECTS[e.id].kind === 'trophy' && !e.fall && e.source >= 0))
})

test('Glancing impacts deflect the wood and a hard carom reverses the skier before settling', () => {
  for (const side of [-1, 1]) {
    const e = play(line(side * 1.17)).events.find((e) => OBJECTS[e.id].kind === 'banquet')
    assert.ok(e.vx * side < -2)
  }
  for (const [input, limit] of [
    [() => 0, 48.23],
    [line(0, 4, 12, 2), 49.63],
    [line(0, 4, 39), 9.63],
  ]) {
    let wall = 0
    const r = play(input, (state) => {
      if (wall || state.tick !== state.wallAt) return
      if (limit === 9.63) {
        assert.equal(state.x, -limit)
        assert.ok(state.vx > 0)
      } else {
        assert.equal(state.s, limit)
        assert.ok(state.v < 0)
      }
      wall = state.tick
    })
    assert.ok(wall && r.finishAt > wall && r.slideAt > 0)
  }
  assert.equal(play(line(0, 4, 8)).wallAt, -HZ)
})

test('No inputs can change the flight, crash, score or resting pose after takeoff', () => {
  for (const approach of [line(), line(0, 4, 12, 2), line(0, 8, 32, 1)]) {
    const clean = play(approach)
    const mash = play((r) => (r.jumpAt < 0 ? approach(r) : r.tick % 32))
    assert.deepEqual(mash, clean)
  }
})

test('The camera slows from takeoff and follows the entire chain without touching the score', () => {
  const shot = direction()
  const reduced = direction()
  const film = direction()
  const steadyHighlight = direction()
  const cuts = new Set()
  const r = play(line(), (state) => {
    direct(shot, state)
    direct(film, state, false, 580)
    direct(reduced, state, true)
    direct(steadyHighlight, state, true, 580)
    assert.equal(steadyHighlight.kind, 'chase')
    if (state.tick === 580) assert.ok(steadyHighlight.rate < 0.3)
    assert.equal(reduced.rate, state.jumpAt >= 0 ? 0.5 : 1)
    assert.equal(reduced.kind, 'chase')
    if (state.jumpAt < 0) assert.equal(shot.rate, 1)
    if (state.tick === 580) assert.ok(film.rate < 0.3)
    cuts.add(shot.kind)
    if (state.events.length) {
      assert.equal(shot.impact, state.events[0].tick)
      assert.ok(shot.rate > 0 && shot.rate <= (state.fireworksAt ? 0.85 : 0.3))
    } else if (state.jumpAt >= 0) assert.equal(shot.rate, 0.32)
  })
  assert.deepEqual([...cuts], ['chase', 'impact', 'wide', 'finish'])
  assert.deepEqual(r, play(line()))
})

test('Slow motion tracks sub-tick travel without breaking the first platter early', () => {
  const motion = motionFrames()
  const r = freshRun()
  const shot = direction()
  let previousS
  while (!r.events.length) {
    previousS = r.s
    motion.before(r, shot)
    step(r, 0)
    direct(shot, r)
  }
  const hit = r.events[0]
  assert.ok(shot.rate < 0.15)
  for (const fraction of [0, 0.25, 0.5, 0.75]) {
    const sampled = motion.sample(r, fraction)
    assert.equal(sampled.tick, r.tick - 1 + fraction)
    assert.equal(sampled.s, previousS + (r.s - previousS) * fraction)
    assert.equal(sampled.broken[hit.id], 0)
    assert.equal(r.broken[hit.id], 1)
  }
  motion.before(r, shot)
  step(r, 0)
  assert.equal(motion.sample(r, 0).broken[hit.id], 1)
})

test('Dishes fall from their own table and each projectile must physically reach its target', () => {
  let bank = false,
    falling = false,
    deep = false
  const seen = new Set()
  for (const turn of [0, 4, 8]) {
    for (const duration of turn ? [2, 5, 8, 12, 15, 22, 26, 32, 39, 48, 60] : [0]) {
      for (const lift of [0, 1, 2, 5, 10, 15, 20, 25, 40]) {
        const r = play(line(0, turn, duration, lift))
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
        assert.ok(state.y >= ground(state.s, state.x) && (state.s < 18 || state.y + BODY_HEIGHT < 7))
        assert.ok(state.chain >= 0 && state.chain <= 1)
        assert.ok(state.multiplier >= 1 && state.multiplier <= 4)
        assert.ok(state.angle >= 7 && state.angle <= 22)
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
    for (let s = START; s <= LIP; s += 0.05) {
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
  storage.setItem('hytta.jul.best', '999999')
  for (const input of [
    line(),
    () => 1,
    line(-2.65, 8, 1.5, 1),
    line(0, 4, 2, 2),
    line(0, 8, 8),
    line(3, 4, 22, 2),
    line(),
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
  assert.equal(storage.getItem('hytta.jul.best'), '999999')
  assert.equal(earned.size, 10)
  assert.ok(goals(null).every((medal) => medal.earned && !medal.fresh))
  const aftertouch = winner.slice()
  aftertouch[aftertouch.length - 1] = 1
  for (const corrupt of [
    'bad',
    '[0,16]',
    '[]',
    JSON.stringify(winner.slice(1)),
    JSON.stringify(aftertouch),
  ]) {
    storage.setItem(filmKey, corrupt)
    assert.equal(bestFilm(), null)
  }
})

test('a straight high launch earns a single chimney bonus and a complete rooftop replay', () => {
  const shot = direction()
  const tape = []
  const live = play(
    (r) => {
      const input = r.jumpAt < 0 ? 1 : 0
      tape.push(input)
      return input
    },
    (r) => {
      direct(shot, r)
      if (r.chimneyAt) {
        assert.equal(r.hearthAt, r.finishAt)
        assert.equal(r.chimneyAt, r.finishAt)
        assert.equal(r.events.reduce((sum, e) => sum + e.points, 0) + CHIMNEY_BONUS, r.score)
        if (r.tick === r.chimneyAt) assert.equal(shot.kind, 'firebox')
      }
    },
  )
  assert.ok(live.chimneyAt > 0 && live.tick - live.chimneyAt >= FINALE * HZ)
  assert.equal(shot.kind, 'nordlys')
  const replay = freshRun()
  const steady = direction()
  for (const input of tape) {
    step(replay, input)
    direct(steady, replay, true)
    if (replay.chimneyAt) assert.equal(steady.rate, 0.5)
  }
  assert.deepEqual(replay, live)
  assert.equal(steady.kind, 'nordlys')
})

test('the firebox catches the swept ski, but the sill, lintel and stone cheeks rebound', () => {
  for (const [x, y, inside] of [
    [0, 0.31, true],
    [0, 0.29, false],
    [0, 2.3, false],
    [1.53, 1, false],
    [-1.54, 1, false],
  ]) {
    const r = freshRun()
    Object.assign(r, { tick: 600, jumpAt: 400, s: 48.227, x, y, v: 22, vy: -4, air: true })
    step(r, 0)
    assert.equal(!!r.chimneyAt, inside)
    if (inside) assert.equal(r.v, 0)
    else assert.ok(r.v < 0)
  }
})
