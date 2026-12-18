// Shared ski soundscape. All looping sources belong to a single listener,
// regardless of how many other riders are visible.
import { nearestCar } from './crossing.js'
const { abs, max, min, random, sin, sqrt } = Math
const clamp = (a, lo = 0, hi = 1) => min(hi, max(lo, a))

export function skiPressure(r) {
  return r.air > 0 ? 0 : min(1.26, sqrt(r.load ?? 1) + (r.shock ?? 0) * 0.21)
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
          if (random() < 0.00068 * scale) pressure = 0.25 + random() * 0.75
          if (random() < 0.009 * scale) grain = (0.15 + pressure) * random()
          pressure *= 1 - 0.0017 * scale
          grain *= decay
        }
        values[i] = (2 * random() - 1) * (granular ? 0.035 + grain : 1)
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
        data[i] += gain * sin(i * period)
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
    beds.push((volume, hz, speed, pan, tau = volume ? 0.036 : 0.016) => {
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
    const startBeep = ctx.createBuffer(1, Math.round(0.28 * rate), rate)
    const samples = startBeep.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const phase = (2 * Math.PI * 1000 * i) / rate
      const envelope = min(1, i / (0.004 * rate), (samples.length - 1 - i) / (0.012 * rate))
      samples[i] = envelope * (sin(phase) + 0.09 * sin(3 * phase))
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
  ) {
    const v = clamp(speed / 28, 0, 1.28),
      edge = abs(lean),
      slide = floating ? 0 : sqrt(v) * pressure
    room(shelter)
    const rate = (0.48 + 0.82 * v) * pitch
    const gust = 0.93 + 0.12 * sin(s * 0.12) + 0.061 * sin(s * 0.32)
    const breath = clamp((ctx.currentTime - lastLanding) * 5, 0.46, 1)
    const wind = (floating ? 1.08 : 1) * (1 - 0.8 * shelter) * v ** 1.67 * gust * breath * (0.68 + 0.57 * open)
    const scatter = (1 - 0.86 * hard) * slide * breath
    const real = ride ? 0.39 : 0.75
    const blanket = clamp(deep * 1.3)
    ride?.(
      slide * (0.65 + 0.46 * edge + 0.19 * hard) * breath,
      (5800 + 4300 * hard - 3900 * blanket) * pitch,
      (0.62 + 0.55 * v + 0.08 * edge) * pitch,
      pan * 0.76,
      floating ? 0.014 : 0.028,
    )
    const angle = 0.22 * sin(s * 0.081) - 0.19 * lean
    const grit = 0.9 + 0.094 * sin(1.65 * s) + 0.08 * sin(7.31 * s)
    beds[0](wind * 0.5, (185 + v * 193) * pitch, rate, angle, 0.073)
    beds[1](wind * 0.075, (580 + v * 675) * pitch * gust, rate, -angle * 0.81, 0.059)
    beds[2](scatter * real * (1.45 + 2.1 * deep), (360 + 350 * v) * pitch, rate * 0.82, pan * 0.71)
    beds[3](
      slide * real * (1 - 0.34 * blanket) * (0.18 + 0.198 * edge + 0.072 * deep) * breath * grit,
      (550 + 920 * v + 430 * hard) * pitch,
      rate,
      pan * 0.65,
    )
    beds[4](
      scatter * real * (0.78 + 1.07 * edge - 0.35 * blanket),
      (2440 + 1350 * v) * pitch,
      rate * 1.13,
      pan,
    )
    beds[5](
      slide * (0.021 + hard * 0.21 + 0.16 * edge) * grit * breath,
      (1470 + 1120 * v + 790 * edge) * pitch * grit,
      rate,
      pan,
    )
    beds[6](
      slide * (0.086 + 0.61 * hard + 0.81 * edge) * breath,
      (3510 + 1190 * v + 270 * edge) * pitch,
      rate * 0.83,
      pan,
    )
  }

  const reflection = filter(ctx, 'lowpass', 2630, -0.4)
  const wet = ctx.createGain()
  bus.connect(reflection).connect(wet)
  let cover = 0
  function room(value) {
    if (value === cover) return
    cover = value
    wet.gain.setTargetAtTime(1 + 1.7 * cover, ctx.currentTime, 0.045)
  }
  for (const [seconds, side, level] of [
    [0.026, -0.67, 0.092],
    [0.043, 0.72, 0.073],
    [0.124, -0.25, 0.041],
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
  bed(air, 5.4) // steel on hardpack
  bed(snow, 9.1) // edge chatter

  const rubber = modes(0.32, [
    [83, 0.58, 0.05],
    [127, 0.32, 0.038],
    [204, 0.23, 0.023],
    [492, 0.2, 0.011],
  ])
  const wood = modes(0.24, [
    [151, 0.5, 0.05],
    [429, 0.34, 0.033],
    [605, 0.21, 0.018],
    [1140, 0.12, 0.016],
  ])
  const latch = modes(0.12, [
    [568, 0.38, 0.022],
    [1530, 0.27, 0.013],
    [2492, 0.2, 0.014],
    [4091, 0.22, 0.006],
  ])
  const metal = modes(0.42, [
    [213, 0.32, 0.041],
    [615, 0.23, 0.048],
    [1289, 0.21, 0.064],
    [2215, 0.14, 0.033],
    [3921, 0.07, 0.029],
  ])
  // Rolling sheaves. Distance shapes the envelope and the passing car
  // pans across the helmet. Keep the music outside this acoustic path.
  let roller, passing = false
  function lift(line, x, s, seconds) {
    if (!line || abs(line.s - s) >= 25) {
      if (passing) roller(0)
      passing = false
      return
    }
    const dx = nearestCar(line, x, seconds)
    const d = Math.hypot(dx, line.s - s)
    const level = clamp(1 - d / 25) ** 2 * clamp((line.spacing * .5 - abs(dx)) / 6)
    const pulse = (.5 + .5 * sin(seconds * 43)) ** 4
    roller ??= bed(air, 4.2)
    passing = true
    roller(level * (.25 + .36 * pulse), 403 + 67 * pulse - dx * 3, .86 - .005 * dx, dx / 12)
  }
  return {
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
