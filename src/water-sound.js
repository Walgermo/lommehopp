import { foley } from './foley.js'
const { random, sin } = Math

// Small air pockets ring as they collapse in the wake. Bake a stereo layer
// once, so a hard carve doesn't need a separate audio node for every drop.
export function bubbles(ctx) {
  const rate = 24000
  const loop = ctx.createBuffer(2, rate * 3, rate)
  // Every bubble sweeps through the same 22-cycle chirp. Resample one
  // envelope instead of taking a power and sine for every mixed sample.
  const size = 2048
  const chirp = Float32Array.from({ length: size + 1 }, (_, i) => {
    const age = i / size
    return (1 - age) ** 5 * sin(2 * Math.PI * 22 * age * (1 + age * 0.085))
  })
  for (let c = 0; c < 2; c++) {
    const samples = loop.getChannelData(c)
    for (let i = 0; i < 1200; i++) {
      const start = Math.floor(random() * samples.length)
      const hz = 3260 / (0.84 + 6.7 * random() ** 2)
      const step = (size * hz) / (22 * rate)
      const volume = 0.19 * random() ** 2
      for (let j = 0, t = 0; t < size; j++, t += step) {
        const k = Math.floor(t)
        samples[(start + j) % samples.length] += volume * (chirp[k] + (chirp[k + 1] - chirp[k]) * (t - k))
      }
    }
  }
  return loop
}

// The ski planes across the surface with a sharp fan of spray. A submerged
// body also leaves a cavity, followed by a second, hollow closing slap.
export function waterContacts(ctx) {
  const { start, noise, tone, finish } = foley(ctx)
  for (const deep of [false, true]) {
    start(deep ? 'plunge' : 'skim', deep ? 1.36 : 0.74)
    noise(0, 0.86, 0.048, 0.25, 0.003)
    noise(0.013, 0.83, deep ? 0.19 : 0.1, 0.44, 0.038, 960)
    if (deep) {
      tone(0.004, 117, 0.46, 0.074, -3)
      noise(0.062, 1.47, 0.25, 0.072, 0.084)
      tone(0.134, 144, 0.21, 0.063, 6)
    }
    for (let i = 1; i < 95; i++) {
      const t = (deep ? 1.12 : 0.6) * (i / 95) ** 1.41
      const radius = 1.1 + 4.4 * random() ** 2
      const gain = (1 - i / 95) * 0.13
      // Approximate bubble resonance in Hz for a radius in millimetres.
      tone(t, 3260 / radius, gain, 0.004 * radius, 4)
      noise(t, gain * 1.51, 0.007, 0.54)
    }
  }
  return finish()
}
