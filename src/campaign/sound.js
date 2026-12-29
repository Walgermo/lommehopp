import { foley, oneShots } from '../foley.js'
import { bubbles, waterContacts } from '../water-sound.js'

const { abs, min, hypot } = Math

// Paper slides, the spring in the postmark and a small brass counter bell.
// Bake short attacks and tapered tails once per document, outside the game loop.
function contacts(ctx) {
  const { start, noise, tone, finish } = foley(ctx)
  start('paper', 0.34)
  noise(0, 0.65, 0.052, 0.31, 0.018, 1050)
  noise(0.045, 0.94, 0.069, 0.13, 0.023, 290)
  noise(0.103, 0.31, 0.024, 0.52, 0.003, 980)
  tone(0.104, 280, 0.14, 0.022, -2)
  start('stamp', 0.32)
  noise(0, 0.94, 0.034, 0.17, 0.002)
  tone(0, 168, 0.78, 0.052, -4.2)
  tone(0.003, 331, 0.37, 0.026, -2)
  tone(0.012, 754, 0.19, 0.022)
  noise(0.082, 0.34, 0.021, 0.44)
  tone(0.085, 482, 0.23, 0.018, 2)
  start('bell', 0.76)
  noise(0, 0.24, 0.008, 0.48)
  tone(0, 831, 0.51, 0.14)
  tone(0.002, 839, 0.17, 0.116)
  tone(0, 1968, 0.15, 0.069)
  tone(0, 3153, 0.08, 0.026)
  start('knock', 0.24)
  noise(0, 0.69, 0.027, 0.17)
  tone(0, 215, 0.57, 0.036, -3.4)
  tone(0.003, 514, 0.28, 0.021, -1.6)
  return finish()
}

// Vary the timbre with speed relative to the air/current, not screen motion.
function movement(ctx, id) {
  const water = id === 'channel'
  const texture = ctx.createBuffer(2, 72000, 24000)
  for (let c = 0; c < 2; c++) {
    const data = texture.getChannelData(c)
    let grain = 0
    for (let i = 0; i < data.length; i++) {
      if (id === 'rounds' && Math.random() < 0.014) grain = Math.random()
      data[i] = (2 * Math.random() - 1) * (id === 'rounds' ? 0.17 + grain : 1)
      grain *= 0.965
    }
  }
  function bed(buffer) {
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      side = ctx.createStereoPanner(),
      gain = ctx.createGain()
    src.buffer = buffer
    src.loop = true
    filter.type = 'bandpass'
    gain.gain.value = 0
    src.connect(filter).connect(side).connect(gain).connect(ctx.destination)
    src.start()
    return (level, hz, rate, pan) => {
      const t = ctx.currentTime
      gain.gain.setTargetAtTime(level, t, level ? 0.058 : 0.009)
      if (!level) return
      filter.frequency.setTargetAtTime(hz, t, 0.068)
      src.playbackRate.setTargetAtTime(rate, t, 0.09)
      side.pan.setTargetAtTime(pan, t, 0.06)
    }
  }
  const rush = bed(texture),
    wake = water && bed(bubbles(ctx))
  return (r, bridge) => {
    if (!r) {
      rush(0)
      if (water) wake(0)
    } else if (id === 'rounds') {
      const speed = r.v / 6.7
      const hz = bridge ? 365 : r.section === 2 ? 2450 : 1040
      rush(0.24 * speed, hz * (0.51 + 0.49 * speed), 0.5 + 0.62 * speed, 0)
    } else {
      const slip = r.vx - r.drift
      const speed = hypot(r.v, slip, r.vy) / (water ? 5 : 8)
      const hz = (water ? 690 : 308) * speed + 390 * r.lift + 40 * abs(slip)
      rush(0.096 * speed, hz, 0.87 * speed, -0.25 * r.bank)
      if (water) wake(0.34 * speed, 1320 * speed, 0.9 * speed, 0.28 * r.bank)
    }
  }
}

// Each stop has its own document. Alpine, village and fjord lend their
// existing context. The map, sled, kite and skiff need a listener of their own.
export function campaignSound(id) {
  let ctx,
    bank,
    move,
    on,
    lastTap = -1
  const shots = oneShots()
  function start(shared) {
    if (document.hidden || !globalThis.AudioContext) return
    if (!ctx) {
      ctx = shared ?? new AudioContext()
      bank = contacts(ctx)
      if (['rounds', 'kite', 'channel'].includes(id)) move = movement(ctx, id)
      if (id === 'channel') bank.spray = waterContacts(ctx).skim
      // Campaign pages reload even on back/forward restore. Release the
      // listener and its looping sources when leaving this document.
      if (ctx.close) addEventListener('pagehide', () => ctx.close().catch(() => {}), { once: true })
    }
    if (!shared && ctx.state !== 'running') ctx.resume().catch(() => {})
    on = true
  }
  function stop() {
    on = false
    shots.clear()
    move?.()
    lastTap = -1
  }
  function play(key, level, pitch = 1, delay = 0, pan = 0) {
    if (!on || document.hidden) return
    const source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      side = ctx.createStereoPanner()
    source.buffer = bank[key]
    source.playbackRate.value = pitch
    gain.gain.value = level
    side.pan.value = pan
    source.connect(gain).connect(side).connect(ctx.destination)
    shots.track(source, gain)
    source.start(ctx.currentTime + delay)
  }
  return {
    start,
    stop,
    move(r, bridge) {
      if (on) move(r, bridge)
    },
    paper(flip) {
      if (!on || ctx.currentTime - lastTap < 0.085) return
      lastTap = ctx.currentTime
      play('paper', flip ? 0.24 : 0.14, flip ? 0.88 : 1.43)
    },
    gate(hit, count, goal, mail, pan) {
      if (!hit) return play('knock', 0.15, 0.86, 0, pan)
      if (mail) play('paper', 0.19, 1.17, 0, pan)
      const met = count === goal
      play('bell', met ? 0.16 : 0.102, met ? 1.32 : 0.87 + 0.024 * count, mail ? 0.05 : 0, pan)
    },
    impact(speed, side) {
      const force = min(1, speed / 5)
      play('knock', 0.25 * force, 0.75, 0, side)
      play('spray', 0.27 * force, 0.96, 0.018, side)
    },
    brake() {
      play('bell', 0.11, 0.68)
      play('bell', 0.081, 0.68, 0.14)
    },
    skid(speed, ice) {
      if (!on || speed < 1.6 || ctx.currentTime - lastTap < 0.29) return
      lastTap = ctx.currentTime
      play('paper', 0.22 * (speed / 6.7), ice ? 1.53 : 0.81)
    },
    deliver(collect) {
      play('paper', 0.21, collect ? 1.22 : 0.9)
      play('bell', 0.13, collect ? 1.16 : 0.98, 0.073)
    },
    finish(won, section) {
      if (!on) return
      shots.clear()
      move?.()
      if (!won) return play('knock', 0.18, 0.72)
      // The stamp hits the paper 60% into the 300 ms imprint animation.
      const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.18
      play('paper', 0.21, 0.94)
      play('stamp', section ? 0.21 : 0.33, section ? 1.17 : 1, delay)
      play('bell', section ? 0.113 : 0.155, section ? 1.08 : 1.21, delay + 0.105)
      if (id === 'fjord') play('bell', 0.15, 0.56, delay + 0.82, 0.34)
    },
  }
}
