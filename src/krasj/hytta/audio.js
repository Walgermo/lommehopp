import { TV, OFF_AT, STATIC_AT, signoffPhase } from './signoff.js'
import { scoreSound } from '../score-sound.js'
import { createSkiMix, filter } from '../../ski-sound.js'
import { storage } from '../../storage.js'
import { ROOF_CUT, ERUPT, APEX } from './chimney.js'
import { OBJECTS } from './layout.js'
import { fireworksShow, ignition } from './fireworks-show.js'
import { HZ } from './physics.js'
import { music } from './music.js'

const { abs, min, max, sin, hypot } = Math
const unit = (v) => min(1, max(0, v))

// Bake each fracture and its debris into one mono voice. Pitch and travel
// depend on the hit, so a whole stack coming down still costs one panner.
function sounds(ctx, ski) {
  const bank = {}
  const rate = 24000
  const air = ski.air.getChannelData(0)
  let data
  function start(name, duration) {
    const buf = ctx.createBuffer(1, Math.ceil(duration * rate), rate)
    data = buf.getChannelData(0)
    bank[name] = buf
  }
  function layer(at, buffer, level, pitch = 1) {
    const src = buffer.getChannelData(0)
    const step = (pitch * buffer.sampleRate) / rate
    for (let i = Math.round(at * rate), j = 0; i < data.length && j < src.length; i++, j += step)
      data[i] += src[Math.floor(j)] * level
  }
  function noise(at, level, decay, cutoff, attack = 0) {
    const fall = Math.exp(-1 / (decay * rate))
    const begin = Math.round(rate * at)
    let grain = 0
    for (let i = begin; i < data.length && level > 0.0001; i++) {
      grain += cutoff * (air[i % air.length] - grain)
      data[i] += grain * level * (attack ? unit((i - begin) / (rate * attack)) : 1)
      level *= fall
    }
  }
  function tone(at, hz, level, decay, bend = 0) {
    const angle = (2 * Math.PI * hz) / rate
    const fall = Math.exp(-1 / (decay * rate))
    for (let i = Math.round(rate * at), j = 0; i < data.length && level > 0.0001; i++, j++) {
      data[i] += level * sin(j * angle * (1 + (bend * j) / rate))
      level *= fall
    }
  }

  // A low impact common to large props, distinct from the brittle attack.
  start('thump', 0.41)
  layer(0, ski.rubber, 0.81)
  tone(0.005, 91, 0.48, 0.065, -0.97)
  noise(0, 0.95, 0.038, 0.26)

  start('wood', 0.63)
  layer(0, bank.thump, 0.72)
  layer(0.004, ski.wood, 0.78)
  for (let i = 0; i < 12; i++) {
    const at = 0.0027 * i * i
    noise(at, 0.78 - i * 0.049, i < 3 ? 0.008 : 0.004, 0.86)
    layer(at, ski.wood, 0.38 - 0.02 * i, 1.59 + 0.63 * sin(17 * i))
  }
  layer(0.154, ski.wood, 0.44, 0.67)

  start('logpile', 0.93)
  layer(0, bank.wood, 0.84, 0.81)
  for (const t of [0.023, 0.104, 0.186, 0.29, 0.43, 0.61]) {
    layer(t, ski.wood, 0.85 - t, 0.84 + 0.19 * sin(63 * t))
    noise(t, 0.76 - t, 0.053, 0.14)
  }

  // Thin shards spray out immediately. Crockery falls in heavier pieces
  // with a second, shorter ring as each rebounds off the floorboards.
  for (const glass of [true, false]) {
    start(glass ? 'glass' : 'ceramic', 0.89)
    layer(0, ski.latch, 0.57)
    layer(0.008, ski.rubber, 0.44, glass ? 1.26 : 1.09)
    noise(0, 0.76, glass ? 0.054 : 0.032, 0.89)
    const count = glass ? 57 : 17
    for (let i = 0; i < count; i++) {
      const at = 0.58 * (i / count) ** 2 * (1 + 0.14 * sin(9 * i))
      const hz = (glass ? 2700 : 1280) * (1.2 + 0.56 * sin(73 * i) + 0.2 * sin(11 * i))
      const gain = (glass ? 0.107 : 0.186) * (1 - at)
      tone(at, hz, gain, 0.036)
      tone(at, hz * 1.72, gain * 0.62, 0.018)
      noise(at, gain * 2, 0.005, 0.86)
      if (!glass) tone(at + 0.075 + at * 0.1, hz, gain * 0.48, 0.019)
    }
  }
  start('metal', 0.92)
  layer(0, ski.metal, 1.2)
  layer(0.007, bank.thump, 0.44)
  tone(0, 388, 0.26, 0.138)
  tone(0, 1219, 0.17, 0.09)
  for (const at of [0.121, 0.23, 0.312, 0.375, 0.418, 0.444]) layer(at, ski.metal, 0.65 - at, 1.31 - at * 0.7)

  start('food', 0.51)
  layer(0, ski.rubber, 0.81)
  noise(0.005, 0.97, 0.037, 0.59)
  for (let i = 1; i <= 14; i++) {
    const at = 0.0016 * i * i
    tone(at, 182 + 115 * sin(i * 14), 0.31 - at * 0.68, 0.013, 27)
    noise(at, 0.32 - at * 0.6, 0.015, 0.41)
  }

  // The long table breaks in sections. Bake the rip of the joint, the
  // initial slap and the slower clatter into each spatial voice.
  start('banquet', 0.86)
  layer(0, bank.wood, 0.76, 0.88)
  layer(0.05, ski.wood, 0.69, 0.76)
  tone(0.013, 122, 0.41, 0.083, -1.25)
  for (let i = 0; i < 9; i++) noise(0.018 + 0.0019 * i * i, 0.71 - 0.056 * i, 0.009, 0.83)

  // Liquids separate into irregular droplets. The sauce boat has a
  // much lower, wetter tail than the fizz escaping from a broken glass.
  function splash(hz, level) {
    noise(0.012, level, 0.096, 0.36, 0.018)
    for (let i = 0; i < 18; i++) {
      const at = 0.029 + i * i * 0.00154
      const gain = level * (0.21 - i * 0.008)
      tone(at, hz * (1 + 0.51 * sin(51 * i)), gain, 0.014, 17)
      noise(at, gain * 1.45, 0.008, 0.64)
    }
  }
  start('saus', 0.76)
  layer(0, bank.ceramic, 0.47, 0.85)
  splash(203, 1.22)
  start('julglass', 0.67)
  tone(0, 1645, 0.33, 0.058)
  layer(0.012, bank.glass, 0.46, 1.12)
  noise(0.045, 0.23, 0.12, 0.98, 0.036)
  splash(547, 0.49)

  // Band-limited snow, then a relay clack and the collapsing CRT whine.
  start('snowTV', OFF_AT - STATIC_AT)
  noise(0, 0.68, 2.2, 0.83, 0.006)
  tone(0, 100, 0.085, 0.62)
  start('switchTV', 0.33)
  layer(0, ski.latch, 0.53, 0.79)
  tone(0, 153, 0.36, 0.055, -2)
  tone(0.013, 2830, 0.12, 0.055, -1.8)
  tone(0.079, 712, 0.09, 0.06, -0.96)

  // Hard screen crack, brief electrical sputter, then the console drops.
  start('television', 0.87)
  layer(0, bank.glass, 0.62, 0.72)
  tone(0.014, 928, 0.26, 0.042, -5)
  for (const at of [0.03, 0.067, 0.087]) noise(at, 0.78, 0.017, 0.94)
  layer(0.14, bank.wood, 0.79, 0.76)
  for (const kind of ['pakke', 'gaver']) {
    start(kind, 0.59)
    layer(0, bank.thump, 0.64, kind === 'gaver' ? 0.78 : 1.2)
    for (let i = 0; i < 19; i++) noise(0.014 * i, 0.57 - i * 0.024, 0.011, 0.78)
  }

  start('ribbe', 0.86)
  layer(0, bank.thump, 0.69, 0.93)
  layer(0.08, bank.ceramic, 0.43, 0.71)
  // Brittle crackling snaps first, followed by a rolling potato knock.
  for (let i = 0; i < 17; i++) {
    const at = i * 0.0035 + 0.00052 * i * i
    noise(at, 1.22 - 0.055 * i, 0.004, 0.95)
    tone(at, 1090 + 590 * sin(i * 14), 0.21 - 0.01 * i, 0.003)
  }
  splash(139, 0.89)
  for (const t of [0.23, 0.35, 0.425, 0.47]) layer(t, ski.rubber, 0.68 - t, 1.16 + t)

  start('julplate', 0.67)
  layer(0, bank.ceramic, 0.65, 1.12)
  layer(0.019, bank.food, 0.42, 1.05)
  for (const t of [0.069, 0.129, 0.18, 0.36]) {
    layer(t, ski.metal, 0.45 - t, 1.93 - t)
    tone(t, 2797, 0.12, 0.031)
  }
  start('jullys', 0.83)
  layer(0, ski.metal, 0.83)
  for (const [i, hz] of [880, 1318.5, 1760].entries()) {
    tone(i * 0.078, hz, 0.21, 0.135)
    tone(i * 0.078, hz * 2.41, 0.086, 0.093)
    noise(i * 0.078, 0.25, 0.012, 0.84)
  }

  start('fabric', 0.53)
  layer(0, bank.thump, 0.77)
  noise(0.009, 1.15, 0.076, 0.27, 0.023)
  for (let i = 0; i < 23; i++) noise(i * i * 0.00064, 0.24 - 0.008 * i, 0.013, 0.48)

  start('bell', 2.45)
  layer(0, bank.metal, 0.64)
  tone(0, 147, 0.34, 0.42)
  tone(0, 293.66, 0.42, 0.49)
  tone(0, 296, 0.16, 0.39)
  tone(0, 696, 0.23, 0.24)
  tone(0, 881, 0.19, 0.22)
  tone(0, 1326, 0.15, 0.2)
  tone(0, 2481, 0.11, 0.15)
  start('clock', 1.44)
  layer(0, bank.wood, 0.94, 0.77)
  layer(0.12, bank.bell, 0.61, 1.5)
  start('chandelier', 1.36)
  layer(0, bank.glass, 0.8, 0.77)
  layer(0.018, bank.metal, 0.87, 0.84)
  layer(0.24, bank.glass, 0.39, 1.23)

  // An open-string strum, sagging reeds and a radio losing its station.
  start('fiddle', 1)
  layer(0, bank.wood, 0.64, 1.41)
  for (const [i, hz] of [196, 294, 440, 659].entries()) {
    for (let n = 1; n <= 6; n++) tone(i * 0.031, hz * n, 0.35 / n, 0.16 / n, -0.23)
  }
  start('accordion', 0.95)
  layer(0, bank.metal, 0.52)
  noise(0, 0.9, 0.13, 0.31, 0.03)
  for (const hz of [294, 370, 440]) {
    tone(0.019, hz, 0.23, 0.19, -0.34)
    tone(0.019, hz + 4, 0.16, 0.19, -0.34)
    tone(0.019, hz * 3, 0.093, 0.13, -0.34)
  }
  start('radio', 0.68)
  layer(0, bank.wood, 0.73, 1.2)
  noise(0.032, 0.5, 0.087, 0.87)
  tone(0.045, 1230, 0.16, 0.06, -1.84)
  layer(0.24, ski.latch, 0.54)

  // The ski flexes off the lip, then the snow hiss drops away in flight.
  start('jump', 0.34)
  layer(0, ski.latch, 0.38, 0.86)
  layer(0, ski.rubber, 0.7, 1.28)
  noise(0.007, 1.35, 0.055, 0.41, 0.012)
  // A short low punch underneath the brittle material-specific sounds.
  start('crunch', 0.48)
  layer(0, bank.thump, 0.67)
  tone(0.008, 126, 0.42, 0.085, -1.52)
  noise(0.017, 1.37, 0.073, 0.093, 0.028)
  start('window', 1.41)
  noise(0, 1.29, 0.31, 0.094, 0.19)
  noise(0.16, 0.47, 0.22, 0.37, 0.16)
  noise(0.37, 0.64, 0.18, 0.077, 0.094)
  start('fire', 0.71)
  layer(0, bank.thump, 0.61, 0.79)
  noise(0, 1.92, 0.113, 0.13, 0.038)
  for (let i = 0; i < 29; i++) noise(0.001 * i + 0.00062 * i * i, 0.48 - 0.013 * i, 0.006, 0.8)

  // The mono ski rattles up the flue, then blows the cap off with a
  // low pop and a rising whistle. Leave a beat of quiet on the roof.
  start('flue', ROOF_CUT)
  for (const at of [0.11, 0.31, 0.45, 0.55, 0.62]) {
    layer(at, ski.metal, 0.62 - 0.35 * at, 0.55 + at * 1.53)
    layer(at + 0.023, ski.latch, 0.38, 0.7 + at)
  }
  start('launch', 0.84)
  layer(0, bank.thump, 0.79, 0.89)
  layer(0.017, ski.metal, 0.47, 0.82)
  tone(0, 147, 0.55, 0.082, -1.18)
  noise(0.012, 1.62, 0.126, 0.32, 0.023)
  tone(0.07, 294, 0.14, 0.127, 2.15)

  // Softly beating octaves above the game's D-major fiddle tune.
  start('aurora', 1.16)
  for (const hz of [293.66, 440, 587.33, 739.99]) {
    tone(0, hz, 0.19, 0.21)
    tone(0.013, hz * 2 + 2, 0.071, 0.16)
  }
  for (const [i, hz] of [1174.66, 1760, 2349.32, 2959.96].entries()) {
    tone(i * 0.058, hz, 0.15, 0.12)
    tone(i * 0.058 + 0.034, hz + 6, 0.052, 0.14)
  }

  // New Year fireworks, indoors. The lift charge thumps in the tube, a
  // shell bursts with a hard crack and a low boom, then the log walls ring
  // with a short slap-back and a dark reverberant tail.
  start('fwLaunch', 0.62)
  layer(0, bank.thump, 0.82, 1.32)
  tone(0, 74, 0.5, 0.05, -0.8)
  noise(0.004, 1.2, 0.018, 0.7)
  noise(0.02, 0.62, 0.21, 0.42, 0.06)
  start('fwWhistle', 1.5)
  layer(0, bank.thump, 0.5, 1.5)
  tone(0.02, 2350, 0.22, 1.1, -0.42)
  tone(0.02, 4700, 0.06, 0.6, -0.42)
  noise(0.02, 0.35, 0.9, 0.55, 0.1)
  start('fwBang', 2.2)
  noise(0, 2.4, 0.028, 0.96)
  noise(0, 1.6, 0.11, 0.22)
  tone(0, 52, 0.95, 0.24, -0.3)
  tone(0.004, 96, 0.5, 0.12, -0.6)
  for (const [at, level] of [
    [0.038, 0.55],
    [0.071, 0.4],
    [0.118, 0.26],
    [0.19, 0.16],
  ])
    noise(at, level, 0.03, 0.62)
  noise(0.05, 0.42, 0.62, 0.12, 0.04)
  start('fwCrackle', 1.4)
  for (let i = 0; i < 70; i++) {
    const at = 1.25 * ((i / 70) ** 0.8 + 0.006 * sin(i * 91))
    noise(at, 0.9 + 0.5 * sin(i * 37), 0.0024, 0.97)
    if (i % 5 === 0) noise(at, 0.3, 0.02, 0.3)
  }
  start('fwFountain', 4.4)
  noise(0, 0.5, 6, 0.75, 0.25)
  for (let i = 0; i < 90; i++) noise(0.15 + i * 0.045 + 0.02 * sin(i * 7), 0.32, 0.003, 0.95)

  bank.reward = ski.modes(0.58, [
    [587.33, 0.65, 0.085],
    [1174.66, 0.27, 0.067],
    [2719, 0.22, 0.027],
  ])
  return bank
}

// Web Audio and Three both look down -Z. Read the camera's world axes,
// including any banking and changes of viewpoint during a replay.
function place(node, x, y, z, t) {
  if (!node.positionX) return node.setPosition(x, y, z)
  node.positionX.setValueAtTime(x, t)
  node.positionY.setValueAtTime(y, t)
  node.positionZ.setValueAtTime(z, t)
}

function listen(ear, camera, t) {
  camera.updateWorldMatrix(true, false)
  const m = camera.matrixWorld.elements
  place(ear, m[12], m[13], m[14], t)
  if (!ear.forwardX) return ear.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6])
  ear.forwardX.setValueAtTime(-m[8], t)
  ear.forwardY.setValueAtTime(-m[9], t)
  ear.forwardZ.setValueAtTime(-m[10], t)
  ear.upX.setValueAtTime(m[4], t)
  ear.upY.setValueAtTime(m[5], t)
  ear.upZ.setValueAtTime(m[6], t)
}

function spatial(ctx, bus) {
  const p = ctx.createPanner()
  p.panningModel = 'HRTF'
  p.refDistance = 5
  p.rolloffFactor = 0.75
  p.connect(bus)
  return p
}

export function createAudio(programme) {
  const volume = unit((Number(storage.getItem('ride-volume') ?? 70) || 0) / 100)
  const level = (volume / 0.7) ** 2
  let muted = storage.getItem('sound') === 'off'
  let musicOn = storage.getItem('music') !== 'off'
  let ctx, master, bus, ski, bank, score, soundtrack, wind, hearth, counter
  let disposed = false,
    phase = 'ready',
    run,
    tick = 0,
    s = 0,
    landed = -1,
    chainAt = -HZ,
    crunchAt = -HZ,
    duckUntil = 0
  const cues = new Set()
  const pool = []

  function init() {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0
    bus = ctx.createGain()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -13
    comp.knee.value = 12
    comp.ratio.value = 5
    comp.release.value = 0.14
    bus
      .connect(filter(ctx, 'highpass', 38, -0.5))
      .connect(comp)
      .connect(master)
    const limit = ctx.createWaveShaper()
    limit.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = (i - 1024) / 1024
      return abs(x) <= 0.61 ? x : Math.sign(x) * (0.61 + 0.3 * Math.tanh((abs(x) - 0.61) / 0.3))
    })
    master.connect(limit).connect(ctx.destination)
    score = ctx.createGain()
    score.gain.value = 0
    score.connect(master)
    soundtrack = music(ctx, score)
    ski = createSkiMix(ctx, bus, comp)
    counter = scoreSound(ski, cue)
    bank = sounds(ctx, ski)
    wind = ski.bed(ski.air, 0.74)
    if (programme && ctx.createMediaElementSource) {
      const speaker = spatial(ctx, bus)
      place(speaker, TV.x, TV.y + 1.5, -TV.s, ctx.currentTime)
      const gain = ctx.createGain()
      gain.gain.value = 0.53
      ctx
        .createMediaElementSource(programme)
        .connect(filter(ctx, 'lowpass', 4600, -1))
        .connect(gain)
        .connect(speaker)
      programme.muted = false
    }
    const fire = spatial(ctx, bus)
    place(fire, 0, 0.72, -49, ctx.currentTime)
    hearth = ctx.createGain()
    hearth.gain.value = 0
    const embers = ctx.createBufferSource()
    embers.buffer = ski.snow
    embers.loop = true
    embers.playbackRate.value = 0.61
    embers
      .connect(filter(ctx, 'lowpass', 2600, -1))
      .connect(hearth)
      .connect(fire)
    embers.start()
    for (let i = 0; i < 8; i++) {
      const gain = ctx.createGain()
      const pan = spatial(ctx, bus)
      gain.connect(pan)
      pool.push({ gain, pan, src: null })
    }
  }

  function play(buffer, dest, pitch, delay = 0) {
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = pitch
    src.connect(dest)
    src.start(ctx.currentTime + delay)
    return src
  }

  // Centred player feedback has separate headroom, so a full debris pool
  // can never swallow a jump, landing or reward.
  function cue(buffer, gain, pitch = 1, delay = 0) {
    if (cues.size >= 12) return
    const amp = ctx.createGain()
    amp.gain.value = gain
    amp.connect(bus)
    const src = play(buffer, amp, pitch, delay)
    cues.add(src)
    src.onended = () => cues.delete(src)
  }

  function emit(e, sound, rate, gain, weight, t, pitch) {
    // Keep direct impacts and the bell over background clatter. After
    // the attack decays a slot can be reused for the next object.
    let slot,
      overlap = 0,
      weakest = weight
    for (const p of pool) {
      const strength = p.src ? p.weight / (1 + 64 * (t - p.at) ** 2) : 0
      if (p.src && t - p.at < 0.16) overlap++
      if (strength < weakest) {
        slot = p
        weakest = strength
      }
    }
    if (!slot) return
    slot.src?.stop()
    // Leave the first crack exposed. Lower subsequent voices before the
    // compressor so a whole table breaking up still has distinct attacks.
    slot.gain.gain.value = gain / Math.sqrt(1 + 0.55 * overlap)
    place(slot.pan, e.x, e.y, -e.s, t)
    slot.at = t
    slot.rate = rate
    slot.weight = weight
    slot.id = e.id
    const src = play(sound, slot.gain, rate * pitch)
    slot.src = src
    // Slow motion can start or end mid-fracture. The playback clock
    // determines when the voice is free, even after a rate change.
    src.onended = () => {
      if (slot.src === src) slot.src = null
    }
  }

  function hit(e, pitch, t) {
    const { material, kind, w, h, d } = OBJECTS[e.id]
    const bell = kind === 'bell'
    // Keep the centrepiece audible over a row of falling place settings.
    const featured = kind === 'ribbe' || kind === 'jullys' || kind === 'saus'
    const weight = bell ? 8 : e.charged ? 3 : e.source < 0 ? 2 : featured ? 1.35 : e.fall ? 0.48 : 1
    const sound = bank[kind] || bank[material] || bank.wood
    const size = unit((max(w, h, d) - 0.4) / 2)
    const rate = bell ? 1 : 1.12 - size * 0.31 + 0.135 * sin(e.id * 73)
    const force = 0.56 + 0.33 * unit(hypot(e.v, e.vx, e.vy) / 15)
    emit(
      e,
      sound,
      rate,
      force * (e.source < 0 || bell ? 1 : featured ? 0.78 : e.fall ? 0.43 : 0.64),
      weight,
      t,
      pitch,
    )
  }

  function followDebris(r, t, pitch) {
    for (const p of pool) {
      if (!p.src) continue
      p.src.playbackRate.setTargetAtTime(p.rate * pitch, t, 0.025)
      const piece = r.debris[p.id]
      if (piece) place(p.pan, piece.x, piece.y, -piece.s, t)
    }
  }

  function hush() {
    landed = -1
    counter?.reset()
    chainAt = crunchAt = -HZ
    duckUntil = 0
    if (!ctx) return
    for (const bed of ski.beds) bed(0)
    for (const src of cues) src.stop()
    cues.clear()
    for (const p of pool) {
      p.src?.stop()
      p.src = null
    }
    hearth.gain.setTargetAtTime(0, ctx.currentTime, 0.01)
  }

  function silent() {
    return muted || document.hidden || phase === 'paused'
  }

  function sync() {
    if (!ctx || disposed) return
    const off = silent()
    master.gain.setTargetAtTime(off ? 0 : 0.82, ctx.currentTime, 0.005)
    if (off) hush()
    else if (ctx.state !== 'running') ctx.resume().catch(() => {})
    if ((off || !musicOn) && run) soundtrack(run, ctx.currentTime, 'paused', 0)
  }
  document.addEventListener('visibilitychange', sync)

  function unlock() {
    if (disposed || muted || document.hidden || !window.AudioContext) return
    if (!ctx) init()
    sync()
  }

  function mute(value) {
    muted = value
    // The UI also applies saved settings during boot, before a gesture.
    sync()
  }

  function setMusic(value) {
    musicOn = value
    sync()
  }

  function impacts(r, pitch, t) {
    if (r.jumpAt > tick) {
      cue(bank.jump, 0.72, pitch)
      duckUntil = t + 0.19
    }
    if (r.landAt > tick && t - landed > 0.11) {
      landed = t
      cue(r.s >= 18 ? ski.wood : ski.rubber, 0.46 + 0.42 * r.shock, pitch * 0.86)
    }
    if (r.chimneyAt) {
      // Crossings in simulation time keep the launch and apex in sync
      // through slow motion. No delayed cues to survive a seek or pause.
      const crossed = (age) => tick < r.chimneyAt + age * HZ && r.tick >= r.chimneyAt + age * HZ
      if (r.chimneyAt > tick) {
        cue(bank.fire, 0.82, pitch)
        cue(bank.flue, 0.72, pitch)
      }
      if (crossed(ERUPT)) cue(bank.launch, 0.96, pitch)
      if (crossed(APEX - 0.95)) cue(bank.reward, 0.23, 1)
      if (crossed(APEX - 0.59)) cue(bank.reward, 0.24, 1.5)
      if (crossed(APEX - 0.32)) cue(bank.reward, 0.26, 1.68)
      if (crossed(APEX - 0.14)) cue(bank.reward, 0.27, 2)
      if (crossed(APEX)) cue(bank.aurora, 0.68)
      return
    }
    if (r.hearthAt > tick) cue(bank.fire, 0.82, pitch)
    if (r.fireworksAt) fireworks(r, pitch, t)
    // The nearest jamb whistles past the ear and recedes behind us.
    if (s < 18 && r.s >= 18)
      emit({ x: r.x < 0 ? -4.9 : 4.9, y: 2.5, s: 18 }, bank.window, 1, 0.66, 0.4, t, pitch)
    let scored = false,
      secondary = false,
      hard = r.wallAt > tick,
      chain = false
    for (let i = r.events.length - 1; i >= 0; i--) {
      const e = r.events[i]
      if (e.tick <= tick) break
      if (e.tick > r.tick) continue
      hit(e, pitch, t)
      if (e.source < 0) duckUntil = max(duckUntil, t + 0.14)
      if (e.charged) hard = true
      if (e.depth >= 2) chain = true
      scored = true
      if (e.source >= 0) secondary = true
    }
    // A pile-up can trigger dozens of events on one tick. Give only the
    // leading impact the bass accent, leaving the rest to the spatial pool.
    if (hard && r.tick - crunchAt > HZ * 0.24) {
      cue(bank.crunch, 0.64, pitch)
      duckUntil = t + 0.24
      crunchAt = r.tick
    } else if (chain && r.tick - chainAt > HZ * 0.37 && r.tick - crunchAt > HZ * 0.12) {
      cue(bank.thump, 0.52, pitch * 1.2)
      chainAt = r.tick
    }
    if (scored) counter.hit(t, r.combo, secondary)
  }

  // Every launch, burst and crackle crosses a fixed time after ignition,
  // so slow motion, replays and films stay in step with the visuals.
  function fireworks(r, pitch, t) {
    const e = ignition(r)
    if (!e) return
    const show = fireworksShow(e)
    const crossed = (age) => tick < r.fireworksAt + age * HZ && r.tick >= r.fireworksAt + age * HZ
    const [ox, oy, os] = show.origin
    const crate = { x: ox, y: oy, s: os, id: -1 }
    if (r.fireworksAt > tick) {
      cue(bank.fwFountain, 0.5, pitch)
      cue(bank.fire, 0.6, pitch * 0.8)
    }
    for (const shot of show.shots) {
      if (crossed(shot.at))
        emit(
          crate,
          shot.skitter ? bank.fwWhistle : bank.fwLaunch,
          1 + 0.08 * sin(shot.seed),
          0.7,
          3,
          t,
          pitch,
        )
      const b = shot.burst
      const burst = { x: b.x, y: b.y, s: b.s, id: -1 }
      if (crossed(shot.at + shot.fuse)) {
        emit(burst, bank.fwBang, 0.9 + 0.2 * shot.size, 1, 6, t, pitch)
        duckUntil = max(duckUntil, t + 0.3)
      }
      if (shot.type === 'crackle' && crossed(shot.at + shot.fuse + 0.4))
        emit(burst, bank.fwCrackle, 1, 0.6, 2, t, pitch)
    }
  }

  let signal = null
  function update(r, next, camera, dt = 0, rate = 1, cut = -1) {
    if (disposed) return
    const changed = next !== phase
    const ending = next === 'result' && phase === 'run'
    const restart = run !== r || tick > r.tick
    const seek = r.tick - (restart ? 0 : tick) > HZ / 4
    if (restart || seek || (changed && !ending)) hush()
    if (restart) tick = s = 0
    phase = next
    run = r
    if (changed) sync()
    const stage = signoffPhase(cut)
    if (!stage) signal = null
    // Pausing during the insert must not consume the pending impact.
    if (stage && silent()) return
    if (ctx && !silent()) {
      const t = ctx.currentTime
      if (camera) listen(ctx.listener, camera, t)
      if (stage) {
        if (!signal) {
          hush()
          score.gain.setTargetAtTime(0.04 * level * Number(musicOn && !r.events.length), t, 0.03)
          cue(ski.latch, 0.36, 1.3)
        }
        if (signal !== stage && stage === 'static') cue(bank.snowTV, 0.48)
        if (signal !== stage && stage === 'off') cue(bank.switchTV, 0.68)
        signal = stage
        // Defer the scored TV fracture until the action resumes.
        return
      }
      const replay = phase === 'replay'
      const moving = phase === 'run' || replay
      // Compress the pitch range so the low end stays audible at quarter
      // speed. The music keeps its beat but recedes under slowed impacts.
      const pitch = moving ? Math.sqrt(max(0.32, rate)) : 1
      if (moving || ending) {
        followDebris(r, t, pitch)
        if (!seek && r.tick > tick) impacts(r, pitch, t)
      }
      if (moving && !r.done) {
        const age = (r.tick - r.chimneyAt) / HZ
        const inside = r.chimneyAt && age >= ROOF_CUT ? 0 : unit((r.s - 16) / 4)
        const speed = hypot(r.v, r.vx, r.vy)
        const rush = unit((speed - 7) / 18)
        const lean = Math.tanh(r.vx / 7)
        ski.motion(
          landed,
          speed,
          1 - 0.46 * inside,
          0,
          0.74 * inside,
          lean,
          pitch,
          r.s,
          r.air,
          lean * 0.56,
          0.73,
          inside,
        )
        if (r.chimneyAt) {
          const suction = age < ROOF_CUT ? age / ROOF_CUT : 0
          const flight = age < ERUPT ? 0 : unit((APEX - age) / (APEX - ERUPT))
          const gust = suction + flight
          wind(0.021 + 0.58 * gust ** 2, (230 + 1320 * gust) * pitch, pitch, (flight - suction) * 0.44)
        } else {
          wind(
            (1 - inside) * (0.026 + 0.2 * rush ** 2),
            (230 + rush * 440 + 55 * sin(r.s * 0.3)) * pitch,
            (0.64 + rush * 0.61) * pitch,
            -0.37 * lean,
          )
        }
        hearth.gain.setTargetAtTime(inside * 0.67, t, 0.08)
      } else if (ending || (r.done && moving)) {
        for (const bed of ski.beds) bed(0)
        hearth.gain.setTargetAtTime(r.chimneyAt ? 0 : 0.34, t, 0.1)
        if (ending && !r.chimneyAt)
          [0.5, 0.75, 1, 1.26, 1.5, 2].forEach((note, i) => cue(bank.reward, 0.34, note, 0.072 * i))
      }
      // From the first breakage the crash carries the scene alone. The
      // music fades out over the impact and returns with the result.
      const crashing = moving && r.events.length > 0
      const duck = t < duckUntil || (moving && r.chimneyAt)
      const gain = musicOn && !crashing ? level * pitch * (duck ? 0.58 : 1) : 0
      score.gain.setTargetAtTime(gain, t, crashing ? 0.09 : duck ? 0.013 : 0.11)
      // Keep the sequencer running under the silent gain, so a pause in
      // the crash cannot leave the result music resuming mid-phrase.
      if (musicOn && level) soundtrack(r, t, phase, dt)
    }
    tick = r.tick
    s = r.s
  }

  function dispose() {
    if (disposed) return
    disposed = true
    document.removeEventListener('visibilitychange', sync)
    hush()
    if (ctx && run) soundtrack(run, ctx.currentTime, 'paused', 0)
    ctx?.close().catch(() => {})
  }
  return { unlock, mute, setMusic, update, dispose }
}
