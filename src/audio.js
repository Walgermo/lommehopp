import { menuSounds } from './menu-sound.js'
import { touchdown, oneShots } from './foley.js'
import { createSkiMix, filter, skiPressure } from './ski-sound.js'
import { storage } from './storage.js'
import { scoreBus, duckScore, muteScore } from './music.js'
export { music, toggleMusic, pauseMusic, setLobby, menuMix } from './music.js'
import { snowMixer } from './sluff-sound.js'
import { makeRockImpact, reaction } from './impact-sound.js'
// Close stereo snow and steel, with short, damped outdoor reflections.
// Everything lives on the Web Audio clock, including the individual strikes.
import { forestLift } from './crossing.js'
import { clamp, obstacles, exposure } from './physics.js'
import { assets } from './core/assets.js'

const { sin, min, abs, max, hypot, random } = Math
const trees = obstacles.filter((o) => o[2] === 'pine')
let beds, ski, rockImpact
// Vossestrand field recording, CC0. Loading it never blocks the first jump.
// Use short contacts as transients and blend a separate continuous glide.
let field, vocal, mixSlide
export function avalanche(mix, slow) {
  if (!enabled) return
  duckScore(mix)
  mixSlide?.(mix, slow)
}
const clips = {}
export let voices = storage.getItem('voices') !== 'off'
const shots = oneShots()
export function hush() {
  shots.clear()
  vocal = null
  lastMove = lastLanding = lastThump = lastRoll = lastDetent = -1
}
function hushVoice() {
  if (!vocal) return
  const { src, gain } = vocal
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.009)
  src.stop(ctx.currentTime + 0.05)
  vocal = null
}
export function toggleVoices() {
  voices = !voices
  if (!voices) hushVoice()
  storage.setItem('voices', voices ? 'on' : 'off')
}

// Keep recordings out of the download queue while the saved sound setting is off.
let samplesStarted = false
function loadSamples() {
  if (samplesStarted || typeof location === 'undefined' || !/^https?:/.test(location.protocol)) return
  samplesStarted = true
  const decode = new OfflineAudioContext(1, 1, 44100)
  assets
    .audio('/fall/contacts.mp3', decode, { priority: 'low' })
    .then((b) => (clips.contacts = b))
    .catch(() => {})
  for (const kind of ['puff', 'cry', 'yell'])
    for (const i of [1, 2]) {
      const key = kind + i
      assets
        .audio('/fall/' + key + '.mp3', decode, { priority: 'low' })
        .then((buffer) => {
          clips[key] = buffer
        })
        .catch(() => {})
    }
  assets
    .audio('/voss.mp3', new OfflineAudioContext(2, 1, 44100), { priority: 'low' })
    .then((buffer) => {
      field = buffer
      if (ski) ski.attachRecording(field)
    })
    .catch(() => {})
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
  shots.track(src, g)
  src.start(t, offset)
  src.stop(t + duration)
}

let ctx, master, bus, ceiling, snow, air, metal, rubber, wood, latch, bell, chime, startBeep
let lastLanding = -1,
  lastThump = -1,
  previous,
  moving = false
export let enabled = storage.getItem('sound') !== 'off'
if (enabled) loadSamples()

export function unlock(gesture = true) {
  if (!enabled || !window.AudioContext) return
  if (ctx) {
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    if (gesture) scoreBus(ceiling)
    return
  }
  ctx = new AudioContext()
  master = ctx.createGain()
  bus = ctx.createGain()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -15
  comp.knee.value = 10
  comp.ratio.value = 5
  comp.attack.value = 0.003
  comp.release.value = 0.15
  // Rounded safety ceiling after the compressor for coincident impacts.
  ceiling = ctx.createWaveShaper()
  ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => 0.91 * Math.tanh((i - 512) / 468))
  master.gain.value = 0.78
  bus
    .connect(filter(ctx, 'highpass', 42, -0.5))
    .connect(comp)
    .connect(ceiling)
    .connect(master)
    .connect(ctx.destination)

  ski = createSkiMix(ctx, bus, comp)
  menuSounds(ctx, bus, ski, () => !enabled)
  rockImpact = makeRockImpact(ski)
  ;({ air, snow, beds, rubber, wood, latch, metal } = ski)
  const { modes, bed } = ski
  bell = modes(1.1, [
    [496, 0.29, 0.21],
    [798, 0.19, 0.14],
    [809, 0.11, 0.15],
    [1311, 0.13, 0.11],
    [2491, 0.08, 0.042],
  ])
  chime = ski.chime
  bed(air, 1.24) // near trees
  mixSlide = snowMixer(ctx, bus, air, snow, () => ski.snowLoop)
  bed(snow, 1.62) // dragging body after separation
  bed(air, 0.88) // wind over the ridge
  bed(air, 1.06) // higher rustling through spruce
  if (field) ski.attachRecording(field)
  if (gesture) scoreBus(ceiling)
}

export function toggle(persist = true) {
  enabled = !enabled
  if (persist) storage.setItem('sound', enabled ? 'on' : 'off')
  if (enabled) {
    unlock()
    loadSamples()
  } else {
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
  if (level <= 0) return
  const t = ctx.currentTime + delay
  const src = ctx.createBufferSource(),
    gain = ctx.createGain(),
    p = ctx.createStereoPanner()
  src.buffer = buf
  src.playbackRate.value = rate
  p.pan.value = clamp(pan, -0.95, 0.95)
  gain.connect(p).connect(bus)
  shots.track(src, gain)
  if (!hz) {
    gain.gain.value = level
    src.connect(gain)
    src.start(t)
    return { src, gain }
  }
  const eq = filter(ctx, 'bandpass', hz, 0.82)
  eq.frequency.setValueAtTime(hz, t)
  eq.frequency.exponentialRampToValueAtTime(hz * 0.29, t + seconds)
  src.connect(eq).connect(gain)
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(level, t + min(0.004, seconds * 0.06))
  gain.gain.exponentialRampToValueAtTime(level * 0.002, t + seconds)
  src.start(t, random() * 1.5)
  src.stop(t + seconds)
}

// Two short, lower pulses. Trigger each from the visible countdown so
// a paused game cannot keep counting in the background.
export function countBeep() {
  if (!enabled || !ctx) return
  startBeep ??= ski.startTone()
  const { src, gain } = strike(startBeep, 0.09, 0.58, 0)
  gain.gain.setTargetAtTime(0, ctx.currentTime + 0.105, 0.008)
  src.stop(ctx.currentTime + 0.17)
}

// The high "go" pulse of an alpine start clock. Short ramps avoid a click
// at the gate, and the shared outdoor bus supplies the reflection.
export function raceStart(jump = false) {
  if (!enabled || !ctx) return
  startBeep ??= ski.startTone()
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
    strike(ski.contacts.release, 0.36, 1.16, -0.21, 0.02)
  } else if (hz === 640) {
    strike(latch, 0.19, 1.1, 0.04)
    strike(wood, 0.14, 1.27, -0.04, 0.018)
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
  if (event === 'fall') {
    strike(wood, 0.16, 1.03, -0.07)
    strike(rubber, 0.19, 0.91, 0.08, 0.094)
    return
  }
  const notes = {
    record: [0, 7, 12, 16],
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

// The downhill input can be buffered. Confirm only the actual spring
// release or the accepted hill trigger, never the button press itself.
let lastMove = -1,
  lastDetent = -1
export function gateStep(position) {
  if (!enabled || !ctx || document.hidden || ctx.currentTime - lastDetent < 0.074) return
  lastDetent = ctx.currentTime
  strike(latch, 0.13, 0.88 + 0.018 * position, position * 0.03)
}
export function takeoffInput(r) {
  if (!enabled || !ctx || document.hidden) return
  strike(ski.contacts.flex, 0.26 + 0.12 * clamp(r.load || 0), 1.29, (r.lean || 0) * 0.18)
  strike(latch, 0.15, 1.21, 0, 0.009)
}
export function moveAward(r) {
  if (!enabled || !ctx || document.hidden) return
  const fork = r.exitTick === r.tick
  if (!fork && (r.lastMove !== r.tick || !r.award || ctx.currentTime - lastMove < 0.16)) return
  lastMove = ctx.currentTime
  const pan = clamp(r.lean || 0, -1, 1) * 0.26
  const rate = [0.84, 1, 1.125, 1.25, 1.5][clamp(r.chain - 1, 0, 4)]
  if (fork) {
    strike(chime, 0.115, 1.25, pan, 0.064)
    strike(chime, 0.135, 1.875, pan, 0.145)
  } else {
    strike(chime, r.repeated ? 0.061 : 0.103, rate, pan, 0.067)
  }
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
  strike(ski.contacts.release, (field ? 0.51 : 0.79) * load, pitch, 0.09)
  // The rubber-mounted plate damps the high harmonics almost immediately.
  strike(rubber, 0.15 * load, pitch * 1.26, 0, 0.009)
  strike(air, 0.67 * speed, pitch, -0.23, 0.018, 1160, 0.26)
  strike(air, 0.52 * speed, pitch, 0.27, 0.047, 620, 0.38)
}

export function rockGlide(force, lean) {
  if (!enabled || !ctx) return
  const pan = lean * 0.35
  strike(ski.contacts.crust, 0.1 + force * 0.12, 1.36, pan)
  strike(rockImpact, 0.11 + force * 0.17, 1.38 - 0.16 * force, pan)
}

export function land(r, slow = false) {
  if (!enabled || !ctx || ctx.currentTime - lastLanding < 0.085) return
  const force = clamp(max((r.impact || 0) / 11, r.shock || 0))
  if (force < 0.045) return
  lastLanding = ctx.currentTime
  const pitch = slow ? 0.76 : 1
  const speed = hypot(r.v, r.vx ?? 0, r.vy)
  const hard = r.jump && r.took ? 0 : r.hard || 0
  const deep = max(r.deep || 0, clamp((r.sink || 0) * 8))
  const deck = !!r.support?.deck
  touchdown(ski, strike, {
    force: r.s < 1 ? force * 0.52 : force,
    speed,
    load: r.load,
    deep,
    hard,
    lean: r.lean,
    pitch,
    deck,
    throwL: r.throwL,
    throwR: r.throwR,
  })
  if (deck) return
  // Just the contact grain from the atlas. Keep the low thump and powder
  // independent of network timing and MP3 availability.
  take++
  piece(
    hard > 0.6 ? 14 + (take % 2) : 7 + ((take * 3) % 7),
    force * 0.32,
    pitch * (1.13 + hard * 0.11),
    (r.lean || 0) * 0.3,
    5100 + 3500 * hard - 2700 * deep,
  )
}

export function branch({ force, side, broken }) {
  if (!enabled || !ctx) return
  const pan = side * 0.67
  strike(ski.contacts.plume0, 0.39 * force, 1.32, pan, 0.037)
  strike(ski.contacts.crust, (broken ? 0.63 : 0.22) * force, 1.28, pan, 0.012)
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
    strike(wood, 0.64 * e, 1.16 - 0.37 * force, pan)
    strike(ski.contacts.plume1, 0.35 * e, 0.85, pan, 0.072)
    strike(air, 0.72 * e, 1, pan, 0.005, 560, 0.14)
    strike(wood, 0.29 * e, 1.69, pan, 0.034)
  } else if (surface === 'rock') {
    strike(rockImpact, 0.83 * e, 1.16 - 0.28 * force, pan)
    strike(air, 0.39 * e, 1, pan, 0, 2210, 0.12)
  }
  if (surface !== 'snow') strike(rubber, 0.18 * e, 0.97, pan, 0.009)
  if (separate && surface === 'rock') {
    // Keep the binding click underneath the stone crack. The free ski
    // already gets its own impact when it lands.
    strike(latch, 0.14 * e, 1.05, -pan, 0.024)
  } else if (separate) {
    strike(latch, 0.42 * e, 1.34, -pan, 0.024)
    strike(metal, 0.21 * e, 1.45, -pan, 0.072)
  }
  // A tree strike is not a simultaneous body impact. Wait for the solver.
  if (surface === 'snow' || !separate) {
    snowHit(e, pan, false, r.hard || 0, r.deep || 0, contact.speed)
    lastThump = ctx.currentTime
  }
  if (voices && clips[voice]) {
    hushVoice()
    // A single reaction per fall. Retain the same take in replay.
    vocal = strike(clips[voice], [0.41, 0.49, 0.36][level], [1.08, 1.05, 1.02][level], pan * 0.62, 0.044)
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
    .connect(filter(ctx, 'lowpass', cutoff, -0.6))
    .connect(gain)
    .connect(stereo)
    .connect(bus)
  shots.track(src, gain)
  src.start(t, index, 0.92)
}
function snowHit(e, pan, metal, hard = 0, deep = 0, speed = 0) {
  if (e <= 0) return
  strike(metal ? ski.metal : ski.contacts.pack, (metal ? 0.52 : 0.86) * e, 1.07 - e * 0.24, pan)
  strike(ski.contacts.plume1, e * (0.34 + 0.23 * deep) * (1 - hard), 1.12 - deep * 0.34, -pan, 0.024)
  if (!clips.contacts) return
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

function motion(...args) {
  ski.motion(lastLanding, ...args)
  moving = true
}

// At the gate only the wind is moving. Reuse the two outdoor layers and
// let their envelopes dissolve into the ski noise on release.
let nextGust = 0
export function gateWind(jump, free, x, menu = false) {
  if (!enabled || !ctx || document.hidden || ctx.state !== 'running') return
  const time = ctx.currentTime
  if (time < nextGust) return
  nextGust = time + 0.12
  const gust = (menu ? 0.28 : 1) * (0.77 + 0.19 * sin(time * 0.89) + 0.1 * sin(time * 2.3 + x * 0.09))
  const pan = 0.46 * sin(time * 0.42) + 0.13 * sin(time * 1.31)
  const strength = free ? 1.25 : jump ? 0.76 : 1
  beds[9](0.22 * strength * gust, 215 + 153 * gust, 0.63 + 0.15 * gust, pan, 0.32)
  beds[10]((free ? 0.032 : 0.052) * gust, 890 + 630 * gust, 0.74 + 0.13 * gust, -pan, 0.29)
  moving = true
}
export function workshopBus() {
  return enabled && bus
}

export function leaveGate() {
  if (!ctx) return
  beds[9](0, 0, 1, 0, 0.32)
  beds[10](0, 0, 1, 0, 0.22)
  nextGust = 0
}

export function stopMotion() {
  if (!ctx) return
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
  const pressure = skiPressure(r)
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
    0,
    r,
  )
  ski.lift(r.jump || mountain ? null : forestLift, r.x, r.s, r.tick / 120)
  if (!r.jump && previous === false && r.air > 0 && speed > 6) {
    strike(ski.contacts.release, 0.48 * clamp(speed / 22), pitch, r.lean * 0.41)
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
        hz = 610 + 290 * clamp(speed / 26) * Math.tanh(along * 0.56)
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
  ski.lift(null)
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
    beds[8](1.38 * r.skid, 850 + 1260 * r.skid, 0.72, r.side * 0.55)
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
      piece(4 + (++roll % 3), 0.26 * rubGain, 0.84 + 0.14 * rubGain, -0.62 * pan, 2600 + 180 * rub)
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
