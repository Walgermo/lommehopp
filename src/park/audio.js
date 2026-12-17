import { createSkiMix, filter } from '../ski-sound.js'
import { intensity, makeApplause, stands } from './crowd.js'
import { lips, popWindow, slope } from './physics.js'

const { abs, floor, hypot, min, max, random, sign, sin } = Math
const clamp = (x) => min(1, max(0, x))

export function makeAudio() {
  let ctx, master, bus, ski, rush, bell, applause
  let muted = false,
    run,
    phase,
    airborne,
    inWindow,
    landed,
    lastFlip,
    lastSpin,
    lastPass,
    approach,
    impact
  const voices = new Set()

  function unlock() {
    if (muted || !window.AudioContext) return
    if (!ctx) {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0.84
      bus = ctx.createGain()
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -14
      comp.knee.value = 10
      comp.ratio.value = 5
      comp.release.value = 0.14
      bus
        .connect(filter(ctx, 'highpass', 45, -0.5))
        .connect(comp)
        .connect(master)
        .connect(ctx.destination)
      applause = makeApplause(ctx)
      ski = createSkiMix(ctx, bus, comp)
      rush = ski.bed(ski.air, 1.4)
      // Use the same on-snow recording as Frikjøring. The granular bed
      // remains available while loading and when the recording is offline.
      fetch('/voss.mp3')
        .then((res) => res.ok && res.arrayBuffer())
        .then((data) => data && ctx.decodeAudioData(data))
        .then((buf) => {
          if (buf) ski.attachRecording(buf)
        })
        .catch(() => {})
      // Damp the upper partials first, leaving a small glassy ring.
      bell = ski.modes(0.94, [
        [523, 0.72, 0.13],
        [1051, 0.22, 0.056],
        [1557, 0.1, 0.045],
        [2790, 0.13, 0.017],
      ])
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
  }

  function hush() {
    for (const bed of ski.beds) bed(0)
    for (const voice of voices) voice.stop(ctx.currentTime + 0.012)
    voices.clear()
  }

  function mute(value) {
    muted = value
    if (!muted) unlock()
    if (!ctx) return
    master.gain.setTargetAtTime(muted ? 0 : 0.84, ctx.currentTime, 0.004)
    if (muted) hush()
  }

  function strike(buffer, level, rate = 1, delay = 0, pan = 0, sweep) {
    const t = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = rate
    const gain = ctx.createGain(),
      side = ctx.createStereoPanner()
    side.pan.value = pan
    gain.connect(side).connect(bus)
    if (sweep) {
      const [start, end, duration, attack = 0.012, q = 0.86, across = pan] = sweep
      const peak = t + attack
      const eq = filter(ctx, 'bandpass', start, q)
      eq.frequency.setValueAtTime(start, t)
      eq.frequency.exponentialRampToValueAtTime(start * 1.15, peak)
      eq.frequency.exponentialRampToValueAtTime(end, peak + (duration - attack) * 0.6)
      side.pan.setValueAtTime(pan, t)
      side.pan.linearRampToValueAtTime(across, peak + 0.06)
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(level * 0.18, t + attack * 0.5)
      gain.gain.linearRampToValueAtTime(level, peak)
      gain.gain.exponentialRampToValueAtTime(level * 0.16, peak + (duration - attack) * 0.44)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
      src.connect(eq).connect(gain)
      src.start(t, Math.random() * 2)
      src.stop(t + duration)
    } else {
      gain.gain.value = level
      src.connect(gain)
      src.start(t)
    }
    voices.add(src)
    src.onended = () => voices.delete(src)
  }

  function chime(notes, level, delay, step = 0.068) {
    notes.forEach((hz, i) => strike(bell, level, hz / 523, delay + step * i, i % 2 ? 0.18 : -0.18))
  }

  // One pass per half turn. Start the rush just before the ski sweeps
  // broadside so the pressure peak lines up with the visible blade.
  function pass(previous, turns, rate, spin) {
    const speed = abs(rate)
    if (speed < 0.4 || ctx.currentTime - lastPass < 0.12) return
    const offset = sign(rate) * (0.25 - speed * 0.085)
    const half = floor((turns - offset) * 2)
    if (half === floor((previous - offset) * 2)) return
    lastPass = ctx.currentTime
    const pan = (half % 2 ? -1 : 1) * (spin ? 0.74 : 0.32)
    const force = clamp(speed / 1.15)
    const pitch = (spin ? 1.23 : 1) * (0.87 + force * 0.15 + random() * 0.08)
    // Low pressure pulse, narrow steel edge whistle, then the turbulent wake.
    strike(ski.air, 0.82 * force, 1, 0, pan, [525 * pitch, 110, 0.36, 0.085, 0.74, -pan])
    strike(ski.air, 0.24 * force, 1, 0.023, pan, [2420 * pitch, 810, 0.23, 0.055, 5.1, -pan])
    strike(ski.air, 0.29 * force, 1, 0.054, pan * 0.4, [1590 * pitch, 320, 0.32, 0.058, 0.82, -pan])
  }

  function land(r) {
    const result = r.results.at(-1)
    impact = ctx.currentTime
    if (result.crash) {
      strike(ski.rubber, 0.76, 0.87)
      strike(ski.air, 0.8, 1, 0.01, 0.25, [2310, 190, 0.74])
      strike(ski.metal, 0.3, 1.12, 0.057, -0.33)
      strike(ski.wood, 0.4, 0.87, 0.21, 0.34)
      strike(ski.rubber, 0.38, 1.12, 0.39, -0.12)
      return
    }
    const force = 0.6 + 0.6 * clamp(approach / 14)
    const rough = result.quality === 'Ustø'
    strike(ski.rubber, 0.55 * force, 1.32 - force * 0.22)
    strike(ski.metal, (rough ? 0.32 : 0.16) * force, 0.91 + random() * 0.12, 0.009)
    strike(ski.snow, 2.6 * force, 1.12, 0.015, 0, [3700, 750, 0.47])
    strike(ski.air, 0.35 * force, 1, 0.018, 0, [2280, 410, 0.42])
    if (rough) strike(ski.latch, 0.26, 0.88, 0.088, 0.24)
    if (!result.points) return
    const { quality, multiplier } = result
    const notes = quality === 'Perfekt' ? [523, 659, 784] : quality === 'Stødig' ? [523, 784] : [523]
    if (multiplier >= 1.5) notes.push(1047)
    if (multiplier >= 2) notes.push(1319)
    chime(notes, 0.14, 0.095)
    const level = intensity(result)
    strike(applause(level, r.s - stands[r.results.length - 1], r.v), 0.34 + 0.27 * level)
  }

  function motion(r, flying) {
    const lip = lips[r.results.length]
    const time = lip == null ? Infinity : (lip - r.s) / r.v
    const ramp = flying ? 0 : clamp(1 - time) ** 2
    const load = flying ? 0 : r.crash ? 0.25 : 0.88 + ramp * 0.4
    ski.motion(impact, hypot(r.v, r.vy), load, r.crash ? 0.5 : 0, 0, 0, 1, r.s, flying)
    if (flying) {
      approach = max(0, slope(r.s) * r.v - r.vy)
      const dive = clamp(approach / 14)
      const spin = abs(r.spinRate) > abs(r.flipRate)
      // Whichever axis is moving faster leads the mix on a combined trick.
      if (spin) pass(lastSpin, r.spins, r.spinRate, true)
      else pass(lastFlip, r.flips, r.flipRate, false)
      rush(0.085 + dive * 0.17, 350 + dive * 740, 1, -sin(r.yaw) * 0.35, 0.038)
    } else {
      rush(r.crash ? 0.4 : 0.25 * ramp, 480 + 1850 * ramp, 1, 0)
    }
    return !flying && time <= popWindow
  }

  function update(r, next) {
    if (run !== r) {
      if (ctx) hush()
      run = r
      phase = 'ready'
      airborne = inWindow = false
      landed = lastFlip = lastSpin = approach = 0
      lastPass = -1
      impact = -1
    }
    const play = ctx && !muted
    if (ctx && next !== phase && next !== 'run') hush()
    if (next === 'run') {
      const flying = r.air > 0
      if (play) {
        if (phase === 'ready') {
          strike(ski.latch, 0.28)
          chime([392, 784], 0.17, 0.025)
        }
        if (r.results.length > landed) land(r)
        const cue = motion(r, flying)
        if (cue && !inWindow) strike(ski.latch, 0.35, 1.25)
        inWindow = cue
        if (flying && !airborne) {
          const power = r.pop ? 1 : 0.64
          strike(ski.latch, 0.4 * power, 0.91, 0, -0.16)
          strike(ski.metal, 0.34 * power, 0.85 + random() * 0.1, 0.016, 0.12)
          strike(ski.snow, 2.2 * power, 1, 0, -0.12, [4100, 900, 0.3])
          strike(ski.air, 0.68 * power, 1, 0.005, -0.26, [1230, 215, 0.48, 0.052, 0.74, 0.16])
        }
      }
      lastFlip = r.flips
      lastSpin = r.spins
      airborne = flying
      landed = r.results.length
    }
    if (play && next === 'result' && phase === 'run') {
      const count = r.results.filter((result) => result.points).length
      const notes =
        count === lips.length ? [392, 523, 659, 784, 1047, 1568] : count ? [392, 523, 784] : [392, 262]
      chime(notes, 0.2, 0.12, 0.091)
    }
    phase = next
  }

  return { unlock, mute, update }
}
