import { blendContact, sampleFinish } from './joints.js'
import { connectRoom, endpoint } from '../multiplayer/connection.js'
import { createCloner, createReconciler, createSmoother, createTickClock } from '../multiplayer/prediction.js'
import { createCourse } from './course.js'
import { createRace, stepRace } from './race.js'
import { duration as fruitDuration, pyramid, rollFruit, settleTicks } from './spill.js'
export { takeSeat } from '../multiplayer/connection.js'

// A one-shot query does not join a room or allocate a player slot.
export function checkActivity(show) {
  const ws = new WebSocket(endpoint())
  const timeout = setTimeout(() => ws.close(), 8000)
  let received = false
  ws.onopen = () => ws.send(JSON.stringify({ type: 'stats' }))
  ws.onmessage = ({ data }) => {
    // An entry preview reply may already be queued when a room takes over.
    if (received) return
    const stats = JSON.parse(data)
    if (stats.type === 'stats') {
      received = true
      show(stats)
    }
  }
  ws.onclose = () => {
    clearTimeout(timeout)
    if (!received) show(null)
  }
  return () => { received = true; ws.close() }
}

export function connect(join, handlers) {
  let looks, rivals
  return connectRoom(join, {
    ...handlers,
    auxiliary(m) {
      if (m.type === 'stats') handlers.activity?.(m)
      if (m.type === 'rivals') rivals = m.rivals
      if (m.type === 'looks') looks = m.looks
      if (m.type === 'ack') handlers.ack?.(m)
    },
    update(m) {
      if (m.phase !== 'results') rivals = undefined
      handlers.update({ ...m, looks, rivals })
    },
  })
}

const maxGap = 0.24
const playbackDelay = 0.08

// Advance through two consecutive server snapshots. Never slide a fallen
// player backwards across the course on respawn or interpolate past contact.
export function between(previous, current, dt) {
  if (!previous || previous.round !== current.round || previous.phase !== 'race') return current
  const span = current.time - previous.time
  if (span <= 0 || span > maxGap) return current
  const t = Math.max(0, Math.min(1, dt / span))
  const time = previous.time + span * t
  const riders = current.riders.map((r, i) => {
    const a = previous.riders[i]
    if (!a || r.id !== a.id) return r
    if (r.finish != null) return sampleFinish(a, r, previous.time, time)
    if ((r.s < a.s && !r.joints) || !!r.joints !== !!a.joints) return r
    const out = { ...r }
    for (const k of ['x', 'y', 's', 'tilt', 'lean', 'vx', 'vy', 'v', 'air']) out[k] = a[k] + (r[k] - a[k]) * t
    blendContact(out, a, r, t)
    if (r.fall && a.fall) out.spin = a.spin + (r.spin - a.spin) * t
    return out
  })
  return { ...current, riders, time }
}

// The room sends 15 snapshots/s. Pace the picture with the browser clock,
// not the arrival of a WebSocket message. Measure variation in transit time
// without assuming that client and server clocks share an epoch.
export function createPlayback() {
  const queue = []
  let offset, jitter, cursor, last, presented, newestStamp
  function reset() {
    queue.length = 0
    presented = undefined
  }
  function push(frame, now) {
    const prev = queue.at(-1)
    const stamp = now / 1000
    const observed = frame.time - stamp
    if (!prev || frame.round !== prev.round || frame.seed !== prev.seed || frame.time - prev.time > maxGap) {
      reset()
      offset = observed
      jitter = 0
      cursor = frame.time - playbackDelay
      last = stamp
    } else {
      if (frame.time <= prev.time) return
      const delta = observed - offset
      offset += delta * 0.1
      jitter += (Math.abs(delta) - jitter) * 0.1
    }
    newestStamp = stamp
    queue.push(frame)
    if (queue.length > 6) queue.shift()
  }
  function sample(now, onPresent) {
    // An ordered socket can deliver a whole backlog after a stall. Once
    // the cursor falls beyond the interpolation window, slewing it at
    // 6% would leave us stuck on the oldest packet for seconds. Re-anchor
    // once per burst, leaving enough history for interpolation.
    const newest = queue.at(-1).time
    if (newest - cursor > maxGap + playbackDelay) {
      cursor = newest - playbackDelay
      offset = newest - newestStamp
      jitter = 0
      last = newestStamp
    }
    const stamp = Math.max(last, now / 1000)
    const dt = stamp - last
    last = stamp
    // Leave one packet plus a small margin. Under jitter allow up to
    // 50 ms more. Slew gently, never predict a collision or water contact.
    const target = stamp + offset - playbackDelay - Math.min(0.05, jitter * 1.5)
    const correction = Math.max(-0.06, Math.min(0.06, (target - cursor - dt) * 3))
    cursor = Math.min(newest, cursor + dt * (1 + correction))
    while (queue.length > 1 && queue[1].time <= cursor) queue.shift()
    const [a, b] = queue
    // Keep cues and sound on the same clock. A burst of packets needs
    // just one HUD update, even after a dropped render frame.
    if (a !== presented) {
      presented = a
      onPresent?.(a)
    }
    if (!b || cursor <= a.time) return { ...a, riders: a.riders.slice() }
    return between(a, b, cursor - a.time)
  }
  return { push, sample, reset }
}

// Own-rider prediction. The room echoes the tick on which each stamped input
// took effect; the client runs the room's own stepRace on a one-rider copy,
// rewinds to every snapshot and replays what the room has not seen yet.
// Rivals stay on interpolated snapshots. Against an older room no echo ever
// arrives and the picture falls back to playback alone.

const RATE = 60
const { min, max } = Math
export const tickOf = (frame) => Math.round(frame.time * RATE)
// Snapshots round to millimetres. Anything beyond that is a real divergence.
const TOLERANCE = 0.002
const compared = ['x', 'y', 's', 'v', 'vx', 'vy']
const patched =
  'x y s v vx vy lean tilt yaw roll shock load sink edgeDepth throwL throwR air snowRoll spin'.split(' ')
const shown =
  'x y s v vx vy lean tilt yaw roll shock load snowRoll sink edgeDepth throwL throwR air fall spin'.split(' ')
const upright = (r) => !r.fall && !r.joints && r.finish == null && !r.dnf
const settled = (r) => r.finish != null || !!r.dnf

// The room's input semantics: steer and tilt persist, a jump lasts one step,
// and two packets inside one step share it.
const merge = (held, arriving) => ({ ...arriving.at(-1), jump: arriving.some((i) => i.jump) })
const hold = (input) => (input.jump ? { ...input, jump: false } : input)

// Shape a simulated rider like the room's public snapshot, for drawing.
function view(r) {
  const out = {}
  for (const k of shown) out[k] = r[k] ?? 0
  out.joints = r.joints
  out.touch = r.touch
  out.finish = r.finish
  out.finishX = r.finishX
  out.finishS = r.finishS
  out.skim = r.skim || undefined
  out.wake = r.wake || undefined
  out.onDeck = (r.support?.deck && !r.air) || undefined
  out.grind = !!r.grind || undefined
  out.grindCm = r.grindCm
  return out
}

function lerpView(a, b, t) {
  if (!a || t >= 1 || b.s < a.s - 1 || !!a.joints !== !!b.joints) return b
  const out = { ...b }
  for (const k of ['x', 'y', 's', 'tilt', 'lean', 'vx', 'vy', 'v', 'air']) out[k] = a[k] + (b[k] - a[k]) * t
  blendContact(out, a, b, t)
  return out
}

function replayFruit(race, spill, tick) {
  race.spill = { at: spill.at, kicks: spill.kicks.map((k) => k.slice()) }
  const p = race.course.picnic
  if (!p) return
  race.fruit = pyramid(p)
  const end = min(tick, spill.at + fruitDuration)
  for (let k = spill.at; k < end; k++) rollFruit(race.fruit, race.course, k - spill.at, race.spill.kicks)
  if (tick - spill.at > fruitDuration + settleTicks + 9) race.spill.kicks = []
}

export function createPrediction({
  send,
  keepalive = 250,
  snap = 6,
  halfLife = 0.1,
  course: makeCourse = createCourse,
} = {}) {
  const clock = createTickClock()
  const smoother = createSmoother({ keys: ['x', 'y', 's', 'lean', 'yaw', 'roll', 'tilt'], halfLife, snap })
  let rec,
    clone,
    key,
    id,
    held,
    lastSent = -Infinity,
    suspended = false,
    latest,
    echo
  let renderTick,
    lastRender,
    lastShown,
    raw,
    supported = false
  const rtts = []
  const stats = { corrections: 0, rebases: 0, last: 0, corrected: 0, suspended: 0 }

  function reset() {
    rec?.reset()
    rec = clone = key = latest = renderTick = lastRender = lastShown = raw = undefined
    suspended = false
    clock.reset()
    rtts.length = 0
  }

  // The articulated tumble lives in solver closures that cannot be copied.
  // Frames share it and the reconciler never replays a step while down.
  function step(race, input) {
    stepRace(race, new Map(input ? [[id, input]] : []))
    for (const t of race.tumbles.values()) clone.share(t)
  }
  const inert = (race) => !upright(race.riders[0])

  // Our own rider exactly as the room created it: same lanes, same order.
  function initial(state) {
    const course = makeCourse(state.seed, state.layout ?? 1)
    const starters = state.riders.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      start: state.players.find((p) => p.id === r.id)?.start ?? 0,
    }))
    const race = createRace(course, starters)
    race.riders = race.riders.filter((r) => r.id === id)
    return race
  }

  function patch(race, server, tick) {
    const r = race.riders[0]
    const moved = Math.hypot(r.x - server.x, r.s - server.s)
    for (const k of patched) r[k] = server[k] ?? 0
    r.pitch = server.tilt
    r.draft = server.draft
    r.stats = { ...r.stats, ...server.stats }
    r.skim = server.skim ?? 0
    r.wake = server.wake
    r.fall = 0
    r.joints = undefined
    r.touch = 0
    r.finish = null
    race.tumbles.delete(r.id)
    if (moved > 0.5) {
      r.support = null
      r.bed = null
    }
    race.tick = tick
    race.time = tick / RATE
  }

  // Compare the predicted state on the snapshot's tick. Patch only what the
  // room says differs; return a corrected copy, or nothing when it matches.
  function check(state, tick) {
    const server = latest.riders.find((r) => r.id === id)
    let fixed
    const spill = latest.spill
    if (spill && (state.spill?.at !== spill.at || state.spill.kicks.length !== spill.kicks.length)) {
      fixed = clone(state)
      replayFruit(fixed, spill, tick)
    }
    if (!server) return fixed
    const r = state.riders[0]
    const same =
      upright(r) === upright(server) &&
      settled(r) === settled(server) &&
      compared.every((k) => Math.abs(r[k] - server[k]) <= TOLERANCE)
    if (same) {
      if (suspended && upright(server)) suspended = false
      return fixed
    }
    stats.corrections++
    if (!upright(server)) {
      // A fall or finish the client did not foresee: follow the room until
      // the rider is back on skis. The articulated tumble is not in a snapshot.
      if (!suspended) stats.suspended++
      suspended = true
      return fixed
    }
    fixed ??= clone(state)
    patch(fixed, server, tick)
    stats.rebases++
    suspended = false
    return fixed
  }

  return {
    // Stamp and send an input. Returns the packet for an older caller too.
    input(action, now) {
      held = { steer: action.steer, tilt: action.tilt, jump: !!action.jump }
      const seq = rec ? rec.command(held, now, clock.ready ? clock.at(now) : undefined) : 0
      lastSent = now
      const packet = { type: 'input', ...action, ...(seq && { seq }) }
      send?.(packet)
      return packet
    },
    // A room that echoes inputs says so on entry. An older room never
    // does: then nothing is stamped or simulated and playback stays as is.
    welcome(m) {
      supported = !!m.echo
      // A new socket starts a new input history in the room.
      reset()
    },
    acknowledge(m, now) {
      if (m.type !== 'ack') return
      echo = { ...m, at: now }
      supported = true
    },
    // Feed every state message, in arrival order.
    update(state, now, own) {
      if (own !== undefined) id = own
      if (state.phase !== 'race' || !id || !supported) {
        if (key) reset()
        return
      }
      const round = state.round + ':' + state.seed
      const tick = tickOf(state)
      const server = state.riders.find((r) => r.id === id)
      if (key !== round) {
        reset()
        key = round
        if (!server) return
        // Start from the room's own initial state when we saw the start.
        const race = initial(state)
        clone = createCloner(race.course, race.terrain)
        rec = createReconciler({ step, clone, merge, hold, inert })
        if (tick <= 6) rec.start(race, 0)
        else {
          patch(race, server, tick)
          rec.start(race, tick)
        }
      }
      latest = state
      if (!rec || !server) return
      // Echoes stopped arriving (a stalled relay): stop predicting this heat.
      if (rec.pending > 120) {
        rec.reset()
        rec = undefined
        return
      }
      clock.seed(now, tick)
      // A room that echoes but sent nothing for this tick has applied none
      // of our stamped inputs yet; that too is worth knowing.
      const paired = echo?.round === state.round && echo.tick === tick
      for (const [sent] of rec.acknowledge(paired ? echo.inputs : [], clock, tick)) {
        rtts.push(now - sent)
        if (rtts.length > 15) rtts.shift()
      }
      const fix = rec.reconcile(tick, check)
      if (fix) {
        const a = fix.before?.riders[0],
          b = fix.after?.riders[0]
        stats.last = a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.s - b.s) : 0
        stats.corrected += stats.last
        if (lastShown) smoother.correct(view(a), view(b))
      }
    },
    // Live from GO against an echoing room; off while following the room
    // through a fall the client did not foresee.
    get active() {
      return !!rec?.active && supported && !suspended
    },
    // Send the held input again if the link has been quiet, to keep the
    // tick estimate fresh. A resend changes nothing in the room.
    keepalive(now) {
      if (rec && held && now - lastSent >= keepalive) this.input({ ...held, jump: false }, now)
    },
    // Replace our rider in a sampled frame with the predicted pose.
    apply(frame, now) {
      const i = frame.riders.findIndex((r) => r.id === id)
      const dt = lastRender === undefined ? 0 : max(0, (now - lastRender) / 1000)
      lastRender = now
      if (i < 0 || !rec || !clock.ready) return frame
      if (!this.active) {
        // Switching source is a jump in time, not an error to slide away:
        // it happens at GO and on a fall the client could not foresee.
        smoother.clear()
        lastShown = renderTick = undefined
        return frame
      }
      // A command sent now applies on step ceil(clock.at(now)); show the
      // state after it, with a tick of slack for the slewing below.
      const target = clock.at(now) + 2
      const ticks = dt * RATE
      // Slew towards a new latency estimate at up to half speed either way.
      const behind = target - (renderTick ?? target) - ticks
      if (renderTick === undefined || Math.abs(behind) > 30) renderTick = target
      else renderTick += ticks * (1 + max(-0.5, min(0.5, behind / 10)))
      rec.advance(Math.ceil(renderTick))
      const top = min(rec.present, Math.ceil(renderTick))
      const b = rec.frame(top)?.riders[0]
      const a = rec.frame(top - 1)?.riders[0]
      const pose = lerpView(a && view(a), view(b), 1 - (top - renderTick))
      raw = pose
      const own = { ...frame.riders[i], ...pose, draft: frame.riders[i].draft }
      const riders = frame.riders.slice()
      riders[i] = lastShown = smoother.apply(own, dt)
      return { ...frame, riders }
    },
    debug() {
      const sorted = rtts.slice().sort((a, b) => a - b)
      return {
        mode: !rec ? 'off' : !this.active ? (suspended ? 'room' : 'waiting') : 'predicting',
        rtt: sorted.length ? sorted[sorted.length >> 1] : undefined,
        pending: rec?.pending ?? 0,
        ahead: rec && latest ? rec.present - tickOf(latest) : 0,
        tick: renderTick,
        pose: raw && { x: raw.x, y: raw.y, s: raw.s },
        steps: rec?.steps ?? 0,
        replays: rec?.replays ?? 0,
        correction: stats.last,
        offset: smoother.size,
        ...stats,
      }
    },
    reset,
  }
}

// ?netDebug=1: a small corner readout of the prediction state.
export function netDebug(prediction, search = globalThis.location?.search) {
  if (new URLSearchParams(search ?? '').get('netDebug') !== '1') return
  const box = document.createElement('pre')
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;' +
    'color:#fff;background:#0009;border-radius:4px;pointer-events:none'
  document.body.append(box)
  let next = 0
  return (now) => {
    if (now < next) return
    next = now + 250
    const d = prediction.debug()
    box.textContent = [
      `net ${d.mode}`,
      `rtt ${d.rtt === undefined ? '–' : Math.round(d.rtt) + ' ms'}  ahead ${d.ahead} ticks`,
      `pending ${d.pending}  replays ${d.replays}`,
      `correction ${(d.last * 100).toFixed(1)} cm  offset ${(d.offset * 100).toFixed(1)} cm`,
      `rebases ${d.rebases}  room-only ${d.suspended}`,
    ].join('\n')
  }
}
