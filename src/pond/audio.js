import { menuSounds } from '../menu-sound.js'
import { touchdown } from '../foley.js'
import { bubbles, waterContacts } from '../water-sound.js'
import { storage } from '../storage.js'
import { createSkiMix, filter } from '../ski-sound.js'
import { makeApplause } from '../park/crowd.js'
import { parkMusic } from '../park/music.js'
import { GATES, SAFE, forkBonus, gatesFor, targetGate } from './physics.js'
import { assets } from '../core/assets.js'

const { abs, hypot, min, max, random, sin, tanh } = Math
const clamp = (v) => max(0, min(1, v))

export function createAudio() {
  let ctx, master, bus, ski, water, wake, spray, foam, bell, applause, music
  let muted = storage.getItem('sound') === 'off'
  let musicOn = storage.getItem('music') !== 'off'
  let disposed = false
  let mode = 'ready',
    phase = 'snow',
    passed = 0,
    warning = false,
    tick = -1
  const voices = new Set()
  const samples = {}
  const loading = new AbortController()

  async function load(name, path) {
    try {
      const take = await assets.audio(path, ctx, { signal: loading.signal, priority: 'low' })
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
    removeMenu = menuSounds(ctx, bus, ski, () => silent())
    wake = ski.bed(ski.air, 0.82)
    spray = ski.bed(ski.snow, 0.7)
    foam = ski.bed(bubbles(ctx), -0.5, 'lowpass')
    water = waterContacts(ctx)
    bell = ski.chime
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
    music(!off && musicOn && mode !== 'feedback', mode === 'play' ? 'run' : mode)
    if (off) hush()
    else if (ctx.state !== 'running') ctx.resume().catch(() => {})
  }

  document.addEventListener('visibilitychange', sync)

  function unlock() {
    if (disposed || muted || document.hidden || !window.AudioContext) return
    if (!ctx) init()
    sync()
    return ctx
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
    const line = gatesFor(r.course)[index]
    const target = targetGate(line, r.crossings[index])
    const pan = 0.65 * tanh((target.x - r.x) / 3)
    strike(ski.air, 0.31, pan, 1, 0, [1610, 330, 0.24])
    strike(water.skim, 0.16, pan, 1.63, 0.022)
    if (!result.hit) {
      if (!replay && result.multiplier > 1) {
        strike(ski.wood, 0.18, pan, 1.08)
        strike(ski.wood, 0.14, pan, 0.76, 0.078)
      }
      return
    }
    const chain = (result.multiplier - 1) * 2
    const root = [523, 659, 784, 880, 1047][chain]
    if (!replay) {
      const notes = result.center ? [root, root * 1.5] : [root]
      if (forkBonus(r, index, target === line.bank, result.center)) notes.push(root * 2)
      chime(notes, pan, 0.024)
    }
    const level = 0.29 + chain * 0.095 + (result.center ? 0.18 : 0)
    cheer(level, r.v, r.x * 0.055)
  }

  function contact(r, replay) {
    const pan = tanh(r.vx / 8) * 0.45
    if (r.phase === 'water' || r.phase === 'splash') {
      const deep = r.phase === 'splash'
      const take = deep ? samples.plunge : samples.splash
      const speed = clamp(hypot(r.v, r.vx) / 22)
      const rate = (deep ? 0.78 : 0.99) + speed * 0.19
      const power = (deep ? 0.71 : 0.32) + speed * 0.33
      strike(deep ? water.plunge : water.skim, power * (take ? 0.58 : 1), pan, rate)
      if (take) strike(take, power * 0.83, pan, rate, 0.016)
    } else if (r.phase === 'exit') {
      touchdown(ski, (b, g, rate, side, t) => strike(b, g, side, rate, t), {
        force: 0.26 + 0.36 * clamp(r.v / 18),
        speed: r.v,
        lean: pan,
        deep: 0.29,
      })
      cheer(0.72 + (0.28 * r.hits) / GATES.length, r.v, r.x * 0.04)
    } else if (r.phase === 'finish' && !replay) {
      if (r.results.every((g) => g.center)) {
        chime([523, 659, 784, 1047, 1319, 1568, 2093])
        chime([392, 523, 659], 0, 0.34)
        return
      }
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
    const chop = 1 + (0.11 + r.danger * 0.34) * sin(3.8 * r.s)
    const edge = abs(lean)
    const rate = 0.58 + 0.57 * v
    wake((0.17 + 0.24 * load) * chop * v, 290 + 460 * v - 130 * r.danger, rate, lean * 0.24)
    spray((0.48 + edge * 1.25) * v * chop, 2490 + 1630 * v, rate, -lean * 0.77)
    foam((0.45 + edge * 0.59 + r.danger) * chop * v, 1340 + v * 2610, rate, -lean * 0.45)
  }

  function update(r, next) {
    if (disposed) return
    const moving = next === 'play' || next === 'replay'
    // Exiting a film swaps the rider for the saved result. Never synthesize
    // the remaining gates or a crash from that jump in simulation time.
    const ending = (next === 'result' || next === 'feedback') && mode === 'play'
    const replay = next === 'replay'
    if (next !== mode) {
      if (!moving && !ending && next !== 'pause') hush()
      mode = next
      sync()
    }
    if (!moving && !ending) return
    const water = r.phase === 'water' && !r.crash
    const risk = water && r.danger >= 0.6
    const warn = risk && !warning
    warning = risk || (warning && water && r.danger > 0.28)
    if (ctx && !silent()) {
      if (warn && !replay && moving) {
        const pan = tanh(r.roll * 3.4) * 0.42
        if (r.trim < r.target) strike(water.skim, 0.43, pan, 1.38)
        else strike(ski.contacts.flex, 0.38, pan, 0.82)
        strike(ski.air, 0.37, pan, 1, 0.018, [910, 220, 0.24])
      }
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

  function seek(start) {
    if (disposed) return
    hush()
    warning = start?.danger >= 0.6
    passed = start?.results.length ?? 0
    tick = start?.tick ?? -1
    phase = start?.phase ?? 'snow'
  }

  function reset(start) {
    if (disposed) return
    seek(start)
    mode = 'ready'
    sync()
  }

  let removeMenu
  function dispose() {
    removeMenu?.()
    if (disposed) return
    disposed = true
    document.removeEventListener('visibilitychange', sync)
    loading.abort()
    hush()
    music?.(false)
    ctx?.close().catch(() => {})
  }

  return { unlock, update, seek, reset, dispose, setMuted, setMusic }
}
