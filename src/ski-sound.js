import { skiContacts } from './foley.js'
// Shared ski soundscape. All looping sources belong to a single listener,
// regardless of how many other riders are visible.
import { nearestCar } from './crossing.js'
const { abs, max, min, random, sin, sqrt } = Math
const clamp = (a, lo = 0, hi = 1) => min(hi, max(lo, a))

export function skiPressure(r) {
  return r.air > 0 ? 0 : min(1.26, sqrt(max(0, r.load ?? 1)) + (r.shock ?? 0) * 0.21)
}

export function filter(ctx, type, hz, q) {
  const eq = ctx.createBiquadFilter()
  eq.type = type
  eq.frequency.value = hz
  eq.Q.value = q
  return eq
}

export function createSkiMix(ctx, bus, comp) {
  const beds = []
  let ride, snowLoop
  // A continuous bed of crushed crystals. Rare large fractures decay over
  // several grains, each channel gets its own finer independent crackle.
  function texture(granular) {
    const b = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 3.7), ctx.sampleRate)
    const scale = 48000 / ctx.sampleRate
    const decay = Math.exp(-0.014 * scale)
    for (let c = 0; c < 2; c++) {
      const values = b.getChannelData(c)
      let grain = 0,
        pressure = 0
      for (let i = 0; i < values.length; i++) {
        if (granular) {
          if (random() < 0.00091 * scale) pressure = 0.25 + random() * 0.75
          if (random() < 0.012 * scale) grain = (0.15 + pressure) * random()
          pressure *= 1 - 0.0017 * scale
          grain *= decay
        }
        values[i] = (2 * random() - 1) * (granular ? 0.047 + grain * 0.87 : 1)
      }
    }
    return b
  }

  // Bake inharmonic modes once, then vary strike force, surface and playback
  // rate. Each partial loses energy independently, as on a flexing metal strip.
  function modes(duration, partials) {
    const b = ctx.createBuffer(1, Math.ceil(duration * ctx.sampleRate), ctx.sampleRate)
    const data = b.getChannelData(0)
    for (const [hz, level, tau] of partials) {
      const period = (2 * Math.PI * hz) / ctx.sampleRate
      const decay = Math.exp(-1 / (tau * ctx.sampleRate))
      let gain = level
      for (let i = 0; i < data.length && gain > 0.0001; i++) {
        data[i] += gain * sin(i * period) * min(1, i / (0.0016 * ctx.sampleRate), (data.length - 1 - i) / 160)
        gain *= decay
      }
    }
    return b
  }

  function bed(buf, q, type = 'bandpass') {
    const src = ctx.createBufferSource()
    const p = ctx.createStereoPanner(),
      gain = ctx.createGain(),
      eq = filter(ctx, type, 500, q)
    src.buffer = buf
    src.loop = true
    gain.gain.value = 0
    src.connect(eq).connect(p).connect(gain).connect(bus)
    src.start(0, random() * buf.duration)
    let silent = true
    beds.push((volume, hz, speed, pan, tau = volume ? 0.036 : 0.016) => {
      if (!volume && silent) return
      silent = !volume
      const t = ctx.currentTime
      gain.gain.setTargetAtTime(volume, t, tau)
      if (!volume) return
      p.pan.setTargetAtTime(clamp(pan, -0.92, 0.92), t, 0.046)
      eq.frequency.setTargetAtTime(hz, t, 0.045)
      src.playbackRate.setTargetAtTime(speed, t, 0.065)
    })
    return beds.at(-1)
  }

  function attachRecording(field) {
    const length = Math.floor(field.sampleRate * 8.45),
      fade = Math.floor(field.sampleRate * 0.37)
    const loop = ctx.createBuffer(2, length, field.sampleRate)
    for (let i = 0; i < 2; i++) {
      const dst = loop.getChannelData(i),
        src = field.getChannelData(i)
      const offset = Math.floor(2.84 * field.sampleRate)
      dst.set(src.subarray(offset, offset + length))
      for (let k = 0; k < fade; k++) {
        const a = (1.5708 * k) / fade
        dst[k] = Math.cos(a) * src[offset + length + k] + sin(a) * dst[k]
      }
    }
    snowLoop = loop
    ride = bed(loop, -0.55, 'lowpass')
  }
  function startTone() {
    const rate = ctx.sampleRate
    const startBeep = ctx.createBuffer(1, Math.round(0.225 * rate), rate)
    const samples = startBeep.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const phase = (2 * Math.PI * 940 * i) / rate
      const envelope = min(1, i / (0.004 * rate), (samples.length - 1 - i) / (0.012 * rate))
      samples[i] =
        envelope * (0.86 + 0.14 * Math.exp(-i / (rate * 0.029))) * (sin(phase) + 0.12 * sin(2 * phase))
    }
    return startBeep
  }
  function motion(
    lastLanding,
    speed,
    pressure,
    deep,
    hard,
    lean,
    pitch,
    s,
    floating,
    pan = lean * 0.55,
    open = 0.5,
    shelter = 0,
    snowState = null,
  ) {
    room(shelter)
    const v = clamp(speed / 28, 0, 1.24)
    const edge = clamp(abs(lean))
    const slide = floating ? 0 : v ** 0.72 * clamp(pressure, 0, 1.65)
    const ice = clamp(hard)
    const powder = clamp(deep * 1.25) * (1 - ice)
    const rate = (0.53 + 0.71 * v) * pitch
    // Let the strike speak before the steady friction returns. The
    // wind persists during flight while both skis unload immediately.
    const recover = clamp((ctx.currentTime - lastLanding) * 4.6, 0.31, 1)
    const gust = 0.89 + 0.12 * sin(s * 0.12) + 0.069 * sin(s * 0.32)
    const wind = (floating ? 1.27 : 1) * (1 - 0.8 * shelter) * v ** 1.8 * gust * (0.62 + 0.61 * open)
    const angle = 0.25 * sin(s * 0.081) - 0.24 * lean
    beds[0](wind * 0.44, (148 + v * 202) * pitch, rate, angle, 0.088)
    beds[1](wind * (floating ? 0.126 : 0.082), (590 + v * 868) * pitch * gust, rate, -angle, 0.061)

    const grain = 0.87 + 0.13 * sin(1.65 * s) + 0.09 * sin(6.31 * s)
    const contact = slide * recover
    const base = (ride ? 0.56 : 1) * contact
    const release = floating ? 0.011 : 0.029
    ride?.(
      contact * (0.54 + 0.21 * edge) * (1 - 0.38 * ice),
      (5100 + 2200 * ice - 3260 * powder) * pitch,
      (0.57 + 0.59 * v + 0.08 * edge) * pitch,
      pan * 0.66,
      release,
    )
    // Underfoot rumble, base hiss, then a slower plume thrown outwards.
    beds[2](
      base * (1.12 + 1.34 * powder) * (1 - 0.78 * ice),
      (344 + 296 * v - 140 * powder) * pitch,
      rate * 0.81,
      pan * 0.68,
      release,
    )
    beds[3](
      base * (0.15 + 0.16 * edge) * (1 - 0.24 * powder) * grain,
      (680 + 1010 * v + 590 * ice) * pitch,
      rate,
      pan * 0.65,
      release,
    )
    const left = snowState?.throwL || 0,
      right = snowState?.throwR || 0
    const side = left + right > 0.001 ? (0.79 * (right - left)) / (right + left) : -pan * 1.3
    beds[4](
      base * (1 - ice) * (0.38 + 1.06 * edge + 0.33 * powder + 0.45 * clamp(12 * (left + right))),
      (2040 + 1150 * v - 1430 * powder) * pitch,
      rate * 1.07,
      side,
      floating ? 0.058 : 0.043,
    )
    const bite = contact * (0.07 + edge ** 1.6 + ice) * (1 - 0.89 * powder)
    beds[5](bite * 0.17 * grain, (1230 + 970 * v + 510 * edge) * pitch * grain, rate, pan, release)
    beds[6](bite * 0.65, (2690 + 1120 * v + 350 * ice) * pitch, rate * 0.91, pan, release)
  }

  const reflection = filter(ctx, 'lowpass', 2190, -0.4)
  const wet = ctx.createGain()
  bus.connect(reflection).connect(wet)
  let cover = 0
  function room(value) {
    if (value === cover) return
    cover = value
    reflection.frequency.setTargetAtTime(2190 + 1950 * cover, ctx.currentTime, 0.08)
    wet.gain.setTargetAtTime(1 + 1.35 * cover, ctx.currentTime, 0.045)
  }
  for (const [seconds, side, level] of [
    [0.017, -0.58, 0.082],
    [0.037, 0.69, 0.061],
    [0.106, -0.25, 0.037],
  ]) {
    const delay = ctx.createDelay(0.2),
      pan = ctx.createStereoPanner(),
      gain = ctx.createGain()
    delay.delayTime.value = seconds
    pan.pan.value = side
    gain.gain.value = level
    wet.connect(delay).connect(pan).connect(gain).connect(comp)
  }

  const air = texture(false),
    snow = texture(true)
  bed(air, -0.5, 'lowpass') // helmet turbulence
  bed(air, 0.96) // passing air
  bed(snow, 0.78) // compaction
  bed(air, 0.78) // ski base
  bed(snow, 1.3) // loose crystals
  bed(air, 3.7) // steel on hardpack
  bed(snow, 5.2) // edge chatter

  const rubber = modes(0.28, [
    [97, 0.51, 0.042],
    [151, 0.38, 0.031],
    [242, 0.25, 0.021],
    [433, 0.15, 0.012],
  ])
  const wood = modes(0.29, [
    [176, 0.45, 0.052],
    [342, 0.29, 0.037],
    [541, 0.25, 0.026],
    [996, 0.16, 0.014],
    [1683, 0.11, 0.006],
  ])
  const latch = modes(0.11, [
    [417, 0.36, 0.019],
    [901, 0.35, 0.012],
    [1738, 0.23, 0.01],
    [3253, 0.14, 0.004],
  ])
  const metal = modes(0.48, [
    [248, 0.28, 0.045],
    [703, 0.23, 0.072],
    [719, 0.09, 0.047],
    [1421, 0.17, 0.041],
    [2351, 0.11, 0.03],
    [3717, 0.08, 0.012],
  ])
  const chime = modes(0.86, [
    [523, 0.59, 0.159],
    [1049, 0.21, 0.087],
    [1482, 0.1, 0.036],
    [2098, 0.066, 0.021],
    [2871, 0.04, 0.008],
  ])
  // Rolling sheaves. Distance shapes the envelope and the passing car
  // pans across the helmet. Keep the music outside this acoustic path.
  let roller,
    passing = false
  function lift(line, x, s, seconds) {
    if (!line || abs(line.s - s) >= 25) {
      if (passing) roller(0)
      passing = false
      return
    }
    const dx = nearestCar(line, x, seconds)
    const d = Math.hypot(dx, line.s - s)
    const level = clamp(1 - d / 25) ** 2 * clamp((line.spacing * 0.5 - abs(dx)) / 6)
    const pulse = (0.5 + 0.5 * sin(seconds * 38)) ** 5 + 0.18 * sin(13 * seconds)
    roller ??= bed(air, 4.2)
    passing = true
    roller(level * (0.25 + 0.36 * pulse), 337 + 112 * pulse - dx * 3, 0.86 - 0.005 * dx, dx / 12)
  }
  // Cabin boards resonate below the ski hiss. Keep this channel lazy so
  // outdoor modes pay nothing and the same bed can follow successive rooms.
  let boards
  function floor(speed, lean, pitch, s) {
    if (!speed) return boards?.(0)
    boards ??= bed(air, 2.3)
    const v = clamp(speed / 21)
    const grain = 1 + 0.17 * sin(s * 4.5) + 0.11 * sin(s * 8.3)
    boards(0.64 * sqrt(v) * grain, (287 + 460 * v) * pitch, (0.62 + 0.76 * v) * pitch, lean * 0.41)
  }
  return {
    floor,
    contacts: skiContacts(ctx),
    chime,
    lift,
    room,
    rubber,
    wood,
    latch,
    metal,
    bed,
    beds,
    air,
    snow,
    motion,
    attachRecording,
    modes,
    startTone,
    get snowLoop() {
      return snowLoop
    },
  }
}
