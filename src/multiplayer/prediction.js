// Client-side prediction with server reconciliation, independent of any game
// mode. The room stays authoritative: it only echoes which input sequence
// took effect on which simulation tick. The client replays the same fixed
// step from its own history and patches what it could not foresee, such as
// contact with a rival. Prediction only ever changes what one screen shows.

const { abs, ceil, exp, hypot, LN2, max, min } = Math

// Deep copies for history frames. References into world data (the roots,
// and anything marked with share) stay shared, so identity checks such as
// `rider.grind !== deck` hold after a rewind. restore() turns a frame back
// into live state and reuses the live objects it was copied from: caches
// keyed by object identity (a WeakMap of solver state, say) stay warm.
export function createCloner(...roots) {
  const shared = new WeakSet()
  const origin = new WeakMap()
  const stack = [...roots]
  while (stack.length) {
    const o = stack.pop()
    if (o === null || typeof o !== 'object' || shared.has(o)) continue
    shared.add(o)
    if (ArrayBuffer.isView(o)) continue
    if (o instanceof Map) for (const [k, v] of o) stack.push(k, v)
    else for (const k in o) stack.push(o[k])
  }
  const blank = (o) =>
    ArrayBuffer.isView(o)
      ? o.slice()
      : o instanceof Map
        ? new Map()
        : Array.isArray(o)
          ? new Array(o.length)
          : Object.create(Object.getPrototypeOf(o))
  function fill(out, o, seen, each) {
    if (ArrayBuffer.isView(o)) {
      if (out !== o) out.set(o)
    } else if (o instanceof Map) {
      out.clear()
      for (const [k, v] of o) out.set(each(k, seen), each(v, seen))
    } else if (Array.isArray(o)) {
      out.length = o.length
      for (let i = 0; i < o.length; i++) out[i] = each(o[i], seen)
    } else {
      for (const k of Object.keys(out)) if (!Object.hasOwn(o, k)) delete out[k]
      for (const k of Object.keys(o)) out[k] = each(o[k], seen)
    }
    return out
  }
  function copy(o, seen) {
    if (o === null || typeof o !== 'object' || shared.has(o)) return o
    let out = seen.get(o)
    if (out) return out
    out = blank(o)
    seen.set(o, out)
    origin.set(out, o)
    return fill(out, o, seen, copy)
  }
  function revive(o, seen) {
    if (o === null || typeof o !== 'object' || shared.has(o)) return o
    let out = seen.get(o)
    if (out) return out
    let live = origin.get(o)
    while (live && origin.has(live)) live = origin.get(live)
    out =
      live && Object.getPrototypeOf(live) === Object.getPrototypeOf(o) && !seen.has(live) ? live : blank(o)
    seen.set(o, out)
    return fill(out, o, seen, revive)
  }
  const clone = (o) => copy(o, new Map())
  clone.restore = (o) => revive(o, new Map())
  // Mark state that cannot be copied (a closure-driven solver, say) as
  // shared. Frames then hold the live object; pair with the reconciler's
  // `inert` so it never re-steps one.
  clone.share = (o) => o && typeof o === 'object' && shared.add(o)
  return clone
}

// Maps a local send time to the tick on which the room will apply a command
// sent then. Each echoed sequence is one sample of upstream latency plus the
// room's loop phase. The median shrugs off jitter and resend stalls.
export function createTickClock({ rate = 60, window = 15 } = {}) {
  const samples = []
  let lead
  return {
    sample(sent, tick) {
      samples.push(tick - (sent * rate) / 1000)
      if (samples.length > window) samples.shift()
      const sorted = samples.slice().sort((a, b) => a - b)
      // Ticks are integers. Without jitter, samples spread evenly over one tick.
      lead = sorted[sorted.length >> 1] - 0.5
    },
    // Before any echo, estimate from a snapshot: its tick plus a round trip guess.
    seed(now, tick, rtt = 100) {
      if (lead === undefined) lead = tick - (now * rate) / 1000 + (rtt * rate) / 1000
    },
    at: (now) => (lead === undefined ? undefined : (now * rate) / 1000 + lead),
    get ready() {
      return lead !== undefined
    },
    get samples() {
      return samples.length
    },
    reset() {
      samples.length = 0
      lead = undefined
    },
  }
}

const latest = (held, arriving) => arriving.at(-1)
const same = (a, b) => {
  if (a === b) return true
  if (!a || !b) return false
  for (const k in a) if (a[k] !== b[k]) return false
  for (const k in b) if (!(k in a)) return false
  return true
}

// step(state, input, tick) advances a state by one fixed tick in place.
// merge(held, arriving) is the input for a tick on which commands arrive;
// hold(input) is what the room keeps applying on later ticks (for example
// with a one-shot jump cleared). Both must mirror the server exactly.
// inert(state) says input cannot affect the next step (the avatar is down
// or done), so a late echo for that tick needs no replay.
export function createReconciler({
  step,
  clone,
  merge = latest,
  hold = (i) => i,
  inert = () => false,
  horizon = 120,
}) {
  const commands = [] // { seq, input, sent, tick, confirmed }
  const frames = new Map() // tick -> state after `tick` steps
  const used = new Map() // tick -> input applied on that step
  let seq = 0,
    oldest, // the earliest frame kept for a rewind
    settled, // the last authoritative tick
    present,
    acked = 0,
    echoed = -Infinity,
    steps = 0,
    replays = 0,
    live,
    liveTick
  const restore = clone.restore ?? clone

  function inputAt(k) {
    let held, arriving
    for (const c of commands) {
      if (c.tick < k) held = c
      else if (c.tick === k) (arriving ??= []).push(c.input)
      else break
    }
    if (arriving) return merge(held && hold(held.input), arriving)
    return held && hold(held.input)
  }
  // Commands stay ordered by tick because the room applies them in order.
  function place(c, tick) {
    const i = commands.indexOf(c)
    const floor = i > 0 ? commands[i - 1].tick : -Infinity
    c.tick = max(floor, tick)
  }
  // Frames are copies; one live state is stepped in place and only rebuilt
  // from a frame when the timeline rewinds.
  function simulate(from, to) {
    if (liveTick !== from) {
      live = restore(frames.get(from))
      liveTick = from
    }
    for (let k = from; k < to; k++) {
      const input = inputAt(k)
      step(live, input, k)
      steps++
      liveTick = k + 1
      used.set(k, input)
      frames.set(k + 1, clone(live))
    }
    present = max(present, to)
  }
  // The earliest step whose input no longer matches what was simulated.
  function firstChange() {
    for (let k = oldest; k < present; k++)
      if (!same(used.get(k), inputAt(k)) && !inert(frames.get(k))) return k
    return Infinity
  }

  return {
    // Stamp a command. The caller sends { ...input, seq } and keeps it here
    // until the room confirms the tick it applied on.
    command(input, now, tick) {
      const c = { seq: ++seq, input, sent: now, tick: Infinity, confirmed: false }
      commands.push(c)
      place(c, max(ceil(tick ?? present ?? 0), oldest ?? -Infinity, echoed))
      return c.seq
    },
    // A fresh authoritative start: no history, nothing pending survives.
    start(state, tick) {
      frames.clear()
      used.clear()
      commands.length = 0
      echoed = -Infinity
      oldest = settled = present = tick
      liveTick = undefined
      frames.set(tick, clone(state))
    },
    get active() {
      return oldest !== undefined
    },
    get settled() {
      return settled
    },
    get present() {
      return present
    },
    get pending() {
      return commands.filter((c) => !c.confirmed).length
    },
    // Work done, for budgets and the debug readout.
    get steps() {
      return steps
    },
    get replays() {
      return replays
    },
    get lastAcked() {
      return acked
    },
    frame: (tick) => frames.get(tick),
    // log: [[tick, seq], ...] as echoed by the room up to `tick`, oldest
    // first. A sequence missing from the log was merged into the next
    // entry's tick; one beyond it has not been applied before `tick`.
    // Clock samples come from commands that took effect alone.
    acknowledge(log, clock, tick) {
      const samples = []
      for (const c of commands) {
        if (c.confirmed) continue
        const entry = log?.find(([, s]) => s >= c.seq)
        if (!entry) break
        if (entry[1] === c.seq) samples.push([c.sent, entry[0]])
        c.confirmed = true
        c.tick = entry[0]
        acked = max(acked, c.seq)
      }
      for (const [sent, at] of samples) clock?.sample(sent, at)
      if (tick !== undefined) echoed = max(echoed, tick)
      this.retime(clock)
      return samples
    },
    // Re-stamp unconfirmed commands with the latest clock estimate, never
    // before the last echo, which proves they had not been applied yet.
    retime(clock) {
      for (const c of commands) {
        if (c.confirmed) continue
        place(c, max(echoed, clock?.ready ? ceil(clock.at(c.sent)) : c.tick))
      }
    },
    // Rewind to the authoritative tick, let `check` compare (and if needed
    // patch a copy of) the predicted state there, then replay to the present.
    // Returns { before, after } present states when anything changed.
    reconcile(tick, check) {
      if (oldest === undefined || tick < settled) return
      const before = frames.get(present)
      const target = present
      let dirty = firstChange()
      if (dirty < tick) {
        simulate(dirty, tick)
        dirty = tick
      } else if (tick > present) simulate(present, tick)
      const fixed = check(frames.get(tick), tick)
      if (fixed) {
        frames.set(tick, fixed)
        dirty = min(dirty, tick)
        liveTick = undefined
      }
      settled = tick
      // An input may act on hidden state (a buffered jump) without moving
      // the rider yet. Keep every frame an unconfirmed command could still
      // be moved to, so a late echo rewinds to the true tick.
      let keep = tick
      for (const c of commands) if (!c.confirmed) keep = min(keep, c.tick)
      keep = max(keep, oldest)
      for (const k of frames.keys()) if (k < keep) frames.delete(k)
      for (const k of used.keys()) if (k < keep) used.delete(k)
      while (commands.length > 1 && commands[1].confirmed && commands[1].tick < keep) commands.shift()
      oldest = keep
      if (dirty === Infinity) return
      present = dirty
      replays++
      simulate(dirty, max(dirty, target))
      return { before, after: frames.get(present) }
    },
    // Step forward to a tick, but never beyond the horizon past the last
    // authoritative state; a stalled link should freeze, not run away.
    advance(tick, budget = 30) {
      if (oldest === undefined) return
      // A fresh command can land on a tick already on screen: that is the
      // input taking effect, so replay at once rather than at the next echo.
      const changed = firstChange()
      if (changed < present) simulate(changed, present)
      const to = min(Math.floor(tick), settled + horizon, present + budget)
      if (to > present) simulate(present, to)
      return frames.get(present)
    },
    reset() {
      frames.clear()
      used.clear()
      commands.length = 0
      oldest = settled = present = live = liveTick = undefined
      acked = 0
      echoed = -Infinity
    },
  }
}

// A decaying visual offset. Corrections move the picture, never the state.
// Large errors (a respawn, a hard knock) snap instead of sliding.
export function createSmoother({ keys, halfLife = 0.1, snap = 4, distance = ['x', 'y', 's'] }) {
  const offset = Object.fromEntries(keys.map((k) => [k, 0]))
  let last = 0
  return {
    // `before` is what was on screen, `after` the corrected state.
    correct(before, after) {
      if (!before || !after) return 0
      const delta = keys.map((k) => offset[k] + (before[k] ?? 0) - (after[k] ?? 0))
      const size = hypot(...distance.map((k) => delta[keys.indexOf(k)]))
      last = hypot(...distance.map((k) => (before[k] ?? 0) - (after[k] ?? 0)))
      if (!(size <= snap)) return (this.clear(), last)
      keys.forEach((k, i) => (offset[k] = delta[i]))
      return last
    },
    apply(pose, dt) {
      const decay = exp((-LN2 * max(0, dt)) / halfLife)
      const out = { ...pose }
      for (const k of keys) {
        offset[k] *= decay
        if (abs(offset[k]) < 1e-5) offset[k] = 0
        out[k] = (pose[k] ?? 0) + offset[k]
      }
      return out
    },
    clear() {
      for (const k of keys) offset[k] = 0
    },
    get size() {
      return hypot(...distance.map((k) => offset[k]))
    },
    get last() {
      return last
    },
  }
}

// A deterministic stand-in for a reliable, ordered socket. Lost segments are
// retransmitted after `rto` ms and hold back everything behind them, the way
// TCP does. Jitter and loss come from the send time, so two runs that differ
// in one message still share every other delay.
export function createLink({ latency = 0, jitter = 0, loss = 0, rto = 200, seed = 1 } = {}) {
  const queue = []
  let tail = -Infinity
  const noise = (t, salt) => {
    let h = (Math.imul(Math.round(t * 1000) ^ seed, 2654435761) ^ salt) >>> 0
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0
    h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  return {
    send(message, now) {
      let at = now + latency + jitter * noise(now, 0x9e37)
      if (loss && noise(now, 0x51ed) < loss) at += rto
      tail = max(tail, at)
      queue.push([tail, message])
    },
    receive(now) {
      const out = []
      while (queue.length && queue[0][0] <= now) out.push(queue.shift()[1])
      return out
    },
    get size() {
      return queue.length
    },
  }
}
