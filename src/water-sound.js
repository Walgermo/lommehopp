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
    return (1 - age) ** 5 * sin(2 * Math.PI * 22 * age * (1 + age * 0.16))
  })
  for (let c = 0; c < 2; c++) {
    const samples = loop.getChannelData(c)
    for (let i = 0; i < 1200; i++) {
      const start = Math.floor(random() * samples.length)
      const hz = 320 * 10 ** random()
      const step = (size * hz) / (22 * rate)
      const volume = 0.22 * random() ** 2
      for (let j = 0, t = 0; t < size; j++, t += step) {
        const k = Math.floor(t)
        samples[(start + j) % samples.length] += volume * (chirp[k] + (chirp[k + 1] - chirp[k]) * (t - k))
      }
    }
  }
  return loop
}
