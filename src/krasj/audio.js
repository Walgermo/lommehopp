import { scoreSound } from './score-sound.js'
import { storage } from '../storage.js'
import { createSkiMix, filter } from '../ski-sound.js'
import { parkMusic } from '../park/music.js'
import { HOUSES } from './layout.js'
import * as legacy from './legacy/layout.js'
import { creek } from './terrain.js'
import { HZ } from './physics.js'

const { abs, min, max, sin, tanh, hypot } = Math

// One voice per broken object, even when a table loses all its crockery.
// Mix the fracture, body and scattering pieces once at unlock. Reuse the
// ski mix's noise and material resonances across hits, runs and replays.
function breakSounds(ctx, ski) {
  const sounds = {}
  const rate = 24000
  const grit = ski.air.getChannelData(0)
  let samples
  function start(kind, duration) {
    const buffer = ctx.createBuffer(1, Math.ceil(duration * rate), rate)
    samples = buffer.getChannelData(0)
    sounds[kind] = buffer
  }
  function knock(at, source, level, pitch = 1) {
    const src = source.getChannelData(0)
    const step = (pitch * source.sampleRate) / rate
    for (let i = Math.round(at * rate), j = 0; i < samples.length && j < src.length; i++, j += step) {
      samples[i] += level * src[Math.floor(j)]
    }
  }
  function burst(at, level, decay, cutoff, attack = 0) {
    const offset = Math.round(at * rate)
    const fall = Math.exp(-1 / (decay * rate))
    let grain = 0
    for (let i = 0; i < samples.length - offset && level > 0.0001; i++) {
      grain += cutoff * (grit[i + offset] - grain)
      samples[i + offset] += level * grain * (attack ? min(1, i / (attack * rate)) : 1)
      level *= fall
    }
  }
  function ring(at, hz, level, decay, bend = 0) {
    const offset = Math.round(at * rate)
    const fall = Math.exp(-1 / (decay * rate))
    const angle = (Math.PI * 2 * hz) / rate
    for (let i = 0; i < samples.length - offset && level > 0.0001; i++) {
      samples[i + offset] += level * sin(i * angle * (1 + (i * bend) / rate))
      level *= fall
    }
  }
  function timber(pitch) {
    knock(0, ski.wood, 0.85, pitch)
    knock(0.008, ski.rubber, 0.55, pitch * 0.96)
    burst(0.004, 0.61, 0.044, 0.41)
    burst(0, 0.63, 0.012, 0.8)
    for (let i = 0; i < 7; i++) {
      const t = 0.006 + (0.004 + 0.0012 * sin(i * 7.9)) * i * i
      burst(t, 0.63 - i * 0.057, 0.004, 0.67)
      knock(t, ski.wood, 0.21, pitch * (1.39 + sin(i * 83) * 0.42))
    }
  }

  start('crate', 0.38)
  timber(1.12)
  start('chair', 0.48)
  timber(1.52)
  knock(0.19, ski.wood, 0.45, 0.83)
  start('sign', 0.5)
  timber(0.92)
  knock(0.07, ski.metal, 0.45, 0.85)
  start('tower', 0.89)
  timber(0.63)
  for (let i = 0; i < 10; i++) {
    const t = 0.04 + i * 0.044 + 0.015 * sin(i * 4)
    knock(t, i % 3 ? ski.wood : ski.metal, 0.48 - i * 0.03, 0.74 + 0.56 * abs(sin(i)))
    burst(t, 0.36 - i * 0.025, 0.025, 0.45)
  }

  // The pane bursts into tiny, increasingly spaced ticks. A plate breaks
  // lower and rings twice as its larger pieces bounce on the floor.
  for (const glass of [true, false]) {
    start(glass ? 'glass' : 'table', 0.86)
    if (!glass) timber(0.77)
    else knock(0, ski.rubber, 0.83)
    burst(0.002, 0.73, 0.047, 0.82)
    for (let i = 1; i <= (glass ? 55 : 14); i++) {
      const t = (glass ? 0.00018 * i * i : 0.027 + 0.002 * i * i) * (1 + 0.17 * sin(13 * i))
      const hz = (glass ? 1700 : 750) * (1.52 + 0.55 * sin(73 * i) + 0.29 * sin(55 * i))
      const gain = (glass ? 0.098 : 0.16) * (1 - t)
      ring(t, hz, gain, 0.034)
      ring(t, hz * 1.55, gain * 0.66, 0.017)
      burst(t, gain * 1.6, 0.006, 1)
      if (!glass) ring(t + 0.09, hz, 0.46 * gain, 0.027)
    }
  }

  start('barrel', 0.58)
  knock(0, ski.wood, 0.86, 0.73)
  for (const t of [0, 0.14, 0.25, 0.336, 0.391]) {
    ring(t, 113, 0.49 - t, 0.064, -0.45)
    knock(t, ski.metal, 0.51 - t, 0.68)
    burst(t, 0.53 - t, 0.021, 0.44)
  }
  start('rack', 0.69)
  timber(0.9)
  for (let i = 0; i < 6; i++) knock(0.01 * i * i, ski.metal, 0.52 - 0.055 * i, 1.8 - 0.22 * i)
  start('sled', 0.47)
  knock(0, ski.metal, 1)
  burst(0, 0.46, 0.055, 0.47)
  ring(0, 930, 0.18, 0.05, -1.6)

  // Heavy logs knock against one another, then roll away with a decaying rumble.
  start('log', 0.86)
  knock(0, ski.rubber, 1.05, 0.88)
  burst(0, 0.67, 0.026, 0.52)
  for (const t of [0, 0.051, 0.143, 0.26, 0.406, 0.6]) {
    knock(t, ski.wood, 0.92 - t, 0.64 + 0.08 * sin(t * 42))
    ring(t, 92, 0.39 - t * 0.5, 0.056, -0.35)
    burst(t, 0.42 - t * 0.5, 0.036, 0.13)
  }
  start('support', 0.58)
  timber(0.84)
  ring(0, 455, 0.27, 0.042, -3.1)
  burst(0.09, 0.76, 0.082, 0.32, 0.041)
  knock(0.22, ski.wood, 0.68, 0.73)
  // The luggage cart rings like a brass rail above a chattering caster.
  start('cart', 0.75)
  knock(0, ski.metal, 0.91)
  knock(0.032, ski.rubber, 0.76, 1.18)
  ring(0, 645, 0.26, 0.12)
  ring(0, 1543, 0.16, 0.078)
  for (let i = 1; i <= 9; i++)
    knock(i * (0.018 + 0.003 * i), ski.latch, 0.42 - i * 0.032, 0.65 + 0.19 * sin(i * 7))
  // A thin crate, scattering ice and a wet slap on the dock.
  start('fish', 0.7)
  knock(0, ski.wood, 0.8, 1.42)
  burst(0, 0.82, 0.05, 0.84)
  for (let i = 1; i <= 16; i++) {
    const t = 0.0015 * i * i
    burst(t, 0.42 - t * 0.72, 0.013, 0.54)
    ring(t, 360 + 210 * sin(i * 37), 0.21 - t * 0.41, 0.014, 14)
  }
  knock(0.24, ski.rubber, 0.72, 0.91)
  burst(0.24, 0.74, 0.041, 0.38)

  start('graze', 0.18)
  burst(0, 0.69, 0.029, 0.9)
  ring(0, 1475, 0.21, 0.027, -2.65)
  start('snag', 0.29)
  knock(0, ski.latch, 1.1, 1.18)
  knock(0.037, ski.metal, 0.64, 0.58)
  knock(0.054, ski.rubber, 0.74)
  start('slide', 0.43)
  knock(0, ski.rubber, 0.93, 0.72)
  burst(0.02, 1.6, 0.091, 0.25, 0.035)
  start('ice', 0.4)
  burst(0, 0.71, 0.019, 0.85)
  ring(0, 691, 0.22, 0.052, -1.8)
  ring(0, 1280, 0.18, 0.043, -1.95)

  start('snowman', 0.57)
  knock(0, ski.rubber, 0.88, 0.84)
  burst(0, 1.1, 0.074, 0.25)
  for (let i = 1; i < 17; i++) burst(0.0013 * i * i, 0.19 - 0.009 * i, 0.013, 0.61)
  start('cake', 0.46)
  knock(0, ski.rubber, 0.74)
  burst(0, 0.83, 0.053, 0.54)
  for (let i = 1; i < 10; i++) ring(i * i * 0.003, 155 + 43 * i, 0.33 - 0.026 * i, 0.015, 12)
  start('bell', 2.45)
  knock(0, ski.metal, 0.68)
  burst(0, 0.44, 0.026, 0.41)
  ring(0, 196, 0.34, 0.43)
  ring(0, 392, 0.32, 0.52)
  ring(0, 396, 0.12, 0.44)
  ring(0, 941, 0.14, 0.28)
  ring(0, 1174, 0.21, 0.23)
  ring(0, 1765, 0.13, 0.23)
  ring(0, 2477, 0.065, 0.17)
  ring(0, 3373, 0.07, 0.11)
  start('jump', 0.33)
  knock(0, ski.latch, 0.76, 1.24)
  burst(0, 0.93, 0.057, 0.26, 0.016)
  start('kick', 0.46)
  burst(0, 0.91, 0.085, 0.38, 0.045)
  ring(0, 176, 0.34, 0.05, 5)
  knock(0.046, ski.rubber, 1, 1.12)
  return sounds
}

export function createAudio() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let ctx, master, bus, ski, sounds, music, chime, place, counter
  let muted = storage.getItem('sound') === 'off'
  let musicOn = storage.getItem('music') !== 'off'
  let disposed = false,
    phase = 'ready',
    tick = -1,
    airborne = false,
    lastLanding = -1,
    lastAward = -HZ
  const voices = new Set()
  const loading = new AbortController()

  function init() {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0
    bus = ctx.createGain()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.knee.value = 10
    comp.ratio.value = 5
    comp.release.value = 0.14
    bus
      .connect(filter(ctx, 'highpass', 43, -0.5))
      .connect(comp)
      .connect(master)
    const ceiling = ctx.createWaveShaper()
    ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = (i - 1024) / 1024
      return abs(x) < 0.64 ? x : Math.sign(x) * (0.64 + 0.3 * tanh((abs(x) - 0.64) / 0.3))
    })
    master.connect(ceiling).connect(ctx.destination)
    music = parkMusic(ctx, master)
    ski = createSkiMix(ctx, bus, comp)
    counter = scoreSound(ski, (buffer, gain, note, delay) => strike(buffer, gain, note, 0, delay))
    place = ski.bed(ski.air, 3.4)
    sounds = breakSounds(ctx, ski)
    chime = ski.modes(0.67, [
      [523, 0.73, 0.092],
      [1045, 0.34, 0.083],
      [2211, 0.22, 0.032],
    ])
    fetch('/voss.mp3', { signal: loading.signal })
      .then((res) => res.ok && res.arrayBuffer())
      .then((data) => data && ctx.decodeAudioData(data))
      .then((buf) => {
        if (buf && !disposed) ski.attachRecording(buf)
      })
      .catch(() => {}) // The synthesized snow bed stays active offline.
  }

  function strike(buffer, level, pitch = 1, pan = 0, delay = 0) {
    if (voices.size >= 24) return
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    const side = ctx.createStereoPanner()
    src.buffer = buffer
    src.playbackRate.value = pitch
    gain.gain.value = level
    side.pan.value = pan
    src.connect(gain).connect(side).connect(bus)
    src.start(ctx.currentTime + delay)
    voices.add(src)
    src.onended = () => voices.delete(src)
  }

  function hush() {
    counter?.reset()
    lastAward = -HZ
    lastLanding = -1
    if (!ctx) return
    for (const bed of ski.beds) bed(0)
    for (const voice of voices) voice.stop()
    voices.clear()
  }

  function silent() {
    return disposed || muted || document.hidden || phase === 'paused'
  }

  function sync() {
    if (!ctx || disposed) return
    const off = silent()
    master.gain.setTargetAtTime(off ? 0 : 0.8, ctx.currentTime, 0.004)
    if (off) hush()
    else if (ctx.state !== 'running') ctx.resume().catch(() => {})
    music(musicOn && !off, phase)
  }
  document.addEventListener('visibilitychange', sync)

  function unlock() {
    if (disposed || muted || document.hidden || !window.AudioContext) return
    if (!ctx) init()
    sync()
  }

  function mute(value) {
    muted = value
    if (muted) sync()
    else unlock()
  }

  function setMusic(value) {
    musicOn = value
    sync()
  }

  // The cable station and shoreline never overlap. Reuse a single
  // filtered channel and drive the sheaves and surf from simulation time.
  function surroundings(r, pitch) {
    if (!r.legacy && r.s > 310) {
      const swell = 0.72 + 0.28 * sin((r.tick * 3.5) / HZ)
      const surf = min(1, (r.s - 310) / 32) * (0.55 + 0.45 * tanh(r.x / 9))
      place(0.24 * surf * swell, (240 + 145 * swell) * pitch, pitch, 0.61 - surf * 0.43)
    } else if (!r.legacy && abs(r.s - 220) < 25) {
      const dx = 2 + (reduced.matches ? 0 : 6 * sin((0.63 * r.tick) / HZ)) - r.x
      const proximity = max(0, 1 - hypot(dx, r.s - 220) / 25)
      const rollers = (0.5 + 0.5 * sin((r.tick * 44) / HZ)) ** 4
      place(proximity ** 2 * (0.24 + 0.61 * rollers), (380 + rollers * 92) * pitch, pitch, dx / 12)
    } else place(0)
  }

  function update(r, next, speed = 1) {
    if (disposed) return
    const replay = next === 'replay'
    const ending = next === 'result' && phase === 'run'
    const moving = next === 'run' || replay
    const changed = next !== phase
    if (changed) {
      if (!ending) hush()
      phase = next
      sync()
    }
    const cut = tick > r.tick || r.tick - tick > HZ / 4
    if (cut) hush()
    if (ctx && !silent() && (moving || ending)) {
      const pitch = Math.min(replay ? 0.81 : 1, Math.sqrt(max(0.36, speed)))
      const ice = r.legacy ? 0 : creek(r.s, r.x)
      if (!cut && tick < r.tick) {
        if (r.jumpAt > tick && r.jumpAt <= r.tick)
          strike(sounds.jump, 0.58, pitch * (1 + 0.09 * sin(r.jumpAt)))
        if (r.kickAt > tick && r.kickAt <= r.tick) strike(sounds.kick, 0.91, pitch)
        if (airborne && !r.air) {
          strike(ice > 0.5 ? sounds.ice : ski.rubber, 0.54, pitch)
          lastLanding = ctx.currentTime
        }
        // Events accumulate in tick order. Seek only within this draw's window.
        let award, scored = false, chain = false
        for (let i = r.events.length - 1; i >= 0; i--) {
          const event = r.events[i]
          if (event.tick <= tick) break
          if (event.tick > r.tick) continue
          scored = true
          if (event.secondary) chain = true
          const kind = r.legacy ? legacy.OBJECTS[event.id].kind : event.kind
          if (event.secondary && voices.size >= 12 && kind !== 'bell') continue
          const pan = tanh((event.x - r.x) / 4 + event.vx * 0.021) * 0.77
          const level = min(1, 0.54 + abs(event.v) * 0.018) * (event.secondary ? 0.48 : 0.92)
          const rate = kind === 'bell' ? 1 : 1 + sin(73 * event.id) * 0.13
          const graze = event.reaction === 'graze'
          strike(sounds[kind], level * (graze ? 0.62 : 1), rate * pitch, pan)
          if (!event.secondary && (graze || event.reaction === 'snag' || event.reaction === 'slide')) {
            strike(sounds[event.reaction], 0.67, pitch, event.side * 0.41, 0.024)
          }
          if (event.charged) strike(ski.rubber, 0.82, pitch * 0.75, pan)
          if (event.bonus) award = event
        }
        if (scored) counter.hit(ctx.currentTime, r.combo, chain)
        if (!replay && award && award.tick - lastAward > HZ * 0.24 && voices.size < 16) {
          const note = award.bonus === 'brake' ? 1 : award.bonus === 'route' ? 1.25 : 1.5
          strike(chime, 0.26, note, 0, 0.07)
          strike(chime, 0.24, note * 1.5, 0, 0.159)
          lastAward = award.tick
        }
      }
      if (moving && !r.done) {
        const houses = r.legacy ? legacy.HOUSES : HOUSES
        const inside = houses.some((h) => r.s >= h.s && r.s < h.s + h.d && abs(r.x - h.x) < h.w / 2)
        const bridge = !r.legacy && abs(r.x + 17) < 7 ? max(0, 1 - abs(r.s - 116) / 8) : 0
        surroundings(r, pitch)
        ski.motion(
          lastLanding,
          hypot(r.v, r.vx, r.vy),
          inside ? 0.58 : 1,
          0,
          inside ? 0.55 : ice,
          r.lean,
          pitch,
          r.s,
          !!r.air,
          r.lean * 0.55,
          0.5,
          inside ? 1 : 0.9 * bridge,
        )
      } else {
        for (const bed of ski.beds) bed(0)
        if (ending) [392, 523, 659, 784, 1046].forEach((hz, i) => strike(chime, 0.29, hz / 523, 0, 0.084 * i))
      }
    }
    tick = r.tick
    airborne = !!r.air
  }

  function dispose() {
    disposed = true
    loading.abort()
    document.removeEventListener('visibilitychange', sync)
    hush()
    music?.(false)
    ctx?.close().catch(() => {})
  }
  return { update, unlock, mute, setMusic, dispose }
}
