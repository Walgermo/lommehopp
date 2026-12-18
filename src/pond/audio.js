import { storage } from '../storage.js'
import { createSkiMix, filter } from '../ski-sound.js'
import { makeApplause } from '../park/crowd.js'
import { parkMusic } from '../park/music.js'
import { GATES, SAFE } from './physics.js'

const { abs, hypot, min, max, random, sin, tanh } = Math
const clamp = (v) => max(0, min(1, v))

// Small air pockets ring as they collapse in the wake. Bake a stereo layer
// once, so a hard carve doesn't need a separate audio node for every drop.
function bubbles(ctx) {
  const rate = 24000
  const loop = ctx.createBuffer(2, rate * 3, rate)
  for (let c = 0; c < 2; c++) {
    const samples = loop.getChannelData(c)
    for (let i = 0; i < 1200; i++) {
      const start = Math.floor(random() * samples.length)
      const hz = 320 * 10 ** random()
      const pitch = (Math.PI * 2 * hz) / rate
      const length = Math.ceil((22 * rate) / hz)
      const volume = 0.22 * random() ** 2
      for (let j = 0; j < length; j++) {
        const age = j / length
        samples[(start + j) % samples.length] += volume * (1 - age) ** 5 * sin(pitch * j * (1 + age * 0.16))
      }
    }
  }
  return loop
}

export function createAudio() {
  let ctx, master, bus, ski, wake, spray, foam, bell, applause, music
  let muted = storage.getItem('sound') === 'off'
  let musicOn = storage.getItem('music') !== 'off'
  let disposed = false
  let mode = 'ready',
    phase = 'snow',
    passed = 0,
    tick = -1
  const voices = new Set()
  const samples = {}
  const loading = new AbortController()

  async function load(name, path) {
    try {
      const response = await fetch(path, { signal: loading.signal })
      if (!response.ok || disposed) return
      const take = await ctx.decodeAudioData(await response.arrayBuffer())
      if (disposed) return
      if (name === 'snow') ski.attachRecording(take)
      else samples[name] = take
    } catch {
      // The procedural snow and water layers work without the recordings.
    }
  }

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
      .connect(filter(ctx, 'highpass', 45, -0.5))
      .connect(comp)
      .connect(master)
    // The song bypasses the effects compressor. Catch the summed peaks when
    // drums, shore contact and applause arrive on the same beat.
    const ceiling = ctx.createWaveShaper()
    ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = (i - 1024) / 1024
      return abs(x) < 0.64 ? x : Math.sign(x) * (0.64 + 0.3 * tanh((abs(x) - 0.64) / 0.3))
    })
    master.connect(ceiling).connect(ctx.destination)
    music = parkMusic(ctx, master)
    applause = makeApplause(ctx)
    ski = createSkiMix(ctx, bus, comp)
    wake = ski.bed(ski.air, 0.82)
    spray = ski.bed(ski.snow, 0.7)
    foam = ski.bed(bubbles(ctx), -0.5, 'lowpass')
    bell = ski.modes(0.86, [
      [523, 0.74, 0.124],
      [1048, 0.24, 0.075],
      [1568, 0.12, 0.041],
      [2775, 0.17, 0.018],
    ])
    load('snow', '/voss.mp3')
    load('splash', '/fall/splash.mp3')
    load('plunge', '/fall/plunge.mp3')
  }

  function hush() {
    if (!ctx) return
    for (const bed of ski.beds) bed(0)
    for (const voice of voices) voice.stop(ctx.currentTime + 0.008)
    voices.clear()
  }

  function silent() {
    return muted || disposed || document.hidden || mode === 'pause'
  }

  function sync() {
    if (!ctx || disposed) return
    const off = silent()
    master.gain.setTargetAtTime(off ? 0 : 0.8, ctx.currentTime, off ? 0.004 : 0.018)
    music(!off && musicOn, mode === 'play' ? 'run' : mode)
    if (off) hush()
    else if (ctx.state !== 'running') ctx.resume().catch(() => {})
  }

  document.addEventListener('visibilitychange', sync)

  function unlock() {
    if (disposed || muted || document.hidden || !window.AudioContext) return
    if (!ctx) init()
    sync()
  }

  function setMuted(value) {
    muted = value
    sync()
  }

  function setMusic(value) {
    musicOn = value
    sync()
  }

  function strike(buffer, level, pan = 0, rate = 1, delay = 0, sweep) {
    const t = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    const side = ctx.createStereoPanner()
    src.buffer = buffer
    src.playbackRate.value = rate
    side.pan.value = pan
    gain.connect(side).connect(bus)
    if (sweep) {
      const [high, low, duration] = sweep
      const eq = filter(ctx, 'bandpass', high, 0.9)
      eq.frequency.setValueAtTime(high, t)
      eq.frequency.exponentialRampToValueAtTime(low, t + duration)
      src.connect(eq).connect(gain)
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(level, t + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
      src.start(t, random() * 1.6)
      src.stop(t + duration)
    } else {
      gain.gain.value = level
      src.connect(gain)
      src.start(t)
    }
    voices.add(src)
    src.onended = () => voices.delete(src)
  }

  function chime(notes, pan = 0, delay = 0) {
    notes.forEach((hz, i) => strike(bell, 0.18, pan, hz / 523, delay + i * 0.082))
  }

  function cheer(level, velocity, side) {
    strike(applause(level, 11, velocity), 0.44 + 0.24 * level, side)
  }

  function gate(r, index, replay) {
    const result = r.results[index]
    const pan = 0.65 * tanh((GATES[index].x - r.x) / 3)
    strike(ski.air, 0.28, pan, 1, 0, [1170, 255, 0.31])
    if (!result.hit) return
    const chain = (result.multiplier - 1) * 2
    const root = [523, 659, 784, 880, 1047][chain]
    if (!replay) chime(result.center ? [root, root * 1.5] : [root], pan, 0.024)
    const level = 0.29 + chain * 0.095 + (result.center ? 0.18 : 0)
    cheer(level, r.v, r.x * 0.055)
  }

  function contact(r, replay) {
    const pan = tanh(r.vx / 8) * 0.45
    if (r.phase === 'water' || r.phase === 'splash') {
      const deep = r.phase === 'splash'
      const take = deep ? samples.plunge : samples.splash
      if (take) strike(take, deep ? 0.92 : 0.78, pan, deep ? 0.94 : 1.21)
      strike(ski.rubber, deep ? 0.57 : 0.24, pan, deep ? 0.86 : 1.4)
      strike(ski.air, take ? 0.32 : 0.95, pan, 1, 0.02, [1480, 235, deep ? 1.2 : 0.49])
      strike(ski.air, 0.25, -pan, 1, 0.045, [4250, 1800, deep ? 1.1 : 0.45])
    } else if (r.phase === 'exit') {
      strike(ski.rubber, 0.42, pan)
      strike(ski.snow, 2.3, -pan, 1, 0.015, [3600, 710, 0.55])
      cheer(0.72 + (0.28 * r.hits) / GATES.length, r.v, r.x * 0.04)
    } else if (r.phase === 'finish' && !replay) {
      chime(r.hits === GATES.length ? [392, 523, 659, 784, 1047, 1568] : [523, 659, 784, 1047])
    }
  }

  function motion(r) {
    const water = r.phase === 'water'
    const lean = tanh(r.roll * 3.4)
    const speed = hypot(r.v, r.vy, r.vx)
    // Keep the helmet wind across the shoreline, lifting only the ski bases.
    ski.motion(-1, speed, 1, 0, 0, lean, 1, r.s, water)
    if (!water) return
    const v = clamp(speed / 21)
    const load = clamp(abs(r.trim - r.target) / SAFE)
    const chop = 1 + (0.06 + r.danger * 0.39) * sin(3.8 * r.s)
    const edge = abs(lean)
    const rate = 0.58 + 0.57 * v
    wake((0.14 + 0.18 * load) * chop, 420 + 550 * v, rate, lean * 0.24)
    spray((0.68 + edge * 1.1) * v * chop, 3250 + 2100 * v, rate, -lean * 0.77)
    foam((0.38 + edge * 0.36 + r.danger) * chop, 1550 + v * 2200, rate, -lean * 0.45)
  }

  function update(r, next) {
    if (disposed) return
    const moving = next === 'play' || next === 'replay'
    const ending = next === 'result' && (mode === 'play' || mode === 'replay')
    const replay = next === 'replay' || (ending && mode === 'replay')
    if (next !== mode) {
      mode = next
      sync()
    }
    if (!moving && !ending) return
    if (ctx && !silent()) {
      if (tick < 0 && !replay) strike(ski.latch, 0.4)
      if (r.results.length > passed) gate(r, r.results.length - 1, replay)
      if (r.phase !== phase) {
        for (const bed of ski.beds) bed(0)
        contact(r, replay)
      }
      if (moving && !r.done && !r.crash) motion(r)
      else if (ending) for (const bed of ski.beds) bed(0)
    }
    passed = r.results.length
    phase = r.phase
    tick = r.tick
  }

  function reset() {
    if (disposed) return
    hush()
    passed = 0
    tick = -1
    phase = 'snow'
    mode = 'ready'
    sync()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    document.removeEventListener('visibilitychange', sync)
    loading.abort()
    hush()
    music?.(false)
    ctx?.close().catch(() => {})
  }

  return { unlock, update, reset, dispose, setMuted, setMusic }
}
