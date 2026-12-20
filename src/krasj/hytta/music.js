// "Vaffelhalling", in D. Each line is a 2/4 bar with the two bass notes,
// a close pair for the offbeat and the fiddle part in sixteenths (0 ties).
const step = 60 / 124 / 4
const D = [38, 45, 57, 66]
const G = [43, 38, 59, 62]
const A = [45, 40, 61, 64]
const Bm = [47, 42, 62, 66]
const Em = [40, 47, 59, 67]
const tune = [
  [D, 74, 0, 69, 0, 74, 76, 78, 0],
  [D, 76, 78, 76, 74, 69, 0, 66, 0],
  [G, 67, 0, 71, 74, 76, 0, 74, 0],
  [A, 73, 0, 71, 0, 69, 0, 71, 73],
  [D, 74, 0, 69, 0, 74, 76, 78, 0],
  [Bm, 81, 0, 78, 0, 74, 0, 71, 0],
  [A, 73, 76, 74, 73, 69, 0, 73, 0],
  [D, 74, 0, 0, 0, 0, 0, 78, 79],

  [D, 81, 0, 78, 0, 74, 0, 78, 0],
  [G, 79, 78, 76, 74, 71, 0, 74, 0],
  [Em, 76, 0, 71, 0, 67, 0, 71, 74],
  [A, 73, 0, 69, 0, 76, 0, 78, 79],
  [D, 81, 0, 78, 0, 74, 0, 69, 0],
  [G, 71, 74, 79, 0, 78, 0, 74, 0],
  [A, 76, 0, 73, 0, 69, 71, 73, 76],
  [D, 74, 0, 0, 0, 0, 0, 69, 0],
]
const phrase = 8 * 8 // Eight bars of eight sixteenths
const loop = tune.length * 8 * 2 // Repeat with the plucked part out front

const { sin, exp, min } = Math

// Bake one short sample per instrument. The attack, pitch scoop and
// sympathetic overtones then move together as the sampler changes pitch.
function instruments(ctx) {
  const rate = 24000
  function sample(root, pan, length, wave) {
    const buffer = ctx.createBuffer(2, Math.ceil(length * rate), rate)
    const dry = new Float32Array(buffer.length)
    const omega = 2 * Math.PI * 440 * 2 ** ((root - 69) / 12)
    for (let i = 0; i < dry.length; i++) {
      const t = i / rate
      dry[i] = wave(omega * t, t)
    }
    // A narrow stage and two quiet early reflections. Bake these into
    // the samples so the game only needs a source and gain per note.
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch)
      const direct = Math.sqrt(0.5 + (ch ? pan : -pan) * 0.7)
      const near = ch ? 323 : 517
      const far = ch ? 971 : 769
      for (let i = 0; i < dry.length; i++) {
        const room = (i >= near ? dry[i - near] * 0.1 : 0) + (i >= far ? dry[i - far] * 0.061 : 0)
        data[i] = (dry[i] * direct + room) * min(1, (dry.length - i) / (rate * 0.025))
      }
    }
    return { root, buffer }
  }

  const bass = sample(38, 0, 0.85, (x, t) => {
    x -= 0.35 * exp(-90 * t)
    return (
      min(1, t * 220) *
      exp(-5 * t) *
      (sin(x) + 0.51 * sin(2 * x) + exp(-18 * t) * (0.4 * sin(3 * x) + 0.18 * sin(6.02 * x)))
    )
  })
  const string = sample(66, 0.23, 0.9, (x, t) => {
    const wire = sin(3.004 * x) + 0.64 * sin(5.016 * x) + 0.3 * sin(8.06 * x)
    return (
      min(1, 460 * t) *
      exp(-5 * t) *
      (sin(x) + 0.29 * sin(1.003 * x) + 0.4 * sin(2 * x) + 0.42 * exp(-17 * t) * wire)
    )
  })
  const fiddle = sample(74, -0.12, 0.79, (x, t) => {
    x += 1.25 * exp(-72 * t) + 0.42 * min(t * 6, 1) * sin(32 * t)
    const bow = 0.23 * sin(3 * x) + 0.14 * sin(5 * x) + 0.075 * sin(7 * x)
    return (1 - exp(-115 * t)) * exp(-1.4 * t) * (sin(x) + 0.38 * sin(2 * x) + (1 + 0.23 * sin(42 * t)) * bow)
  })
  const accordion = sample(62, 0.14, 0.4, (x, t) => {
    const reeds = 0.54 * sin(x) + 0.46 * sin(1.006 * x)
    return (1 - exp(-95 * t)) * (reeds + 0.32 * sin(2 * x) + 0.16 * sin(3.01 * x))
  })
  return { bass, string, fiddle, accordion }
}

export function music(ctx, destination) {
  const { bass, string, fiddle, accordion } = instruments(ctx)
  let phase,
    bus,
    next,
    lastRun,
    beat = 0,
    entry = 0

  function note(voice, key, at, level, duration) {
    const player = ctx.createBufferSource()
    player.buffer = voice.buffer
    player.playbackRate.value = 2 ** ((key - voice.root) / 12)
    const envelope = ctx.createGain()
    envelope.gain.value = level
    envelope.gain.setTargetAtTime(0, at + duration, 0.018)
    player.connect(envelope).connect(bus)
    player.start(at)
    player.stop(at + duration + 0.14)
  }

  function play(at, combo) {
    const index = Math.floor(beat / 8)
    const bar = tune[index % tune.length]
    const chord = bar[0]
    const i = beat % 8
    const moving = phase === 'run' || phase === 'replay'
    const answer = index >= tune.length
    // A slight lift into each offbeat keeps the dance from marching.
    if (i % 2) at += 0.012
    if (i === 0 || i === 4) note(bass, chord[i / 4], at, i ? 0.107 : 0.14, 0.35)
    if (i === 2 || i === 6) {
      note(string, chord[i === 2 ? 2 : 3], at, 0.081, 0.35)
      if (moving) {
        note(accordion, chord[3], at + 0.009, 0.044, 0.102)
        if (combo >= 3) note(accordion, chord[2], at, 0.038, 0.102)
      }
    }
    const key = bar[i + 1]
    if (!key || (!moving && i % 2)) return
    let length = 1
    while (i + length < 8 && !bar[i + 1 + length]) length++
    const bowed = moving && !answer
    const level = i % 2 ? 0.064 : i % 4 ? 0.087 : 0.101
    note(bowed ? fiddle : string, key, at, level, length * step - 0.043)
    if (moving && combo >= 6 && !(i % 2)) {
      note(bowed ? string : fiddle, key - 12, at + 0.013, 0.047, length * step - 0.07)
    }
  }

  // Schedule just ahead of the audio clock. Replays keep the same tempo
  // at any speed, and a long frame skips beats instead of stacking notes.
  return (run, time, state) => {
    const restart = state === 'run' && lastRun !== run
    if (state !== phase || restart) {
      if (bus) {
        bus.gain.setTargetAtTime(0, time, 0.012)
        bus = null
      }
      const resume = phase === 'paused' && !restart
      phase = state
      if (state === 'paused') return
      bus = ctx.createGain()
      bus.connect(destination)
      const moving = state === 'run' || state === 'replay'
      bus.gain.value = moving ? 0.89 : 0.46
      // Rotate phrases on quick retries. Leave room for the result chime.
      if (restart) {
        if (lastRun) entry = (entry + phrase) % loop
        lastRun = run
      }
      if (!resume) beat = moving ? entry : 0
      next = time + (state === 'result' ? 0.8 : 0.012)
    }
    if (state === 'paused') return
    if (next < time) {
      const missed = Math.ceil((time - next) / step)
      beat += missed
      next += missed * step
    }
    while (next < time + 0.16) {
      beat %= loop
      play(next, run.combo)
      beat++
      next += step
    }
  }
}
