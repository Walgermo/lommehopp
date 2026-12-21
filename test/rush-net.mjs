// In-process Fjordrush network session: a real RushRoom on one side, a
// predicting (or legacy) client on the other, joined by simulated links.
// Time is virtual, so every run with the same options is identical.
import { RushRoom } from '../rooms.mjs'
import { createLink } from '../src/multiplayer/prediction.js'
import { createPlayback, createPrediction, tickOf } from '../src/rush/client.js'

const LOOP = 16

function peer(link, clock) {
  return { readyState: 1, bufferedAmount: 0, send: (s) => link.send(s, clock()), close() {}, ping() {} }
}

// options: { latency (one way, ms), jitter, loss, predict, oldServer, oldClient,
//   script: [[ms after GO, {steer, tilt, jump}]], rival: [[ms, input]], seed, duration,
//   inject: { at: ms, vx } }
export function runSession(o = {}) {
  const {
    latency = 50,
    jitter = 0,
    loss = 0,
    predict = true,
    oldServer = false,
    oldClient = false,
    script = [],
    rival = [],
    seed = 482913,
    duration = 8000,
    inject,
    lanes = [-0.6, 0.6],
    linkSeed = 7,
  } = o
  let now = 0
  const clock = () => now
  const room = new RushRoom('TESTAA', false, () => seed)
  room.seed = seed
  if (oldServer) room.privateMessage = undefined
  const down = createLink({ latency, jitter, loss, seed: linkSeed })
  const up = createLink({ latency, jitter, loss, seed: linkSeed + 1 })
  const rivalDown = createLink({ latency: 30 })
  const rivalUp = createLink({ latency: 30 })
  const me = room.join(peer(down, clock), { color: '#aabbcc', start: lanes[0] }, now, {
    id: 'p1',
    name: 'Siri',
  })
  const bot = room.join(peer(rivalDown, clock), { color: '#ccbbaa', start: lanes[1] }, now, {
    id: 'p2',
    name: 'Bo',
  })
  room.receive(me, { type: 'ready', ready: true, start: lanes[0] }, now)
  room.receive(bot, { type: 'ready', ready: true, start: lanes[1] }, now)

  // Server truth per tick: the state after `tick` steps.
  const truth = new Map()
  const stamp = room.stamp.bind(room)
  room.stamp = (tick) => {
    const r = room.race.riders.find((r) => r.id === me.id)
    const o = room.race.riders.find((q) => q.id !== me.id)
    truth.set(tick, { x: r.x, y: r.y, s: r.s, draft: r.draft, fall: r.fall, dx: o.x - r.x, ds: o.s - r.s })
    if (inject && room.race.time * 1000 >= inject.at && !inject.done) {
      inject.done = tick
      r.vx += inject.vx ?? 0
      r.v += inject.v ?? 0
    }
    stamp(tick)
  }
  const sent = []
  const prediction = createPrediction({
    send: (p) => (sent.push(p), up.send(JSON.stringify(oldClient ? strip(p) : p), now)),
  })
  const strip = ({ seq, ...p }) => p
  const playback = createPlayback()
  let id,
    state,
    go,
    frames = [],
    nextFrame = 0,
    rivalScript = rival.slice(),
    myScript = script.slice()
  const shown = []
  const send = (action) => {
    if (predict) prediction.input(action, now)
    else up.send(JSON.stringify({ type: 'input', ...action }), now)
  }
  const end = 3000 + duration + 400
  for (now = 0; now <= end; now++) {
    for (const raw of up.receive(now)) {
      const m = JSON.parse(raw)
      // The room never trusts a sequence from an old guard; mirror one.
      if (oldServer) delete m.seq
      room.receive(me, m, now)
    }
    for (const raw of rivalUp.receive(now)) room.receive(bot, JSON.parse(raw), now)
    rivalDown.receive(now)
    if (now % LOOP === 0) room.advance(now)
    for (const raw of down.receive(now)) {
      const m = JSON.parse(raw)
      if (m.type === 'welcome') {
        id = m.id
        if (predict) prediction.welcome(oldServer ? { ...m, echo: undefined } : m)
      }
      if (m.type === 'ack') prediction.acknowledge(m, now)
      if (m.type !== 'state') continue
      const previous = state
      state = m
      if (state.phase === 'race') playback.push(state, now)
      if (predict) prediction.update(state, now, id)
      if (previous?.phase === 'countdown' && state.phase === 'race') {
        go = now
        send({ steer: 0, tilt: 0, jump: false })
      }
    }
    if (go !== undefined) {
      while (rivalScript.length && now - go >= rivalScript[0][0]) {
        rivalUp.send(JSON.stringify({ type: 'input', ...rivalScript.shift()[1] }), now)
      }
      while (myScript.length && now - go >= myScript[0][0]) send(myScript.shift()[1])
    }
    if (now >= nextFrame) {
      nextFrame += 1000 / 60
      if (state?.phase === 'race' && go !== undefined) {
        let frame = playback.sample(now)
        if (predict) {
          prediction.keepalive(now)
          frame = prediction.apply(frame, now)
        }
        const r = frame.riders.find((r) => r.id === id)
        const active = predict && prediction.active
        const debug = predict ? prediction.debug() : undefined
        const tick = active ? debug.tick : frame.time * 60
        if (r) shown.push({ now, since: now - go, tick, x: r.x, y: r.y, s: r.s, lean: r.lean, active, debug })
      }
    }
  }
  return { room, truth, shown, sent, prediction, go, start: room.start, latency }
}

// Linear interpolation of the server truth at a fractional tick.
export function truthAt(truth, tick) {
  const a = truth.get(Math.floor(tick)),
    b = truth.get(Math.ceil(tick))
  // A respawn is a jump in the room too; there is no in-between to compare.
  if (!a || !b || Math.abs(b.s - a.s) > 2) return
  const t = tick - Math.floor(tick)
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, s: a.s + (b.s - a.s) * t }
}

export { tickOf }

// A fixed course of steering, tilt and jumps that keeps clear of the rival.
export const drive = [
  [400, { steer: 1, tilt: 0, jump: false }],
  [900, { steer: 0, tilt: 0, jump: false }],
  [1600, { steer: -1, tilt: 0, jump: false }],
  [2100, { steer: 0, tilt: 0, jump: true }],
  [2900, { steer: 1, tilt: 1, jump: false }],
  [3400, { steer: 0, tilt: 0, jump: false }],
  [4200, { steer: -1, tilt: 0, jump: false }],
  [4500, { steer: 0, tilt: -1, jump: false }],
  [5200, { steer: 0, tilt: 0, jump: true }],
]

// Before/after numbers for one network. `rtt` is the round trip; each way
// takes half. Input-to-motion compares two otherwise identical runs, one
// with an extra right turn at `press` ms after GO, and finds the first frame
// at which the simulated rider on screen responds at all (lean or position;
// the legacy client's cosmetic lean preview is not counted) and the first at
// which the position differs by 5 cm (visible).
export function measure({
  rtt = 0,
  jitter = 0,
  loss = 0,
  predict = true,
  duration = 6500,
  press = 4800,
} = {}) {
  const base = {
    latency: rtt / 2,
    jitter: jitter / 2,
    loss,
    predict,
    lanes: [-0.6, 1],
    duration,
    script: drive,
  }
  const run = runSession(base)
  const turned = runSession({
    ...base,
    script: [...drive.filter(([t]) => t < press), [press, { steer: 1, tilt: 0, jump: false }]],
  })
  let n = 0,
    sum = 0,
    max = 0,
    lead = 0,
    frames = 0
  for (const f of run.shown) {
    if (f.since < 300) continue
    const t = truthAt(run.truth, f.tick)
    if (!t) continue
    const e = Math.hypot(f.x - t.x, f.y - t.y, f.s - t.s)
    n++
    sum += e
    max = Math.max(max, e)
    // Where the room is right now, in its own clock.
    lead += ((f.tick - ((f.now - run.start) * 60) / 1000) * 1000) / 60
    frames++
  }
  const at = (limit, pose = false) => {
    const pressAt = run.go + press
    for (let i = 0; i < run.shown.length && i < turned.shown.length; i++) {
      const a = run.shown[i],
        b = turned.shown[i]
      if (b.now < pressAt) continue
      if (Math.hypot(a.x - b.x, a.y - b.y, a.s - b.s, pose ? a.lean - b.lean : 0) > limit)
        return b.now - pressAt
    }
  }
  const d = run.shown.at(-1).debug
  return {
    onset: at(1e-9, true),
    visible: at(0.05),
    mean: sum / n,
    max,
    lead: lead / frames,
    corrections: d ? d.replays : 0,
    correction: d ? d.corrected / Math.max(1, d.replays) : 0,
    stepsPerFrame: d ? d.steps / run.shown.length : 0,
  }
}
