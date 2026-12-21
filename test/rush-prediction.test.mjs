import assert from 'node:assert/strict'
import test from 'node:test'
import { RushRoom } from '../rooms.mjs'
import { drive, measure, runSession, truthAt } from './rush-net.mjs'

const RTTS = [0, 60, 150, 300]
const clear = { lanes: [-0.6, 1], script: drive, duration: 6500 }

test('Predicted own rider equals the room on every tick when nothing unforeseen happens', () => {
  for (const rtt of RTTS) {
    const run = runSession({ ...clear, latency: rtt / 2 })
    assert.equal(run.shown.at(-1).debug.rebases, 0, `RTT ${rtt}: no state ever needed patching`)
    let steady = 0
    for (const f of run.shown) {
      assert.ok(f.active, 'predicting from GO')
      const t = truthAt(run.truth, f.tick)
      // Steady input: away from a press until its echo is back. Around a
      // press the picture leads the echo by design and may be re-timed.
      if (!t || drive.some(([p]) => f.since > p - 40 && f.since < p + rtt + 200)) continue
      steady++
      const raw = f.debug.pose
      assert.ok(Math.hypot(raw.x - t.x, raw.y - t.y, raw.s - t.s) < 1e-9, `RTT ${rtt} at ${f.since} ms`)
      // On screen only a fading earlier correction can remain.
      assert.ok(Math.hypot(f.x - t.x, f.y - t.y, f.s - t.s) < 0.02)
    }
    assert.ok(steady > run.shown.length / 4, `RTT ${rtt}: ${steady} steady frames`)
  }
})

test('Input reaches the picture on the next frame at every latency, not after a round trip', () => {
  for (const rtt of RTTS) {
    const before = measure({ rtt, predict: false })
    const after = measure({ rtt, predict: true })
    assert.ok(after.onset <= 1000 / 60 + 1, `RTT ${rtt}: ${after.onset} ms`)
    // Five centimetres of real displacement come sooner by about half the
    // round trip plus the playback buffer.
    assert.ok(after.visible < before.visible - 60, `RTT ${rtt}: ${before.visible} → ${after.visible} ms`)
    // Today's picture trails the room; the predicted rider leads it.
    assert.ok(before.lead < -80 && after.lead > -20, `RTT ${rtt}: ${before.lead} → ${after.lead} ms`)
  }
})

test('An injected shove the client cannot predict converges without a teleport', () => {
  for (const rtt of [60, 300]) {
    const inject = { at: 2500, vx: 2.5, v: -1.5 }
    const run = runSession({ ...clear, script: drive.filter(([t]) => t < 1800), latency: rtt / 2, inject })
    assert.ok(inject.done, 'shove applied')
    const d = run.shown.at(-1).debug
    assert.ok(d.rebases >= 1)
    assert.equal(d.suspended, 0)
    let worst = 0,
      peak = 0,
      rawAt,
      shownAt
    for (let i = 1; i < run.shown.length; i++) {
      const f = run.shown[i],
        p = run.shown[i - 1]
      const t = truthAt(run.truth, f.tick),
        q = truthAt(run.truth, p.tick)
      if (!t || !q) continue
      // Screen motion never departs from the room's motion by more than a
      // few centimetres per frame: the error eases out instead of jumping.
      worst = Math.max(
        worst,
        Math.hypot(f.x - p.x - (t.x - q.x), f.s - p.s - (t.s - q.s), f.y - p.y - (t.y - q.y)),
      )
      const after = (f.tick * 1000) / 60 - inject.at
      if (after <= 0) continue
      const raw = Math.hypot(f.debug.pose.x - t.x, f.debug.pose.y - t.y, f.debug.pose.s - t.s)
      const shown = Math.hypot(f.x - t.x, f.y - t.y, f.s - t.s)
      peak = Math.max(peak, shown)
      // Snapshots carry millimetres and no hidden state (edge bed, trim
      // rates), so a patched prediction tracks within centimetres and
      // tightens with each snapshot rather than snapping back to exact.
      if (raw > 0.02) rawAt = undefined
      else rawAt ??= after
      if (shown > 0.01) shownAt = undefined
      else shownAt ??= after
    }
    assert.ok(peak > 0.05, 'the shove was visible as an error first')
    assert.ok(worst < 0.1, `RTT ${rtt}: ${worst} m frame-to-frame excess`)
    assert.ok(rawAt < rtt + 500, `RTT ${rtt}: prediction within 2 cm again after ${rawAt} ms`)
    assert.ok(shownAt < rtt + 1500, `RTT ${rtt}: picture within 1 cm after ${shownAt} ms`)
  }
})

test('Rider contact and rough links reconcile; the room still decides everything', () => {
  // Two riders steered into each other over a jittery, lossy link.
  const shove = {
    latency: 75,
    jitter: 40,
    loss: 0.03,
    lanes: [0, 0.13],
    duration: 6000,
    script: [
      [50, { steer: 1, tilt: 0, jump: false }],
      [600, { steer: 0, tilt: 0, jump: false }],
    ],
    rival: [
      [50, { steer: -1, tilt: 0, jump: false }],
      [600, { steer: 0, tilt: 0, jump: false }],
    ],
  }
  const predicted = runSession(shove)
  const legacy = runSession({ ...shove, predict: false })
  assert.ok(predicted.shown.at(-1).debug.rebases > 0, 'contact needed correction')
  // Prediction is cosmetic: the authoritative simulation is bit-identical.
  assert.deepEqual([...predicted.truth], [...legacy.truth])
  const anonymous = (room) => room.race.riders.map(({ id, ...r }) => r)
  assert.deepEqual(anonymous(predicted.room), anonymous(legacy.room))
  let jumps = 0
  for (let i = 1; i < predicted.shown.length; i++) {
    const a = predicted.shown[i - 1],
      b = predicted.shown[i]
    if (Math.hypot(b.x - a.x, b.s - a.s) > 2) jumps++
  }
  assert.equal(jumps, 0)
})

test("Old clients and old rooms keep today's behaviour", () => {
  // A new room serving an old client: no sequence, so no echo is ever sent.
  const old = runSession({ ...clear, latency: 40, predict: false })
  assert.equal(old.room.echo.size, 0)
  // A new client against an old room (no echo, sequence stripped): the
  // picture is exactly the playback, and the room sees ordinary inputs.
  const fallback = runSession({ ...clear, latency: 40, oldServer: true })
  assert.ok(fallback.shown.every((f) => !f.active))
  assert.equal(fallback.shown.at(-1).debug.mode, 'off')
  assert.ok(
    fallback.sent.every((p) => p.seq === undefined),
    'nothing stamped for an old room',
  )
  assert.deepEqual(
    fallback.shown.map(({ x, y, s }) => [x, y, s]),
    old.shown.map(({ x, y, s }) => [x, y, s]),
  )
  assert.deepEqual([...fallback.truth], [...old.truth])
})

test('The room echoes the first tick of each stamped input, merging packets inside one step', () => {
  const sent = []
  const peer = () => ({ readyState: 1, bufferedAmount: 0, send: (s) => sent.push(JSON.parse(s)), close() {} })
  const room = new RushRoom('ECHOAA', false, () => 1)
  const a = room.join(peer(), { start: 0 }, 0, { id: 'a', name: 'A' })
  const b = room.join(peer(), { start: 0.5 }, 0, { id: 'b', name: 'B' })
  room.receive(a, { type: 'ready', ready: true }, 0)
  room.receive(b, { type: 'ready', ready: true }, 0)
  assert.equal(sent.find((m) => m.type === 'welcome').echo, 1)
  room.advance(16)
  room.advance(3016)
  assert.equal(room.phase, 'race')
  room.receive(a, { type: 'input', steer: 1, tilt: 0, jump: true, seq: 1 }, 3020)
  room.receive(a, { type: 'input', steer: -1, tilt: 0, jump: false, seq: 2 }, 3021)
  room.receive(b, { type: 'input', steer: 1, tilt: 0, jump: false }, 3021)
  sent.length = 0
  room.nextUpdate = 0
  room.advance(3100)
  const acks = sent.filter((m) => m.type === 'ack')
  assert.equal(acks.length, 1, 'only the stamping racer gets an echo')
  assert.deepEqual(acks[0].inputs, [[0, 2]])
  assert.equal(acks[0].tick, room.race.tick)
  // The echo precedes the frame, which stays identical for every peer.
  const frames = sent.filter((m) => m.type === 'state')
  assert.equal(frames.length, 2)
  assert.deepEqual(frames[0], frames[1])
  assert.ok(sent.indexOf(acks[0]) < sent.indexOf(frames[0]))
  // The merged jump still fired on that first step.
  assert.ok(
    room.race.riders[0].hopTick !== undefined ||
      room.race.riders[0].air > 0 ||
      room.race.riders[0].hopBuffer >= 0,
  )
})
