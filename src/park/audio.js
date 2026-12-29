import { menuSounds } from '../menu-sound.js'
import { touchdown } from '../foley.js'
import { createSkiMix, filter } from '../ski-sound.js'
import { parkMusic } from './music.js'
import { intensity, makeApplause, stands } from './crowd.js'
import { lips, popWindow, slope } from './physics.js'
import { assets } from '../core/assets.js'

const { abs, floor, hypot, min, max, random, sign, sin } = Math
const clamp = (x) => min(1, max(0, x))

export function makeAudio() {
  let ctx, master, bus, ski, rush, bell, applause, soundtrack
  let muted = false,
    musicOn = true,
    run,
    phase = 'ready',
    camera,
    pitch = 1,
    airborne,
    grabbed,
    aligned,
    inWindow,
    landed,
    lastFlip,
    lastSpin,
    lastPass,
    lastCut = -1,
    approach,
    impact
  const voices = new Set()

  function perspective() {
    // Pull back from the skis on the wide shot. The music stays up front.
    const distance = camera === 'drone' ? 0.54 : camera === 'action' ? 1.17 : 1
    bus.gain.setTargetAtTime(distance, ctx.currentTime, 0.048)
  }

  function unlock() {
    if (muted || document.hidden || !window.AudioContext) return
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
      // Keep peaks under control when the landing, crowd and drums coincide.
      const ceiling = ctx.createWaveShaper()
      ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
        const x = (i - 1024) / 1024
        return abs(x) < 0.64 ? x : sign(x) * (0.64 + 0.3 * Math.tanh((abs(x) - 0.64) / 0.3))
      })
      bus
        .connect(filter(ctx, 'highpass', 45, -0.5))
        .connect(comp)
        .connect(master)
        .connect(ceiling)
        .connect(ctx.destination)
      soundtrack = parkMusic(ctx, master)
      applause = makeApplause(ctx)
      ski = createSkiMix(ctx, bus, comp)
      menuSounds(ctx, bus, ski, () => muted || phase === 'pause')
      rush = ski.bed(ski.air, 1.4)
      // Use the same on-snow recording as Frikjøring. The granular bed
      // remains available while loading and when the recording is offline.
      assets
        .audio('/voss.mp3', ctx, { priority: 'low' })
        .then((buf) => {
          if (buf) ski.attachRecording(buf)
        })
        .catch(() => {})
      bell = ski.chime
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    perspective()
    soundtrack(musicOn, phase)
    return ctx
  }

  function hush() {
    for (const bed of ski.beds) bed(0)
    for (const voice of voices) voice.stop(ctx.currentTime + 0.012)
    voices.clear()
  }

  function music(value) {
    musicOn = value
    soundtrack?.(musicOn && !muted && !document.hidden, phase)
  }

  function mute(value) {
    muted = value
    if (!ctx) return
    const silent = muted || document.hidden
    master.gain.setTargetAtTime(silent ? 0 : 0.84, ctx.currentTime, 0.004)
    if (silent) {
      hush()
      soundtrack(false)
    } else unlock()
  }

  document.addEventListener('visibilitychange', () => mute(muted))

  function strike(buffer, level, rate = 1, delay = 0, pan = 0, sweep) {
    const t = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = rate * pitch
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
    const whistle = pitch * (spin ? 1.23 : 1) * (0.87 + force * 0.15 + random() * 0.08)
    // Low pressure pulse, narrow steel edge whistle, then the turbulent wake.
    strike(ski.air, 0.82 * force, 1, 0, pan, [634 * whistle, 129, 0.36, 0.085, 0.74, -pan])
    strike(ski.air, 0.19 * force, 1, 0.018, pan, [2160 * whistle, 620, 0.27, 0.061, 3.8, -pan])
    strike(ski.air, 0.29 * force, 1, 0.054, pan * 0.4, [1590 * whistle, 320, 0.32, 0.058, 0.82, -pan])
  }

  function land(r, replay) {
    const result = r.results.at(-1)
    impact = ctx.currentTime
    const rough = result.quality === 'Ustø'
    const closing = r.landings?.at(-1)?.impact ?? approach
    const force = clamp((result.crash ? 0.69 : rough ? 0.38 : 0.17) + closing / 17)
    touchdown(ski, (b, g, rate, pan, t) => strike(b, g, rate, t, pan), {
      force,
      speed: hypot(r.v, r.vy),
      load: 1 + force * 4,
      hard: 0.18,
      lean: sin(r.yaw),
    })
    if (result.crash) {
      strike(ski.air, 0.8, 1, 0.01, 0.25, [2310, 190, 0.74])
      strike(ski.metal, 0.3, 1.12, 0.057, -0.33)
      strike(ski.wood, 0.4, 0.87, 0.21, 0.34)
      strike(ski.rubber, 0.38, 1.12, 0.39, -0.12)
      return
    }
    if (rough) strike(ski.latch, 0.26, 0.88, 0.088, 0.24)
    if (!result.points) return
    const { quality, multiplier } = result
    const notes = quality === 'Perfekt' ? [523, 659, 784] : quality === 'Stødig' ? [523, 784] : [523]
    if (multiplier >= 1.5) notes.push(1047)
    if (multiplier >= 2) notes.push(1319)
    if (!replay) chime(notes, 0.14, 0.095)
    const level = intensity(result)
    strike(applause(level, r.s - stands[r.results.length - 1], r.v), 0.34 + 0.27 * level)
  }

  function motion(r, flying, cut) {
    const lip = lips[r.results.length]
    const time = lip == null ? Infinity : (lip - r.s) / r.v
    const ramp = flying ? 0 : clamp(1 - time) ** 2
    const load = flying ? 0 : r.crash ? 0.25 : 0.88 + ramp * 0.4
    ski.motion(
      impact,
      hypot(r.v, r.vy),
      load,
      r.crash ? 0.5 : 0,
      0,
      0,
      pitch,
      r.s,
      flying,
      0,
      camera === 'action' ? 1 : camera === 'drone' ? 0 : 0.5,
    )
    if (flying) {
      approach = max(0, slope(r.s) * r.v - r.vy)
      const dive = clamp(approach / 14)
      const spin = abs(r.spinRate) > abs(r.flipRate)
      // Whichever axis is moving faster leads the mix on a combined trick.
      if (!cut) {
        if (spin) pass(lastSpin, r.spins, r.spinRate, true)
        else pass(lastFlip, r.flips, r.flipRate, false)
      }
      rush(0.069 + dive * 0.21, (289 + dive * 910) * pitch, pitch, -sin(r.yaw) * 0.35, 0.038)
    } else {
      rush(r.crash ? 0.4 : 0.25 * ramp, (480 + 1850 * ramp) * pitch, pitch, 0)
    }
    return !flying && time <= popWindow
  }

  function update(r, next, shot) {
    const replay = next === 'replay'
    const cut = replay && (shot?.cut || run !== r)
    const changedCamera = camera !== shot?.camera
    camera = shot?.camera
    pitch = replay ? Math.sqrt(shot?.speed ?? 1) : 1
    if (ctx && (run !== r || cut || (next !== phase && next !== 'run'))) hush()
    if (run !== r || cut) {
      run = r
      airborne = r.air > 0
      grabbed = !!r.grabbed
      aligned = !!r.ready
      inWindow = false
      landed = r.results.length
      lastFlip = r.flips
      lastSpin = r.spins
      approach = 0
      lastPass = -1
      impact = -1
    }
    const play = ctx && !muted && !document.hidden
    if (ctx && next !== phase) soundtrack(play && musicOn, next)
    if (next === 'run' || replay) {
      const flying = r.air > 0
      if (play) {
        if (changedCamera || next !== phase) perspective()
        // Scrubbing can deliver dozens of cuts in one second.
        if (replay && (changedCamera || cut) && ctx.currentTime - lastCut > 0.38) {
          lastCut = ctx.currentTime
          const side = camera === 'action' ? 0.72 : -0.72
          strike(ski.air, 0.56, 1, 0, side, [1470, 270, 0.31, 0.055, 0.84, -side])
          if (cut) strike(ski.rubber, 0.58, 0.82, 0.06)
        }
        if (!replay && phase === 'ready') {
          strike(ski.latch, 0.28)
          chime([392, 784], 0.17, 0.025)
        }
        if (r.results.length > landed) land(r, replay)
        const cue = motion(r, flying, cut)
        if (!replay && cue && !inWindow) strike(ski.latch, 0.35, 1.25)
        inWindow = cue
        if (flying && r.grabbed && !grabbed) {
          strike(ski.air, 0.35, 1, 0, -0.28, [1640, 510, 0.15])
          strike(ski.contacts.flex, 0.24, 1.35, 0.014, -0.18)
        }
        if (flying && r.ready && !aligned && !replay) strike(bell, 0.09, 1.5, 0.024)
        if (flying && !airborne) {
          const power = r.pop ? 1 : 0.64
          strike(ski.latch, 0.4 * power, 0.91, 0, -0.16)
          strike(ski.metal, 0.34 * power, 0.85 + random() * 0.1, 0.016, 0.12)
          strike(ski.contacts.release, 0.84 * power, 1.08, 0, -0.12)
          strike(ski.air, 0.68 * power, 1, 0.005, -0.26, [1230, 215, 0.48, 0.052, 0.74, 0.16])
        }
      }
      lastFlip = r.flips
      lastSpin = r.spins
      // Alignment can flicker with steering. Announce it once per flight.
      aligned = flying && (aligned || r.ready)
      grabbed = flying && r.grabbed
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

  return { unlock, mute, music, update }
}
