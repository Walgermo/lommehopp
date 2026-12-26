// Groups of spectators behind each landing. The same reaction times and
// cadences drive the mittens and the sound, independent of render rate.
export const stands = [74, 183, 307]

export function intensity(result) {
  if (!result?.points || result.crash) return 0
  const spins = result.turns ?? Math.abs(result.spins)
  const turns = Math.abs(result.flips) + spins
  const combined = result.flips && spins ? 0.11 : 0
  const clean = result.quality === 'Perfekt' ? 0.18 : result.quality === 'Stødig' ? 0.09 : 0
  return Math.min(
    1,
    0.2 +
      (turns - 1) * 0.14 +
      combined +
      clean +
      (result.multiplier - 1) * 0.15 +
      (result.variety ? 0.08 : 0),
  )
}

export const fans = Array.from({ length: 38 }, (_, i) => ({
  // Spread the most enthusiastic fans along the whole runout.
  threshold: ((i * 23) % 38) / 38,
  offset: Math.floor(i / 4) * 4.62 + (i % 4) * 0.84,
  delay: 0.14 + ((i * 17) % 29) * 0.003,
  period: 0.235 + ((i * 7) % 19) * 0.006,
}))

// One impulse travelling along the rail. Use the same delay for sound and pose.
export function reactionDelay(fan, impact) {
  return fan.delay + Math.min(0.36, Math.abs(fan.offset - impact) * 0.011)
}

export function clapCount(fan, level) {
  return fan.threshold < level ? 2 + Math.floor(5 * level - fan.threshold * 2) : 0
}

// Short palm impact plus two lighter finger contacts. Precompute a few
// timbres at a fixed rate, then mix a whole stand into one stereo voice.
export function makeApplause(ctx) {
  const rate = 24000
  const claps = Array.from({ length: 8 }, () => {
    const samples = new Float32Array(rate * 0.115)
    const center = 710 + Math.random() * 1160
    const c = 2 * Math.cos((2 * Math.PI * center) / rate) * 0.879
    for (const [start, amp, decay] of [
      [0, 0.8, 0.008],
      [0.002 + Math.random() * 0.003, 0.94, 0.008],
      [0.008, 0.53, 0.014],
      [0.027, 0.24, 0.018],
    ]) {
      let low = 0,
        last = 0,
        prev = 0,
        gain = amp
      const fall = Math.exp(-1 / (decay * rate))
      for (let i = Math.floor(start * rate); i < samples.length; i++) {
        const hiss = 2 * Math.random() - 1
        low += 0.47 * (hiss - low)
        const next = low + c * last - 0.879 ** 2 * prev
        samples[i] += (0.36 * (next - prev) + 0.11 * (hiss - low)) * gain
        prev = last
        last = next
        gain *= fall
      }
    }
    return samples
  })
  return (level, position, velocity) => {
    const buffer = ctx.createBuffer(2, Math.ceil(rate * 2.7), rate)
    const left = buffer.getChannelData(0),
      right = buffer.getChannelData(1)
    for (const [i, fan] of fans.entries()) {
      const count = clapCount(fan, level)
      for (let beat = 0; beat < count; beat++) {
        const t = reactionDelay(fan, position) + beat * fan.period
        const offset = Math.round(rate * t)
        // The listener travels along the fence. Emphasise nearby claps,
        // shifting each spectator across the stereo field as we pass.
        const distance = fan.offset - position - velocity * t
        const pan = 0.5 + 0.4 * Math.tanh(distance / 8)
        const volume =
          ((0.26 + 0.32 * Math.random()) * (1 - (0.55 * beat) / count)) / (1 + (distance / 8.5) ** 2)
        const clap = claps[(i + beat) % claps.length]
        const dull = 0.48 * Math.min(1, Math.abs(distance) / 14)
        for (let j = 0; j < clap.length; j++) {
          // High frequencies disappear first as the listener draws away.
          const sample = volume * (clap[j] + dull * ((clap[j - 1] || 0) - clap[j]))
          left[offset + j] += sample * (1 - pan)
          right[offset + j] += sample * pan
        }
      }
    }
    return buffer
  }
}
