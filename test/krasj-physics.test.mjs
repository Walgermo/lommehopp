import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRun,
  step,
  MAX_TICKS,
  HZ,
  kickWindow,
  groundHeight,
  groundSlope,
} from '../src/krasj/physics.js'
import { LENGTH, OBJECTS, HOUSES, RAMPS, bounds, routeX, height } from '../src/krasj/layout.js'
import { checkpoint, newGoal, observe, pierBonus, record, risk, saveLine, pinShot, pinnedShot } from '../src/krasj/mastery.js'
import { practiceFrom, watchRun } from '../src/krasj/run.js'
import { ISLANDS } from '../src/krasj/islands.js'

function run(input, watch) {
  const r = createRun()
  while (!r.done && r.tick < MAX_TICKS) {
    step(r, input(r))
    watch?.(r)
  }
  assert.equal(r.s, LENGTH)
  assert.equal(r.done, true)
  assert.equal(r.hits, r.events.length)
  assert.equal(
    r.score,
    r.events.reduce((total, event) => total + event.points, 0),
  )
  assert.equal(r.secondary, r.events.filter((event) => event.secondary).length)
  assert.equal(r.hits, new Set(r.events.map((event) => event.id)).size)
  assert.equal(r.pending.length, 0)
  return r
}

// Tap a steering key at most once every 75 ms, aiming just ahead of
// the skier. Use only the same action masks available to a human.
function pilot(first, second, finish, braking = true, pierOffset = 0, hotelOffset = 0) {
  let steer = 0,
    lastKick = 0
  return (r) => {
    if (r.tick % 9 === 0) {
      const s = r.s + 0.14 * r.v
      const target = routeX(s, s < 184 ? first : s < 308 ? second : finish) +
        (s >= 312 ? pierOffset : s >= 213 && s < 267 ? hotelOffset : 0)
      const error = target - r.x - r.vx * 0.11
      steer = Math.abs(error) < 0.52 ? 0 : error < 0 ? 4 : 8
    }
    const brake = braking && first < 0 && r.s >= 94 && r.s < 116
    const kick = kickWindow(r) && r.kick >= 1 && r.tick > lastKick + 20
    if (kick) lastKick = r.tick
    return steer | (brake ? 2 : 1) | (kick ? 16 : 0)
  }
}

test('All eight lines reach their intended landmarks, score competitively and replay exactly', () => {
  const scores = []
  const reactions = new Set()
  for (const first of [-1, 1])
    for (const second of [-1, 1])
      for (const finish of [-1, 1]) {
        const input = pilot(first, second, finish)
        const inputs = []
        const r = run((state) => {
          const mask = input(state)
          if (mask !== state.lastMask) inputs.push([state.tick, mask])
          return mask
        })
        const route = [
          first < 0 ? 'creek' : 'cafe',
          second < 0 ? 'mill' : 'hotel',
          finish < 0 ? 'bell' : 'pier',
        ]
        assert.deepEqual(r.route, route)
        for (const zone of route)
          assert.ok(
            r.events.some((e) => !e.secondary && e.zone === zone),
            zone,
          )
        assert.equal(r.switched, first !== second)
        assert.equal(r.banked, first < 0)
        assert.ok(r.events.some((e) => e.multiplier === 4))
        const goal = r.events.find((e) => e.zone === route[2] && e.kind === (finish < 0 ? 'bell' : 'sled'))
        assert.ok(goal && !goal.secondary)
        for (const hit of r.events) {
          if (!hit.secondary) {
            reactions.add(hit.reaction)
            assert.equal(hit.root, hit.id)
            continue
          }
          assert.equal(hit.switchBonus, 0)
          assert.ok(r.events.some((e) => !e.secondary && e.id === hit.root))
          assert.ok(
            r.events.some(
              (e) =>
                e.root === hit.root &&
                e.tick < hit.tick &&
                e.launches.some((launch) => launch.id === hit.id && launch.tick === hit.tick),
            ),
          )
        }
        scores.push(r.score)
        let cursor = 0,
          held = 0
        const replay = run(({ tick }) => {
          if (inputs[cursor]?.[0] === tick) held = inputs[cursor++][1]
          return held
        })
        assert.deepEqual(r, replay)
        step(replay, 31)
        assert.deepEqual(r, replay)
      }
  assert.deepEqual(reactions, new Set(['graze', 'snag', 'slide', 'kick', 'hit']))
  assert.ok(Math.min(...scores) > Math.max(...scores) * 0.8)
})

test('A ski held straight or the old single-tap exploit cannot match an intentional line', () => {
  const reference = run(pilot(-1, -1, 1))
  for (const release of [0, 41, 42, 43, 180, 240, 300]) {
    for (const steer of [4, 8]) {
      const r = run(({ tick }) => (tick < release ? 1 | steer : 1))
      assert.ok(r.score < reference.score * 0.5)
      assert.ok(!r.events.some((e) => e.multiplier === 4))
    }
  }
})

test('Inside-bank braking pays once, refills the kick and beats full tuck in the creek', () => {
  const banked = run(pilot(-1, -1, -1), (r) => {
    const hit = r.events.at(-1)
    if (hit?.bonus === 'brake' && hit.tick === r.tick) {
      assert.equal(r.kick, 1)
      assert.ok(r.brakeTicks >= 18)
    }
  })
  const straight = run(pilot(-1, -1, -1, false))
  assert.equal(banked.events.filter((e) => e.bonus === 'brake').length, 1)
  assert.equal(straight.banked, false)
  const points = (r) => r.events.reduce((sum, e) => (e.zone === 'creek' ? sum + e.points : sum), 0)
  assert.ok(points(banked) > points(straight))
})

test('The curved café lip clears the snow and the landing bypass stays playable', () => {
  const ramp = RAMPS[0],
    cafe = HOUSES.find((h) => h.kind === 'cafe')
  const lip = ramp.s + ramp.d
  assert.ok(Math.abs(groundHeight(lip, ramp.x) - height(lip, ramp.x) - ramp.h) < 1e-6)
  let entry
  const r = run(pilot(1, -1, -1), (state) => {
    if (entry == null && state.s >= cafe.s) entry = state.air
  })
  assert.ok(entry > 0.8 && entry < 3)
  assert.ok(r.events.some((e) => e.s === cafe.s && e.kind === 'glass' && !e.secondary))
  assert.ok(r.events.some((e) => e.zone === 'cafe' && e.kind === 'cake'))
  const bypass = run((state) => {
    const dx = 10 - state.x - state.vx * 0.11
    return dx > 0.6 ? 8 : dx < -0.6 ? 4 : 0
  })
  assert.ok(!bypass.events.some((e) => e.s === cafe.s && e.kind === 'glass'))
  assert.ok(bypass.events.some((e) => e.zone === 'cafe' && e.kind === 'table'))
})

// Isolate a single strike with a known contact offset and launch speed.
function approach(o, offset = 0, charged = false) {
  const r = createRun()
  r.s = o.s - o.d / 2 - 0.6
  r.x = o.x + offset * (o.w / 2 + 0.37)
  r.v = 24
  r.y = groundHeight(r.s, r.x)
  r.vy = r.v * groundSlope(r.s, r.x)
  r.tick = HZ
  if (charged) r.kickAt = r.tick
  step(r, 0)
  return r
}

test('Glancing, head-on and charged strikes send the same table to different targets', () => {
  const table = OBJECTS.find((o) => o.kind === 'table' && o.s === 100)
  const hits = [approach(table, -0.88), approach(table, 0.88), approach(table), approach(table, 0, true)].map(
    (r) => r.events.find((e) => e.id === table.id),
  )
  assert.deepEqual(
    hits.map((e) => e.reaction),
    ['graze', 'graze', 'snag', 'kick'],
  )
  assert.equal(hits[0].side, -hits[1].side)
  assert.ok(hits[3].points > hits[2].points)
  assert.equal(new Set(hits.map((e) => e.launches.map((l) => l.id).join(','))).size, 4)
})

test('A serving cart breaks a pane before its splinters hit an outdoor barrel', () => {
  const cart = OBJECTS.find((o) => o.kind === 'cart' && o.house === 'lodge')
  const r = approach(cart)
  for (let i = 0; i < 90; i++) step(r, 4)
  const glass = r.events.find((e) => e.kind === 'glass' && e.root === cart.id)
  const barrel = r.events.find((e) => e.kind === 'barrel' && e.root === cart.id && !OBJECTS[e.id].house)
  assert.ok(glass.secondary && barrel.secondary)
  assert.ok(glass.tick < barrel.tick)
})

test('A kick uses a fresh press, extends the chain and does not itself give points', () => {
  const r = createRun()
  while (!r.hits && !r.done) step(r, 0)
  step(r, 0)
  assert.ok(kickWindow(r))
  const { expires, v, score } = r
  step(r, 16 | 8)
  assert.ok(r.v > v && r.vx > 0)
  assert.ok(r.expires > expires)
  assert.equal(r.score, score)
  const at = r.kickAt
  assert.equal(r.kick, 0)
  while (!r.done) step(r, 16)
  assert.equal(r.kickAt, at)
  const jump = createRun()
  step(jump, 16)
  assert.ok(jump.air > 0 && jump.jumpAt === 1)
  for (let n = 0; n < 30; n++) step(jump, 16)
  assert.equal(jump.kick, 1)
})

test('Coast, tuck, brake and switching sides clear both wooded banks without snapping', () => {
  // Keep trying to return to the centre. This puts the skier on the
  // left edge of the first bank and the right edge of the second.
  const centre = (r) => (r.x <= 0 ? 1 | 8 : 1 | 4)
  for (const input of [() => 0, () => 1, () => 2, centre, pilot(-1, 1, -1), pilot(1, -1, 1)]) {
    const sides = new Map()
    let lastX = 0
    run(input, (r) => {
      for (const island of ISLANDS) {
        const taper = 1 - Math.abs(r.s - island.s) / island.d
        if (taper <= 0) continue
        const dx = r.x - island.x
        assert.ok(Math.abs(dx) >= taper * island.w + 0.55)
        assert.ok(Math.abs(r.x - lastX) < 0.2)
        if (!sides.has(island)) sides.set(island, Math.sign(dx))
        assert.equal(Math.sign(dx), sides.get(island))
      }
      lastX = r.x
    })
    assert.equal(sides.size, ISLANDS.length)
    if (input === centre) assert.deepEqual([...sides.values()], [-1, 1])
  }
})

test('Both extreme steers, tuck, braking and mixed controls stay on the surveyed hill', () => {
  const coast = run(() => 0)
  assert.ok(coast.tick / HZ > 16 && coast.tick / HZ < 22)
  assert.ok(run(() => 1).tick < coast.tick)
  assert.ok(run(() => 2).tick > coast.tick)
  for (let seed = 0; seed < 24; seed++) {
    let input = seed
    let lastY = height(0, 0)
    run(
      (r) => {
        if (seed < 2) return seed ? 4 : 8
        if (r.tick % 23 === 0) input = Math.imul(input, 1664525) + 1013904223
        return input >>> 27
      },
      (r) => {
        const { left, right } = bounds(r.s)
        assert.ok(r.x >= left + 0.55 && r.x <= right - 0.55)
        assert.ok(r.air >= 0 && r.y >= groundHeight(r.s, r.x))
        assert.ok(r.y - lastY < 0.3)
        assert.ok(r.kick >= 0 && r.kick <= 1 && r.chain >= 0 && r.chain <= 1)
        assert.ok(r.multiplier < 4 || (r.combo >= 13 && r.setups >= 2))
        lastY = r.y
      },
    )
  }
})

test('All eight lines require actual hits, with independent star and score records', () => {
  const indexes = new Set()
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      for (const c of [-1, 1]) {
        const goal = newGoal()
        const r = run(pilot(a, b, c), (state) => {
          observe(goal, state)
          risk(goal, state)
        })
        const { index, stars } = saveLine('Skier', r, goal)
        indexes.add(index)
        assert.equal(stars, a === 1 && b === 1 ? 0 : 3)
        const lower = { ...r, score: r.score - 100 }
        saveLine('skier', lower, { ...goal, stars: 1 })
        assert.deepEqual(record('SKIER', index), { score: r.score, duel: r.score, stars: Math.max(stars, 1) })
        assert.equal(record('Other', index).score, 0)
        const noFinish = { ...r, events: r.events.filter((e) => e.kind !== (c < 0 ? 'bell' : 'sled')) }
        assert.equal(saveLine('Other', noFinish, goal), null)
        const noOpening = { ...r, events: r.events.filter((e) => e.zone !== r.route[0] || e.secondary) }
        assert.equal(saveLine('Other', noOpening, goal), null)
        assert.equal(saveLine('Other', r, { ...goal, retry: checkpoint(r, goal) }), null)
        assert.equal(record('Other', index).score, 0)
      }
  assert.equal(indexes.size, 8)
})

test('Risk can beat or lose to banking without changing a single point or physics tick', () => {
  for (const first of [-1, 1]) {
    const safe = newGoal(),
      wager = newGoal()
    const r = run(pilot(first, 1, -1), (state) => {
      for (const goal of [safe, wager]) observe(goal, state)
      if (safe.stars) safe.banked = true
      risk(safe, state)
      risk(wager, state)
    })
    assert.deepEqual(r, run(pilot(first, 1, -1)))
    assert.equal(safe.stars, 1)
    assert.equal(wager.stars, first < 0 ? 3 : 0)
    assert.equal(checkpoint(r, wager).kind, first < 0 ? 'finish' : 'shot')
    const late = newGoal()
    late.stars = 1
    risk(late, r)
    assert.equal(late.riskAt, 0)
  }
})

test('Practice rewinds two seconds before the longest dropped link and takes fresh controls', () => {
  const history = [[0, 1]]
  const goal = newGoal()
  const original = run(
    () => 1,
    (r) => observe(goal, r),
  )
  const retry = checkpoint(original, goal)
  assert.equal(retry.kind, 'combo')
  assert.equal(retry.tick, goal.brokenAt - 2 * HZ)
  const changed = [...history, [retry.tick, 4]]
  const { run: restored, inputs } = practiceFrom(changed, retry.tick)
  assert.deepEqual(inputs, history)
  assert.equal(restored.tick, retry.tick)
  const next = newGoal()
  next.retry = retry
  while (!restored.done) {
    step(restored, 1)
    observe(next, restored)
  }
  assert.equal(next.saved, false)
  assert.equal(restored.score, original.score)
  assert.notEqual(watchRun(changed).score, original.score)
})

test('The bell beats glancing hits but a full sled sweep takes the local pier duel on each approach', () => {
  for (const first of [-1, 1])
    for (const second of [-1, 1]) {
      const bell = run(pilot(first, second, -1))
      const skim = newGoal(),
        sweep = newGoal()
      const glance = run(pilot(first, second, 1), (state) => observe(skim, state))
      const precise = run(pilot(first, second, 1, true, 1.2), (state) => observe(sweep, state))
      assert.equal(sweep.crates, 3)
      assert.equal(pierBonus(glance, skim), 0)
      assert.ok(glance.score < bell.score && precise.score < bell.score)
      assert.ok(precise.score + pierBonus(precise, sweep) > bell.score)
      const { index } = saveLine('Duel', precise, sweep)
      saveLine('Duel', glance, skim)
      const best = record('Duel', index)
      assert.equal(best.score, Math.max(glance.score, precise.score))
      assert.equal(best.duel, precise.score + 3600)
      assert.deepEqual(precise, run(pilot(first, second, 1, true, 1.2)))
    }
})

test('Grand pays both a window bank and a cart-rack-crate chain from each opener', () => {
  for (const first of [-1, 1]) {
    for (const [offset, trick] of [[-2, 'table'], [0.6, 'bank']]) {
      const goal = newGoal()
      const ride = run(pilot(first, 1, 1, true, 0, offset), (state) => {
        observe(goal, state)
        risk(goal, state)
      })
      assert.equal(goal.trick, trick)
      assert.equal(goal.stars, 3)
      if (trick === 'table') assert.equal(OBJECTS[goal.cart.root].kind, 'glass')
      else assert.equal(goal.rack.root, goal.cart.root)
      assert.deepEqual(ride, run(pilot(first, 1, 1, true, 0, offset)))
    }
  }
})

test('An earlier rack impact cannot impersonate a cart shot. Pinned approaches restore only the prefix.', () => {
  const goal = newGoal()
  const steer = pilot(1, 1, 1)
  const inputs = []
  const ride = run((state) => {
    const mask = steer(state)
    if (mask !== state.lastMask) inputs.push([state.tick, mask])
    return mask
  }, (state) => {
    observe(goal, state)
    risk(goal, state)
  })
  assert.equal(goal.blocked, 'rack')
  assert.equal(goal.stars, 0)
  const retry = checkpoint(ride, goal)
  pinShot('Pinner', inputs, retry, ride.route[1])
  const pin = pinnedShot('PINNER')
  assert.equal(pinnedShot('Someone else'), null)
  assert.equal(pin.retry.tick, retry.tick)
  assert.equal(pin.zone, 'hotel')
  assert.ok(pin.inputs.every(([tick]) => tick < retry.tick))
  assert.deepEqual(practiceFrom(pin.inputs, pin.retry.tick), practiceFrom(inputs, retry.tick))
})
