// The shared mode shell (src/core/shell.js): frame order, fixed steps, slow
// motion, variable stride, throttling, pause/visibility/device loss. The
// equivalence tests replay random frame timings through each mode's former
// hand-written loop and through the shell, and require the same ticks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ABORT, BREAK, createShell } from '../src/core/shell.js'

function fakeHost() {
  const listeners = new Map()
  const on = (target) => (type, f) => {
    const key = target + type
    if (!listeners.has(key)) listeners.set(key, [])
    listeners.get(key).push(f)
  }
  let time = 0
  const frames = []
  const win = {
    requestAnimationFrame: (f) => frames.push(f),
    cancelAnimationFrame() {},
    performance: { now: () => time },
    addEventListener: on('window:'),
  }
  const doc = { hidden: false, addEventListener: on('document:') }
  const canvas = { addEventListener: on('canvas:') }
  return {
    win,
    doc,
    canvas,
    emit(target, type, event = {}) {
      for (const f of listeners.get(target + ':' + type) ?? []) f(event)
    },
    // Run the pending animation frame at time `t` (ms).
    tick(t) {
      time = t
      const pending = frames.splice(0)
      for (const f of pending) f(t)
    },
    set time(t) {
      time = t
    },
  }
}

// Deterministic frame intervals: 60 Hz with jitter and the odd long frame.
function intervals(n, seed = 7) {
  let s = seed
  const random = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
  return Array.from({ length: n }, () => {
    const r = random()
    return r < 0.05 ? 40 + 80 * random() : 16.667 + (random() - 0.5) * 6
  })
}

async function booted(mode, options = {}) {
  const host = fakeHost()
  const shell = createShell(mode, { canvas: host.canvas, window: host.win, document: host.doc, ...options })
  await shell.boot()
  return { host, shell }
}

test('a 120 Hz clock steps twice per 60 Hz frame and renders between ticks', async () => {
  let ticks = 0
  const alphas = []
  const { host } = await booted(
    {
      name: 'test',
      simulating: () => true,
      step: () => void ticks++,
      render: (alpha) => alphas.push(alpha),
    },
    { units: 120, maxDelta: 0.25 },
  )
  let t = 0
  for (let i = 0; i < 60; i++) host.tick((t += 1000 / 60))
  assert.ok(Math.abs(ticks - 120) <= 1, String(ticks))
  assert.equal(alphas.length, 60)
  for (const a of alphas) assert.ok(a >= 0 && a <= 1)
})

test('rate scales simulation time (slow motion) and maxDelta caps a long frame', async () => {
  let ticks = 0
  const { host } = await booted(
    { name: 'test', simulating: () => true, rate: () => 0.125, step: () => void ticks++, render() {} },
    { units: 120, maxDelta: 0.12 },
  )
  host.tick(1000)
  host.tick(2000) // one second: capped at 0.12 s, an eighth speed
  assert.equal(ticks, Math.floor(2 * 0.12 * 120 * 0.125))
})

test('canStep, BREAK and ABORT end the stepping as the old loops did', async () => {
  let ticks = 0,
    drawn = 0,
    result
  const { host, shell } = await booted(
    {
      name: 'test',
      simulating: () => true,
      canStep: () => ticks < 5,
      step: () => {
        ticks++
        return result
      },
      render: () => void drawn++,
    },
    { units: 120, maxDelta: 1 },
  )
  host.tick(100) // 0.1 s = 12 ticks due, five allowed
  assert.equal(ticks, 5)
  assert.equal(drawn, 1)
  ticks = 0
  shell.clock.reset()
  result = BREAK
  host.tick(200)
  assert.equal(ticks, 1)
  assert.equal(drawn, 2)
  result = ABORT
  ticks = 0
  host.tick(300)
  assert.equal(ticks, 1)
  assert.equal(drawn, 2, 'an aborted frame draws nothing')
})

test('held, lost and hidden frames neither step nor draw; pause and resume are reported', async () => {
  const events = []
  let drawn = 0
  const { host, shell } = await booted({
    name: 'test',
    render: () => void drawn++,
    pause: (why) => events.push('pause:' + why),
    resume: (why) => events.push('resume:' + why),
  })
  host.tick(16)
  shell.setHeld(true)
  host.tick(32)
  shell.setHeld(false)
  host.tick(48)
  host.doc.hidden = true
  host.emit('document', 'visibilitychange')
  host.tick(64)
  host.doc.hidden = false
  host.emit('document', 'visibilitychange')
  host.tick(80)
  host.emit('canvas', 'rendererlost')
  host.tick(96)
  assert.equal(drawn, 3)
  assert.deepEqual(events, ['pause:hidden', 'resume:visible', 'pause:lost'])
  assert.equal(shell.lost, true)
})

test('pauseOnBlur reports a blur; resize and pagehide reach the mode', async () => {
  const events = []
  const { host } = await booted(
    {
      name: 'test',
      render() {},
      pause: (why) => events.push(why),
      resize: () => events.push('resize'),
      dispose: (e) => events.push('dispose:' + e.persisted),
    },
    { pauseOnBlur: true },
  )
  host.emit('window', 'blur')
  host.emit('window', 'resize')
  host.emit('window', 'pagehide', { persisted: false })
  assert.deepEqual(events, ['blur', 'resize', 'dispose:false'])
})

test('throttle carries skipped time into the next drawn frame', async () => {
  const deltas = []
  const { host } = await booted({ name: 'test', throttle: () => 40, render: (a, dt) => deltas.push(dt) })
  let t = 0
  for (let i = 0; i < 12; i++) host.tick((t += 1000 / 60))
  // Draws every third frame (>= 40 ms), each carrying three frames of time.
  assert.equal(deltas.length, 4)
  for (const dt of deltas.slice(1)) assert.ok(Math.abs(dt - 0.05) < 1e-9)
})

test('throttle without carry drops the skipped time (main game touch idle)', async () => {
  const deltas = []
  const { host } = await booted(
    { name: 'test', throttle: () => 32, render: (a, dt) => deltas.push(dt) },
    { carry: false },
  )
  let t = 0
  for (let i = 0; i < 12; i++) host.tick((t += 1000 / 60))
  assert.ok(deltas.length >= 1)
  for (const dt of deltas) assert.ok(Math.abs(dt - 1 / 60) < 1e-9)
})

test('pre ends a frame before throttling and update; background runs even when held', async () => {
  const seen = []
  let paused = true
  const { host, shell } = await booted({
    name: 'test',
    background: () => void seen.push('bg'),
    pre: () => paused,
    update: () => void seen.push('update'),
    render: () => seen.push('render'),
  })
  host.tick(16)
  shell.setHeld(true)
  host.tick(32)
  shell.setHeld(false)
  paused = false
  host.tick(48)
  assert.deepEqual(seen, ['bg', 'bg', 'bg', 'update', 'render'])
})

// --- Equivalence with the former per-mode loops ------------------------------

test('Krasj/Hytta: the stride option reproduces the variable pace() threshold tick for tick', async () => {
  const HZ = 120
  const frames = intervals(2000)
  // Pace drops to slow motion during a "crash" window, by tick.
  const pace = (tick) => (tick > 300 && tick < 700 ? 0.25 : tick > 1200 && tick < 1300 ? 0.5 : 1)
  // The old krasj loop: elapsed += dt * HZ; while (elapsed >= 1 / pace()) { elapsed -= 1 / pace(); step }
  const old = []
  {
    let elapsed = 0,
      tick = 0,
      now = 0,
      last = 0
    for (const f of frames) {
      now += f
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000))
      last = now
      elapsed += dt * HZ
      while (elapsed >= 1 / pace(tick)) {
        elapsed -= 1 / pace(tick)
        tick++
      }
      old.push(tick, elapsed)
    }
  }
  const neu = []
  let tick = 0
  const { host, shell } = await booted(
    {
      name: 'krasj',
      simulating: () => true,
      stride: () => 1 / pace(tick),
      step: () => void tick++,
      render: () => neu.push(tick, shell.clock.acc),
    },
    { units: HZ, maxDelta: 0.1 },
  )
  let now = 0
  host.time = 0
  shell.retime(0)
  for (const f of frames) host.tick((now += f))
  assert.equal(neu.length, old.length)
  for (let i = 0; i < old.length; i += 2) assert.equal(neu[i], old[i], 'tick at frame ' + i / 2)
  for (let i = 1; i < old.length; i += 2) assert.ok(Math.abs(neu[i] - old[i]) < 1e-9)
})

test('main game: units and slow-motion rate reproduce (dt * rate) / SECOND stepping', async () => {
  const DT = 1 / 120,
    SECOND = 0.5 // simulation seconds per real second at rate 1 (physics.js SECOND scale)
  const frames = intervals(1500, 3)
  const rate = (tick) => (tick > 200 && tick < 500 ? 0.125 : 0.5)
  const old = []
  {
    let acc = 0,
      tick = 0,
      now = 0,
      last = 0
    for (const f of frames) {
      now += f
      const dt = Math.min(0.12, Math.max(0, (now - last) / 1000))
      last = now
      acc += (dt * rate(tick)) / SECOND
      while (acc >= DT) {
        acc -= DT
        tick++
      }
      old.push(tick)
    }
  }
  const neu = []
  let tick = 0
  const { host, shell } = await booted(
    {
      name: 'main',
      simulating: () => true,
      rate: () => rate(tick),
      step: () => void tick++,
      render: () => neu.push(tick),
    },
    { dt: DT, units: 1 / SECOND, maxDelta: 0.12 },
  )
  let now = 0
  shell.retime(0)
  for (const f of frames) host.tick((now += f))
  // Float order differs ((dt * rate) / SECOND vs dt * (1 / SECOND) * rate); a
  // step may land one frame apart at an exact boundary, never drift.
  let differing = 0
  for (let i = 0; i < old.length; i++) {
    assert.ok(Math.abs(neu[i] - old[i]) <= 1, 'frame ' + i)
    if (neu[i] !== old[i]) differing++
  }
  assert.ok(differing <= 2, String(differing))
  assert.equal(neu.at(-1), old.at(-1))
})

test('a full GPU queue delays the next frame without losing elapsed time or restarting a stopped loop', async () => {
  const { frameQueue } = await import('../src/gpu/frame-queue.js')
  const fences = []
  const queue = {
    onSubmittedWorkDone() {
      const fence = Promise.withResolvers()
      fences.push(fence)
      return fence.promise
    },
  }
  const drawn = []
  const { host, shell } = await booted({
    name: 'test',
    render: (_, dt, now) => drawn.push([now, dt]),
    afterRender: frameQueue(queue, 2),
  })
  host.tick(10)
  host.tick(20)
  host.tick(30)
  assert.equal(drawn.length, 2)
  fences[0].resolve()
  await new Promise(setImmediate)
  host.tick(40)
  assert.deepEqual(drawn[2], [40, 0.02])
  shell.stop()
  shell.start()
  fences[1].reject(new Error('lost device'))
  await new Promise(setImmediate)
  host.tick(50)
  assert.equal(drawn.length, 4)
  fences[2].reject(new Error('lost device'))
  await new Promise(setImmediate)
  host.tick(60)
  assert.equal(drawn.length, 5)
})
