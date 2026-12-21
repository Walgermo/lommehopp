import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createCloner,
  createLink,
  createReconciler,
  createSmoother,
  createTickClock,
} from '../src/multiplayer/prediction.js'

// A toy mode with nothing to do with skiing: a cart on a rail with thrust,
// a one-shot boost and drag. Only its step function is mode specific.
function cartStep(state, input) {
  const thrust = input?.thrust ?? 0
  state.v += thrust * 0.05 + (input?.boost ? 0.5 : 0) - state.v * 0.01
  state.x += state.v / 60
  state.log.push(state.x)
  if (state.log.length > 4) state.log.shift()
}
const merge = (held, arriving) => ({ ...arriving.at(-1), boost: arriving.some((i) => i.boost) })
const hold = (input) => ({ ...input, boost: false })

// The authoritative side: applies the latest received input on each tick,
// merges a boost across packets inside one tick and echoes [tick, seq].
function cartServer() {
  const state = { x: 0, v: 0, log: [] }
  let input, logged
  const echo = [],
    truth = new Map([[0, { ...state }]])
  return {
    state,
    truth,
    receive(m) {
      input = { thrust: m.thrust, boost: m.boost || !!input?.boost, seq: m.seq }
    },
    tick(k) {
      if (input?.seq !== logged) echo.push([k, (logged = input.seq)])
      cartStep(state, input)
      if (input) input.boost = false
      truth.set(k + 1, { x: state.x, v: state.v })
    },
    echo: () => echo.slice(-30),
  }
}

test('A mode-agnostic reconciler matches a delayed authority exactly and answers input on the next frame', () => {
  for (const latency of [0, 40, 150]) {
    const server = cartServer()
    const up = createLink({ latency }),
      down = createLink({ latency })
    const clock = createTickClock()
    const clone = createCloner()
    const rec = createReconciler({ step: cartStep, clone, merge, hold })
    rec.start({ x: 0, v: 0, log: [] }, 0)
    const script = new Map([
      [300, { thrust: 1 }],
      [900, { thrust: 1, boost: true }],
      [1400, { thrust: -1 }],
      [2100, { thrust: 0 }],
    ])
    let tick = 0,
      firstMove,
      checked = 0
    for (let now = 0; now < 4000; now++) {
      for (const m of up.receive(now)) server.receive(m)
      // The authority steps every tick of its clock; it reports every fourth.
      while (tick < Math.floor((now * 60) / 1000)) {
        server.tick(tick++)
        if (tick % 4 === 0) down.send({ tick, state: { ...server.state }, echo: server.echo() }, now)
      }
      for (const m of down.receive(now)) {
        clock.seed(now, m.tick, 0)
        rec.acknowledge(m.echo, clock, m.tick)
        rec.reconcile(m.tick, (predicted) => {
          // No unpredictable events here: the rewound state must be exact.
          assert.equal(predicted.x, m.state.x)
          assert.equal(predicted.v, m.state.v)
          checked++
        })
      }
      const input = script.get(now)
      if (input) {
        const seq = rec.command(input, now, clock.at(now))
        up.send({ ...input, seq }, now)
      }
      if (clock.ready && now % 16 === 0) {
        const shown = rec.advance(Math.ceil(clock.at(now)) + 1)
        if (now >= 300 && firstMove === undefined && shown.v > 0) firstMove = now - 300
      }
    }
    assert.ok(checked > 50)
    // The thrust is on screen by the first frame after the press.
    assert.ok(firstMove <= 16, `latency ${latency}: input shown after ${firstMove} ms`)
    // Every predicted frame the authority has reached agrees bit for bit.
    for (let k = rec.settled; k <= rec.present; k++) {
      const t = server.truth.get(k)
      if (t) assert.equal(rec.frame(k).x, t.x)
    }
  }
})

test('A late echo rewinds to the true tick, including hidden one-shot state', () => {
  const clone = createCloner()
  const rec = createReconciler({ step: cartStep, clone, merge, hold })
  rec.start({ x: 0, v: 0, log: [] }, 0)
  rec.command({ thrust: 0, boost: true }, 0, 5)
  rec.advance(20)
  assert.ok(rec.frame(6).v > 0.4)
  // The room actually applied it on tick 8.
  rec.acknowledge([[8, 1]], undefined, 12)
  const fix = rec.reconcile(12, () => undefined)
  assert.ok(fix, 'replayed')
  assert.equal(rec.frame(12).v.toFixed(6), (0.5 * 0.99 ** 3).toFixed(6))
  assert.equal(rec.present, 20)
})

test('A command the echo has not reached is moved past the echoed tick', () => {
  const rec = createReconciler({ step: cartStep, clone: createCloner(), merge, hold })
  rec.start({ x: 0, v: 0, log: [] }, 0)
  rec.command({ thrust: 1 }, 0, 2)
  rec.advance(10)
  assert.ok(rec.frame(10).v > 0)
  rec.acknowledge([], undefined, 8)
  rec.reconcile(8, () => undefined)
  assert.equal(rec.frame(8).v, 0)
  assert.ok(rec.frame(10).v > 0)
})

test('Patched divergence replays forward; the caller sees before and after', () => {
  const rec = createReconciler({ step: cartStep, clone: createCloner() })
  rec.start({ x: 0, v: 1, log: [] }, 0)
  rec.advance(30)
  const fix = rec.reconcile(10, (s) => ({ ...s, v: 3, log: [] }))
  assert.ok(fix.after.x > fix.before.x)
  assert.equal(rec.present, 30)
  assert.equal(rec.frame(10).v, 3)
  // Nothing changed: no replay, no correction.
  assert.equal(
    rec.reconcile(14, () => undefined),
    undefined,
  )
})

test('Inert steps never replay: a solver that cannot be copied is only stepped forward', () => {
  let solved = 0
  const solver = { step: () => solved++ }
  const step = (s, input) => {
    if (s.down) s.solver.step()
    else s.x += input?.dx ?? 0
    if (s.x >= 3) s.down = true
  }
  const clone = createCloner()
  clone.share(solver)
  const rec = createReconciler({ step, clone, inert: (s) => s.down })
  rec.start({ x: 0, down: false, solver }, 0)
  rec.command({ dx: 1 }, 0, 0)
  rec.advance(10)
  assert.equal(solved, 7)
  // An echo that moves a later command inside the fall changes nothing.
  rec.command({ dx: 0 }, 0, 6)
  rec.acknowledge(
    [
      [0, 1],
      [8, 2],
    ],
    undefined,
    9,
  )
  assert.equal(
    rec.reconcile(9, () => undefined),
    undefined,
  )
  assert.equal(solved, 7)
  assert.equal(rec.frame(9).solver, solver)
})

test('Frames copy live state, keep world data shared and restore into the same objects', () => {
  class Vec {
    constructor(x) {
      this.x = x
    }
    twice() {
      return this.x * 2
    }
  }
  const world = { deck: { id: 'deck' } }
  const live = {
    pos: new Vec(1),
    list: [1, 2],
    map: new Map([['a', { n: 1 }]]),
    on: world.deck,
    f32: new Float32Array([1]),
  }
  const clone = createCloner(world)
  const frame = clone(live)
  assert.notEqual(frame.pos, live.pos)
  assert.equal(frame.pos.twice(), 2)
  assert.equal(frame.on, world.deck)
  live.pos.x = 9
  live.list.push(3)
  live.map.get('a').n = 5
  live.extra = true
  const back = clone.restore(frame)
  assert.equal(back.pos, live.pos)
  assert.equal(back.pos.x, 1)
  assert.deepEqual(back.list, [1, 2])
  assert.equal(back.map.get('a').n, 1)
  assert.equal(back.on, world.deck)
  assert.equal('extra' in back, false)
  assert.equal(frame.pos.x, 1, 'the frame itself is untouched')
})

test('The smoother eases corrections, snaps large ones and never edits its input', () => {
  const smooth = createSmoother({ keys: ['x', 's'], halfLife: 0.1, snap: 4, distance: ['x', 's'] })
  smooth.correct({ x: 1, s: 10 }, { x: 0, s: 10 })
  const pose = { x: 0, s: 10 }
  assert.equal(smooth.apply(pose, 0).x, 1)
  assert.ok(Math.abs(smooth.apply(pose, 0.1).x - 0.5) < 1e-9)
  assert.equal(pose.x, 0)
  smooth.correct({ x: 0, s: 30 }, { x: 0, s: 10 })
  assert.equal(smooth.size, 0)
  assert.equal(smooth.last, 20)
})

test('The simulated link keeps order, holds back segments behind a loss and is reproducible', () => {
  const run = () => {
    const link = createLink({ latency: 30, jitter: 20, loss: 0.2, rto: 200, seed: 3 })
    const got = []
    for (let t = 0; t < 2000; t++) {
      if (t % 10 === 0) link.send(t, t)
      for (const m of link.receive(t)) got.push([t, m])
    }
    return got
  }
  const got = run()
  assert.deepEqual(got, run())
  assert.deepEqual(
    got.map(([, m]) => m),
    got.map(([, m]) => m).sort((a, b) => a - b),
  )
  const delays = got.map(([t, m]) => t - m)
  assert.ok(Math.min(...delays) >= 30)
  assert.ok(Math.max(...delays) >= 230)
})

test('The tick clock learns upstream delay from echoes', () => {
  const clock = createTickClock()
  assert.equal(clock.ready, false)
  for (let i = 0; i < 20; i++) {
    const sent = 1000 + i * 37
    clock.sample(sent, Math.ceil(((sent + 50) * 60) / 1000))
  }
  const now = 3000
  assert.ok(Math.abs(Math.ceil(clock.at(now)) - Math.ceil(((now + 50) * 60) / 1000)) <= 1)
})
