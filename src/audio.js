import { storage } from './storage.js'
import { scoreBus, setScore, duckScore, muteScore } from './music.js'
export { music, toggleMusic, pauseMusic, setLobby } from './music.js'
import { snowMixer } from './sluff-sound.js'
import { reaction } from './impact-sound.js'
// Close stereo snow and steel, with short, damped outdoor reflections.
// Everything lives on the Web Audio clock, including the individual strikes.
import { clamp, obstacles, exposure } from './physics.js'

const { sin, min, abs, max, hypot, sqrt, random } = Math
const trees = obstacles.filter((o) => o[2] === 'pine')
const beds = []
// Vossestrand field recording, CC0. Loading it never blocks the first jump.
// Use short contacts as transients and blend a separate continuous glide.
let field, ride, vocal, snowLoop, mixSlide
export function avalanche(mix, slow) {
  if (!enabled) return
  duckScore(mix)
  mixSlide?.(mix, slow)
}
const clips = {}
export let voices = storage.getItem('voices') !== 'off'
export function hush() {
  if (!vocal) return
  const { src, gain } = vocal
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.009)
  src.stop(ctx.currentTime + 0.05)
  vocal = null
}
export function toggleVoices() {
  voices = !voices
  if (!voices) hush()
  storage.setItem('voices', voices ? 'on' : 'off')
}
if (typeof location !== 'undefined' && /^https?:/.test(location.protocol)) {
  const decode = new OfflineAudioContext(1, 1, 44100)
  fetch('/fall/contacts.mp3')
    .then((r) => r.arrayBuffer())
    .then((b) => decode.decodeAudioData(b))
    .then((b) => (clips.contacts = b))
    .catch(() => {})
  for (const kind of ['puff', 'cry', 'yell'])
    for (const i of [1, 2]) {
      const key = kind + i
      fetch('/fall/' + key + '.mp3')
        .then((r) => r.arrayBuffer())
        .then((b) => decode.decodeAudioData(b))
        .then((buffer) => {
          clips[key] = buffer
        })
        .catch(() => {})
    }
  fetch('/voss.mp3')
    .then((res) => res.arrayBuffer())
    .then((bytes) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes))
    .then((buffer) => {
      field = buffer
      if (ctx) attachRecording()
    })
    .catch(() => {})
}
function attachRecording() {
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
  bed(loop, -0.55, 'lowpass')
  ride = beds.at(-1)
}
function fieldHit(offset, duration, level, pitch, pan) {
  if (!field) return
  const src = ctx.createBufferSource(),
    g = ctx.createGain(),
    p = ctx.createStereoPanner(),
    t = ctx.currentTime
  src.buffer = field
  src.playbackRate.value = pitch
  p.pan.value = pan
  src.connect(g).connect(p).connect(bus)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(level, t + 0.006)
  g.gain.setTargetAtTime(0.0001, t + duration * 0.32, duration * 0.148)
  src.start(t, offset)
  src.stop(t + duration)
}

let ctx, master, bus, comp, snow, air, metal, rubber, wood, latch, bell, chime, startBeep
let lastLanding = -1,
  lastThump = -1,
  previous,
  moving = false
export let enabled = storage.getItem('sound') !== 'off'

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

function filter(type, hz, q) {
  const eq = ctx.createBiquadFilter()
  eq.type = type
  eq.frequency.value = hz
  eq.Q.value = q
  return eq
}

function bed(buf, q, type = 'bandpass') {
  const src = ctx.createBufferSource()
  const p = ctx.createStereoPanner(),
    gain = ctx.createGain(),
    eq = filter(type, 500, q)
  src.buffer = buf
  src.loop = true
  gain.gain.value = 0
  src.connect(eq).connect(p).connect(gain).connect(bus)
  src.start(0, random() * buf.duration)
  beds.push((volume, hz, speed, pan, tau = 0.036) => {
    const t = ctx.currentTime
    gain.gain.setTargetAtTime(volume, t, tau)
    if (!volume) return
    p.pan.setTargetAtTime(clamp(pan, -0.92, 0.92), t, 0.046)
    eq.frequency.setTargetAtTime(hz, t, 0.045)
    src.playbackRate.setTargetAtTime(speed, t, 0.065)
  })
}

export function unlock(gesture = true) {
  if (!enabled || !window.AudioContext) return
  if (ctx) {
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    if (gesture) scoreBus(comp)
    return
  }
  ctx = new AudioContext()
  master = ctx.createGain()
  bus = ctx.createGain()
  comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -15
  comp.knee.value = 10
  comp.ratio.value = 5
  comp.attack.value = 0.003
  comp.release.value = 0.15
  // Rounded safety ceiling after the compressor for coincident impacts.
  const ceiling = ctx.createWaveShaper()
  ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => 0.91 * Math.tanh((i - 512) / 468))
  master.gain.value = 0.78
  bus
    .connect(filter('highpass', 42, -0.5))
    .connect(comp)
    .connect(ceiling)
    .connect(master)
    .connect(ctx.destination)

  const reflection = filter('lowpass', 2630, -0.4)
  bus.connect(reflection)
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
    reflection.connect(delay).connect(pan).connect(gain).connect(comp)
  }
  air = texture(false)
  snow = texture(true)
  rubber = modes(0.32, [
    [83, 0.58, 0.05],
    [127, 0.32, 0.038],
    [204, 0.23, 0.023],
    [492, 0.2, 0.011],
  ])
  wood = modes(0.24, [
    [151, 0.5, 0.05],
    [429, 0.34, 0.033],
    [605, 0.21, 0.018],
    [1140, 0.12, 0.016],
  ])
  latch = modes(0.12, [
    [568, 0.38, 0.022],
    [1530, 0.27, 0.013],
    [2492, 0.2, 0.014],
    [4091, 0.22, 0.006],
  ])
  metal = modes(0.42, [
    [213, 0.32, 0.041],
    [615, 0.23, 0.048],
    [1289, 0.21, 0.064],
    [2215, 0.14, 0.033],
    [3921, 0.07, 0.029],
  ])
  bell = modes(0.8, [
    [685, 0.19, 0.15],
    [1025, 0.22, 0.102],
    [1440, 0.18, 0.094],
    [2134, 0.21, 0.106],
    [3426, 0.1, 0.054],
  ])
  // Soft mallet on tuned metal. The longer fundamental outlives the attack.
  chime = modes(1.4, [
    [523.25, 0.53, 0.26],
    [1047, 0.16, 0.14],
    [1566, 0.06, 0.052],
    [2248, 0.035, 0.022],
  ])
  bed(air, -0.5, 'lowpass') // helmet turbulence
  bed(air, 0.96) // passing air
  bed(snow, 0.78) // compaction
  bed(air, 0.78) // ski base
  bed(snow, 1.3) // loose crystals
  bed(air, 5.4) // steel on hardpack
  bed(snow, 9.1) // edge chatter
  bed(air, 1.24) // near trees
  mixSlide = snowMixer(ctx, bus, air, snow, () => snowLoop)
  bed(snow, 1.62) // dragging body after separation
  bed(air, 0.88) // wind over the ridge
  bed(air, 1.06) // higher rustling through spruce
  if (field) attachRecording()
  if (gesture) scoreBus(comp)
}

export function toggle(persist = true) {
  enabled = !enabled
  if (persist) storage.setItem('sound', enabled ? 'on' : 'off')
  if (enabled) unlock()
  else {
    muteScore()
    hush()
    ambience()
  }
  if (ctx) master.gain.setTargetAtTime(enabled ? 0.78 : 0, ctx.currentTime, 0.009)
  if (enabled) tone(640)
}

// A strike can excite a damped object or a band of the noise bed. Keep
// parameter changes sample-timed so a second contact never cuts off the first.
function strike(buf, level, rate, pan, delay = 0, hz = 0, seconds = 0.2) {
  const t = ctx.currentTime + delay
  const src = ctx.createBufferSource(),
    gain = ctx.createGain(),
    p = ctx.createStereoPanner()
  src.buffer = buf
  src.playbackRate.value = rate
  p.pan.value = clamp(pan, -0.95, 0.95)
  gain.connect(p).connect(bus)
  if (!hz) {
    gain.gain.value = level
    src.connect(gain)
    src.start(t)
    return { src, gain }
  }
  const eq = filter('bandpass', hz, 0.82)
  eq.frequency.setValueAtTime(hz, t)
  eq.frequency.exponentialRampToValueAtTime(hz * 0.29, t + seconds)
  src.connect(eq).connect(gain)
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(level, t + min(0.004, seconds * 0.06))
  gain.gain.exponentialRampToValueAtTime(level * 0.002, t + seconds)
  src.start(t, random() * 1.5)
  src.stop(t + seconds)
}

// The high "go" pulse of an alpine start clock. Short ramps avoid a click
// at the gate, and the shared outdoor bus supplies the reflection.
export function raceStart(jump = false) {
  if (!enabled || !ctx) return
  if (!startBeep) {
    const rate = ctx.sampleRate
    startBeep = ctx.createBuffer(1, Math.round(0.28 * rate), rate)
    const samples = startBeep.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const phase = (2 * Math.PI * 1000 * i) / rate
      const envelope = min(1, i / (0.004 * rate), (samples.length - 1 - i) / (0.012 * rate))
      samples[i] = envelope * (sin(phase) + 0.09 * sin(3 * phase))
    }
  }
  strike(startBeep, 0.15, 1, 0)
  if (!jump) return
  // The clock stays identical on every run. The little wooden gate knocks
  // back as the toy drops, then the normal ski contact takes over.
  const grain = 0.94 + 0.12 * random()
  strike(latch, 0.105, grain * 1.14, -0.15, 0.012)
  strike(wood, 0.23, grain, 0.12, 0.245)
  strike(wood, 0.078, grain * 1.28, -0.09, 0.278)
  strike(snow, 0.41, grain, 0.05, 0.25, 3400, 0.18)
}

// Retain the original cue IDs. The finish is a distant cowbell with two
// uneven clapper rebounds rather than a musical arpeggio.
export function tone(hz, seconds = 0.17, delay = 0) {
  if (!enabled || !ctx) return
  if (hz === 425) {
    strike(wood, 0.27, 1.28, -0.15)
    strike(latch, 0.31, 0.96, 0.12, 0.013)
    strike(metal, 0.19, 1.15, 0.21, 0.043)
    strike(air, 0.49, 1, -0.21, 0.015, 3600, 0.074)
  } else if (hz === 640) {
    strike(latch, 0.23, 1.13, 0.04)
  } else if (hz === 523) {
    strike(air, 0.48, 0.8, -0.55, delay, 1120, seconds)
    strike(bell, 0.28, 0.91, 0.49, delay + 0.092)
    strike(bell, 0.17, 0.905, 0.53, delay + 0.23)
    strike(bell, 0.081, 0.91, 0.61, delay + 0.47)
  }
}

// Use different contours so the podium is identifiable without reading a rank.
export function reward(event) {
  if (!enabled || !ctx || document.hidden) return
  const notes = {
    line: [-5, 0],
    score: [0, 4, 7],
    3: [-5, 2, 7],
    2: [0, 7, 9, 12],
    1: [0, 4, 7, 12, 16],
  }[event]
  if (!notes) return
  const gap = event === 'line' ? 0.105 : event === 'score' ? 0.069 : 0.117
  const level = event === 'line' ? 0.095 : event === 'score' ? 0.13 : 0.16
  for (const [i, n] of notes.entries()) {
    const pan = (i / (notes.length - 1) - 0.5) * 0.38
    strike(chime, level * (i === notes.length - 1 ? 1 : 0.77), 2 ** (n / 12), pan, i * gap)
  }
  if (event === 1) strike(chime, 0.078, 1, 0, 4 * gap)
}

// A brief shear of packed snow, the plate relaxing and a widening rush of
// air. Cue on the lip crossing, even when no takeoff button was pressed.
export function releaseSki(r) {
  if (!enabled || !ctx) return
  const speed = clamp(hypot(r.v, r.vy) / 15, 0.45, 1.15)
  const lift = clamp(r.quality)
  const load = speed * (0.62 + 0.38 * lift)
  const pitch = 0.73 + 0.28 * speed
  fieldHit(3.34, 0.18, 1.24 * load, 1.21 * pitch, -0.08)
  strike(snow, (field ? 0.37 : 0.77) * load, pitch, 0.09, 0, 3850, 0.13)
  // The rubber-mounted plate damps the high harmonics almost immediately.
  strike(rubber, 0.15 * load, pitch * 1.26, 0, 0.009)
  strike(air, 0.67 * speed, pitch, -0.23, 0.018, 1160, 0.26)
  strike(air, 0.52 * speed, pitch, 0.27, 0.047, 620, 0.38)
}

export function land(r, slow = false) {
  if (!enabled || !ctx || ctx.currentTime - lastLanding < 0.085) return
  const force = clamp(max((r.impact || 0) / 11, r.shock || 0))
  if (force < 0.095) return
  lastLanding = ctx.currentTime
  const e = 0.13 + 0.87 * force,
    pan = (r.lean || 0) * 0.35
  const ice = r.jump && r.took ? 0 : r.hard || 0
  const pitch = (slow ? 0.76 : 1) * (0.945 + 0.11 * random())
  const deep = r.deep || 0
  // Plate contact, a short hiss along the running surface, then loose grains.
  // Keep an ordinary landing much lighter than a separated body hitting snow.
  const launch = r.s < 1
  const load = e * (launch ? 0.54 : 0.92)
  piece(7 + ((++take * 3) % 7), 0.54 * load, pitch * (1.14 + 0.14 * ice), pan, 5700 - 2200 * deep)
  fieldHit(1.32, 0.51, 1.15 * load, pitch, pan)
  fieldHit(3.34, 0.56, 0.47 * load, pitch * 0.92, -pan)
  if (ice > 0.15) piece(14 + (take % 2), 0.32 * load * ice, pitch, pan, 9400, 0.012)
  strike(metal, (0.04 + 0.09 * ice) * load, pitch, pan, 0.009)
  strike(snow, 0.36 * load, pitch, -0.44 + pan, 0.015, 2230, 0.32)
  strike(snow, 0.28 * load, pitch * 0.89, 0.48 + pan, 0.04, 1530, 0.37)
}

export function branch({ force, side, broken }) {
  if (!enabled || !ctx) return
  const pan = side * 0.67
  strike(snow, 1.7 * force, 1.15, pan, 0.037, 3470, 0.33)
  strike(air, 0.62 * force, 1.23, pan, 0.01, 4900, 0.11)
  if (broken) {
    strike(wood, 0.48 * force, 1.92, pan, 0.024)
    strike(air, 0.84 * force, 1.52, pan, 0.028, 2580, 0.041)
    strike(wood, 0.19 * force, 1.56, pan, 0.056)
  }
}
export function hit(r, contact) {
  if (!ctx || !enabled) return
  const impact = reaction(r, contact)
  if (!impact) return
  const { voice, level, force, pan, surface, separate } = impact
  const e = force * (ctx.currentTime - lastLanding < 0.09 ? 0.48 : 1)
  if (surface === 'pine') {
    strike(wood, 0.59 * e, 1.07, pan)
    strike(air, 0.72 * e, 1, pan, 0.005, 560, 0.14)
    strike(wood, 0.29 * e, 1.69, pan, 0.034)
  } else if (surface === 'rock') {
    strike(metal, 0.54 * e, 1.34, pan)
    strike(air, 0.58 * e, 1, pan, 0, 2910, 0.095)
  }
  if (surface !== 'snow') strike(rubber, 0.18 * e, 0.97, pan, 0.009)
  if (separate) {
    strike(latch, 0.42 * e, 1.34, -pan, 0.024)
    strike(metal, 0.21 * e, 1.45, -pan, 0.072)
  }
  // A tree strike is not a simultaneous body impact. Wait for the solver.
  if (surface === 'snow' || !separate) {
    snowHit(e, pan, false, r.hard || 0, r.deep || 0, contact.speed)
    lastThump = ctx.currentTime
  }
  if (voices && clips[voice]) {
    hush()
    // A single reaction per fall. Retain the same take in replay.
    vocal = strike(clips[voice], [0.49, 0.62, 0.42][level], [1.12, 1.16, 1.2][level], pan * 0.62, 0.044)
  }
}
// Atlas slots 0–3 real falls, 4–6 rolling, 7–13 compact snow, 14–15 brittle crust.
let take = 0,
  lastRoll = -1,
  roll = 0
function piece(index, level, rate, pan, cutoff, delay = 0) {
  if (!clips.contacts) return
  const src = ctx.createBufferSource(),
    gain = ctx.createGain(),
    stereo = ctx.createStereoPanner()
  const t = ctx.currentTime + delay
  src.buffer = clips.contacts
  src.playbackRate.value = rate
  stereo.pan.value = clamp(pan, -0.95, 0.95)
  gain.gain.value = level
  src
    .connect(filter('lowpass', cutoff, -0.6))
    .connect(gain)
    .connect(stereo)
    .connect(bus)
  src.start(t, index, 0.92)
}
function snowHit(e, pan, metal, hard, deep, speed) {
  if (!clips.contacts) {
    fieldHit(1.3, 0.48, 1.5 * e, 0.88, pan)
    return
  }
  const rate = (metal ? 1.26 : 1.07) + 0.1 * hard - 0.16 * deep - 0.14 * e + 0.035 * sin(++take * 4)
  const hz = 6200 + 7400 * hard - 3500 * deep
  const scrape = clamp(speed / 9)
  const heavy = !metal && e > 0.42
  piece(heavy ? take % 4 : 7 + ((take * 3) % 7), e * (metal ? 0.47 : 0.86), rate, pan, hz)
  if (scrape > 0.08) piece(4 + (take % 3), e * 0.37 * scrape, 0.79 + 0.24 * scrape, pan * 0.6, hz, 0.039)
  if (hard > 0.14 || metal) piece(14 + (take % 2), (0.13 + 0.3 * hard) * e, rate * 0.89, pan, 11000, 0.013)
}
export function thump(force, fall, point) {
  if (!ctx || !enabled || !point) return
  const gap = ctx.currentTime - lastThump
  // Adjacent joints often land over several solver steps. Keep one contact.
  if (gap < 0.26 && force < 4.5) return
  lastThump = ctx.currentTime
  const e = clamp((force - 1) / 7) ** 0.69
  snowHit(e, clamp(point.dx * 0.55, -0.76, 0.76), point.metal, point.hard, point.deep, point.speed)
}

function motion(speed, pressure, deep, hard, lean, pitch, s, floating, pan = lean * 0.55, open = 0.5) {
  const v = clamp(speed / 28, 0, 1.28),
    edge = abs(lean),
    slide = sqrt(v) * pressure
  const rate = (0.48 + 0.82 * v) * pitch
  const gust = 0.93 + 0.12 * sin(s * 0.12) + 0.061 * sin(s * 0.32)
  const breath = clamp((ctx.currentTime - lastLanding) * 5, 0.46, 1)
  const wind = (floating ? 0.6 : 1) * v ** 1.67 * gust * breath * (0.68 + 0.57 * open)
  const scatter = (1 - 0.86 * hard) * slide * breath
  const real = ride ? 0.39 : 0.75
  const blanket = clamp(deep * 1.3)
  ride?.(
    slide * (0.65 + 0.46 * edge + 0.19 * hard) * breath,
    (5800 + 4300 * hard - 3900 * blanket) * pitch,
    (0.62 + 0.55 * v + 0.08 * edge) * pitch,
    pan * 0.76,
    0.028,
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
  beds[4](scatter * real * (0.78 + 1.07 * edge - 0.35 * blanket), (2440 + 1350 * v) * pitch, rate * 1.13, pan)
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
  moving = true
}

// At the gate only the wind is moving. Reuse the two outdoor layers and
// let their envelopes dissolve into the ski noise on release.
let nextGust = 0
export function gateWind(jump, free, x) {
  if (!enabled || !ctx || document.hidden || ctx.state !== 'running') return
  const time = ctx.currentTime
  if (time < nextGust) return
  nextGust = time + 0.12
  const gust = 0.77 + 0.19 * sin(time * 0.89) + 0.10 * sin(time * 2.3 + x * 0.09)
  const pan = 0.46 * sin(time * 0.42) + 0.13 * sin(time * 1.31)
  const strength = free ? 1.25 : jump ? 0.76 : 1
  beds[9](0.22 * strength * gust, 290 + 124 * gust, 0.63 + 0.15 * gust, pan, 0.32)
  beds[10]((free ? 0.032 : 0.052) * gust, 1040 + 430 * gust, 0.74 + 0.13 * gust, -pan, 0.29)
  setScore(0, false, 0.82)
  moving = true
}
export function leaveGate() {
  if (!ctx) return
  beds[9](0, 0, 1, 0, 0.32)
  beds[10](0, 0, 1, 0, 0.22)
  nextGust = 0
}

export function stopMotion() {
  if (!ctx) return
  setScore(0, false, 0.72)
  if (moving) for (const bed of beds) bed(0)
  moving = false
  previous = null
}

export function ambience(r, slow = false, mountain) {
  if (!ctx) return
  if (!r || !enabled) {
    duckScore(null)
    mixSlide?.(null, false, true)
    stopMotion()
    return
  }
  const speed = hypot(r.v, r.vx, r.vy)
  const pitch = slow ? (r.jump ? 0.69 : 0.54) : 1
  const airborne = r.air > 0
  setScore(speed, airborne, slow ? 0.6 : 1)
  const pressure = airborne ? 0 : min(1.26, sqrt(r.load) + r.shock * 0.21)
  motion(
    speed,
    pressure,
    max(r.deep, clamp(r.sink * 8)),
    r.jump && r.took ? 0 : r.hard,
    r.lean,
    pitch,
    r.s,
    airborne,
    undefined,
    r.jump ? 0.54 : (mountain?.exposure ?? exposure)(r.s, r.x),
  )
  if (!r.jump && previous === false && r.air > 0 && speed > 6) {
    strike(snow, 0.32, pitch, r.lean * 0.6, 0, 3100 * pitch, 0.19)
  }
  previous = airborne
  let level = 0,
    pan = 0,
    hz = 0
  if (!r.jump)
    for (const [x, s] of mountain?.trees ?? trees) {
      const dx = x - r.x,
        along = s - r.s
      if (abs(dx) > 7 || abs(along) > 9) continue
      const near = (1 - abs(dx) / 7) ** 2 / (1 + (along / 2.6) ** 2)
      if (near > level) {
        level = near
        pan = Math.sign(dx) * 0.81
        hz = 550 + 180 * Math.tanh(along * 0.56)
      }
    }
  const ridge = !mountain && !r.jump
  beds[7](level * clamp(speed / 18) * (ridge ? 1.32 : 0.86), hz * pitch, 1, pan, 0.028)
  if (ridge) {
    const time = ctx.currentTime
    const open = exposure(r.s)
    const gust = 0.75 + 0.19 * sin(time * 1.72 + r.s * 0.073) + 0.11 * sin(time * 0.61 - r.s * 0.14)
    const across = 0.51 * sin(time * 0.85 + r.s * 0.029)
    const rush = clamp(speed / 28)
    const swell = gust * (0.45 + 0.55 * rush) * (airborne ? 1.26 : 1)
    beds[9](
      (0.19 + 0.37 * open) * swell,
      (330 + 175 * rush + 95 * gust) * pitch,
      0.82 + 0.21 * gust,
      across,
      0.16,
    )
    beds[10](
      (0.048 + 0.101 * (1 - open) + 0.16 * level) * swell,
      (1230 + 360 * gust) * pitch,
      1.03 + 0.08 * gust,
      pan * 0.5 - across,
      0.1,
    )
  }
}

export function coast(r, fall, post) {
  if (!enabled || !ctx) return
  setScore(0, false, r.status === 'crash' ? 0.28 : 0.85)
  if (r.skid !== undefined) {
    const speed = hypot(r.v, r.vx, r.vy)
    const pressure = clamp(speed / 3) * (1 + 1.45 * r.skid)
    motion(
      speed,
      pressure,
      0.23 + 0.57 * r.skid,
      0.12,
      r.lean,
      0.62 + 0.24 * r.skid,
      r.s,
      false,
      r.side * r.skid * 0.48,
    )
    beds[8](1.68 * r.skid, 850 + 1260 * r.skid, 0.72, r.side * 0.55)
    return
  }
  const win = r.status === 'finished'
  const fade = fall ? (fall.settled ? 0 : 1) : clamp(1 - post / (win ? 1.46 : 0.88))
  const speed = (fall ? fall.skiSpeed : hypot(r.v, r.vy, r.vx)) * fade
  const skin = fall?.by?.belly
  const mount = fall?.by?.mountL
  const pan = mount && skin ? clamp((mount.pos.x - skin.pos.x) / 5, -0.79, 0.79) : 0
  const pressure = fade * (fall ? (mount?.contact ? 0.89 : 0) : 1)
  if (fall) {
    const flesh = Object.values(fall.by).filter((p) => !p.metal && p.contact)
    const rub = flesh.reduce((m, p) => Math.max(m, p.v.length()), 0)
    const rubGain = fade * clamp(rub / 8) * clamp(flesh.length / 3)
    beds[8](rubGain * 0.28, 430 + 25 * rub, 0.6, -0.62 * pan)
    if (rubGain > 0.05 && ctx.currentTime - lastRoll > 0.48) {
      lastRoll = ctx.currentTime
      piece(4 + (++roll % 3), 0.34 * rubGain, 0.84 + 0.14 * rubGain, -0.62 * pan, 2600 + 180 * rub)
    }
  }
  motion(
    speed,
    pressure,
    win ? 0.28 : 0.72,
    r.jump ? 0 : r.hard,
    r.lean,
    fall ? 0.58 : 0.65,
    r.s + post * speed * 0.28,
    false,
    pan,
  )
  if (!fall) beds[8](0)
}

// Capture only the game mix. Never request microphone or system access.
export function recordMix() {
  if (!enabled || !ctx?.createMediaStreamDestination) return
  const output = ctx.createMediaStreamDestination()
  master.connect(output)
  return {
    track: output.stream.getAudioTracks()[0],
    close() {
      master.disconnect(output)
    },
  }
}
