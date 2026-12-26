// Bake once per listener. A 24 kHz mono source is sufficient for these short
// contacts. The stereo image comes from the individual objects at playback.
const { exp, min, max, PI, sin, sqrt, tanh } = Math
const unit = (x) => min(1, max(0, x))
const rate = 24000

export function foley(ctx) {
  const bank = {}
  let data,
    seed = 67513
  const random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  function start(key, seconds) {
    const b = ctx.createBuffer(1, Math.ceil(seconds * rate), rate)
    bank[key] = b
    data = b.getChannelData(0)
  }
  function layer(at, source, level, pitch = 1) {
    const src = source.getChannelData(0)
    const step = (pitch * source.sampleRate) / rate
    for (let i = Math.round(at * rate), j = 0; i < data.length && j < src.length - 1; i++, j += step) {
      const k = Math.floor(j)
      data[i] += level * (src[k] + (src[k + 1] - src[k]) * (j - k))
    }
  }
  // Each burst has its own noise and envelope. Coarse grains modulate
  // the pressure of the finer ones. Cutoff is a fraction of Nyquist.
  function noise(at, level, decay, cutoff, attack = 0.0005, low = 55) {
    const fall = exp(-1 / (decay * rate))
    const a = 1 - exp(-PI * cutoff),
      soften = min(1, a * 2.6),
      b = 1 - exp((-2 * PI * low) / rate)
    const rise = 1 / max(1, attack * rate)
    let lp = 0,
      smooth = 0,
      hp = 0,
      grain = 1
    for (let i = Math.round(at * rate), j = 0; i < data.length && level > 0.0001; i++, j++) {
      if (!(j % 86)) grain = 0.68 + 0.64 * random()
      lp += a * (2 * random() - 1 - lp)
      smooth += soften * (lp - smooth)
      hp += b * (smooth - hp)
      data[i] += (smooth - hp) * grain * level * min(1, j * rise)
      level *= fall
    }
  }
  // A flexing plate relaxes towards its resting frequency. Limit the bend
  // so a long decay never reverses the oscillator or folds past Nyquist.
  function tone(at, hz, level, decay, bend = 0) {
    const angle = (2 * PI * hz) / rate,
      fall = exp(-1 / (decay * rate))
    const drift = exp(-1 / (0.038 * rate))
    const target = min(0.89 * PI, angle * (1 + max(-0.48, min(0.62, 0.076 * bend))))
    let phase = 0,
      step = angle
    for (let i = Math.round(at * rate), j = 0; i < data.length && level > 0.0001; i++, j++) {
      data[i] += level * sin(phase) * min(1, j / 20)
      phase += step
      step = target + (step - target) * drift
      level *= fall
    }
  }
  function finish() {
    // Round overlapping fracture peaks and taper truncated tails.
    for (const b of Object.values(bank)) {
      const pcm = b.getChannelData(0)
      for (let i = 0; i < pcm.length; i++) {
        const x = pcm[i]
        pcm[i] = (x / sqrt(1 + 0.68 * x * x)) * min(1, (pcm.length - i - 1) / 200)
      }
    }
    return bank
  }
  return { bank, start, layer, noise, tone, finish }
}

export function skiContacts(ctx) {
  const { start, noise, tone, finish } = foley(ctx)
  // Compression of the snowpack precedes the bending of the two skis.
  // Leave some low mids for small speakers even on deep snow.
  start('pack', 0.38)
  noise(0, 1.57, 0.068, 0.026, 0.012)
  noise(0.008, 0.69, 0.068, 0.071, 0.018, 175)
  tone(0.003, 131, 0.67, 0.057, -5)
  tone(0.009, 207, 0.31, 0.036, -2.3)
  start('flex', 0.28)
  noise(0, 0.58, 0.024, 0.22, 0.003)
  for (const t of [0, 0.012]) {
    tone(t, 183 + t * 1600, 0.31, 0.038, -1.8)
    tone(t, 518 + t * 3100, 0.16, 0.019, -1.1)
    tone(t + 0.036, 237, 0.12, 0.032, 1.9)
  }
  start('crust', 0.24)
  for (let i = 0; i < 21; i++) {
    const t = i * i * 0.00042
    noise(t, 0.42 - i * 0.018, 0.006, 0.58, 0.0004, 850)
    if (i % 4 === 0) tone(t, 870 + 690 * sin(i * 5), 0.11, 0.011)
  }
  // Independent left and right plumes. The sheet leaves the ski first,
  // then larger clumps settle over a longer, darker tail.
  for (let side = 0; side < 2; side++) {
    start('plume' + side, 0.73)
    noise(0, 0.55, 0.104, 0.18, 0.047, 610)
    noise(0.016, 1.16, 0.143, 0.074, 0.071, 186)
    for (let i = 1; i < 43; i++) {
      const age = (i + 0.43 * sin(i * (3.2 + side))) / 43
      noise(0.058 + age ** 2 * 0.55, 0.18 * (1 - age), 0.008, 0.37 - age * 0.28, 0.002, 530)
    }
  }
  start('release', 0.42)
  noise(0, 1.02, 0.034, 0.32, 0.004, 550)
  tone(0.005, 192, 0.33, 0.032, 3.7)
  tone(0.011, 483, 0.15, 0.019, 2.5)
  noise(0.017, 1.15, 0.079, 0.083, 0.033, 175)
  return finish()
}

// All hosts supply their own play(buffer, level, pitch, pan, delay) so
// editing, replay cuts, muting and voice limits remain local to the mode.
export function touchdown(
  ski,
  play,
  { force, speed, load = 1, hard = 0, deep = 0, lean = 0, pitch = 1, deck = false, throwL = 0, throwR = 0 },
) {
  const e = unit(force)
  if (e < 0.045) return
  const v = unit(speed / 31),
    pan = 0.34 * tanh(lean * 1.4)
  const mass = sqrt(unit(load / 5))
  const hit = (0.13 + 0.87 * e ** 0.72) * (0.82 + 0.18 * mass)
  const ice = unit(hard),
    loose = unit(deep) * (1 - ice)
  const rate = pitch * (0.96 + Math.random() * 0.08)
  const f = ski.contacts
  play(
    deck ? ski.wood : f.pack,
    hit * (0.83 - 0.31 * ice),
    rate * (1.12 - 0.16 * e - 0.16 * loose + 0.2 * ice),
    pan,
    0,
  )
  play(f.flex, hit * (0.32 + 0.29 * mass), rate * (1.12 - 0.23 * mass), pan, 0.008 + loose * 0.019)
  if (deck) return
  if (ice > 0.08) play(ski.metal, 0.33 * ice * hit, rate * 1.19, pan, 0.004)
  play(f.crust, hit * (0.27 + ice * 0.47) * (1 - 0.83 * loose), rate * (0.82 + 0.31 * v), pan, 0.002)
  if (ice >= 0.95) return
  // Prefer the solver's ejected snow on each edge. Older replays only
  // contain tilt, so the same gesture still throws a smaller outside fan.
  const total = throwL + throwR
  const bias = total > 0.001 ? (0.7 * (throwL - throwR)) / total : pan
  const spray = hit * (0.27 + 0.48 * v) * (0.55 + 0.69 * loose + 0.25 * unit(12 * total)) * (1 - ice)
  for (const side of [-1, 1]) {
    const width = 0.28 + 0.35 * v
    play(
      side < 0 ? f.plume0 : f.plume1,
      spray * (1 - bias * side),
      rate * (1.02 + side * 0.066 - loose * 0.21 + v * 0.13),
      side * width + pan * 0.4,
      0.019 + 0.023 * loose + 0.008 * side,
    )
  }
}

// Loops and music have separate lifetimes. Cancel even future transients
// (gate rebounds, applause, podium notes) on pause, mute or a new run.
export function oneShots() {
  const active = new Map()
  return {
    track(source, gain) {
      active.set(source, gain.gain)
      source.onended = () => active.delete(source)
    },
    clear() {
      for (const [source, level] of active) {
        const t = source.context.currentTime
        if (level.cancelAndHoldAtTime) level.cancelAndHoldAtTime(t)
        else level.cancelScheduledValues(t)
        level.setTargetAtTime(0, t, 0.003)
        source.stop(t + 0.018)
      }
      active.clear()
    },
  }
}
