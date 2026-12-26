// Keep these notes on the audio clock. A single simulation tick can send
// dozens of pieces flying, especially when the table gives way in Hytta.
const scale = [1, 1.125, 1.25, 1.5, 1.6875, 2]

export function scoreSound(ski, cue) {
  const click = ski.modes(0.125, [
    [581, 0.51, 0.028],
    [1180, 0.29, 0.014],
    [2852, 0.14, 0.006],
  ])
  const ring = ski.modes(0.36, [
    [775, 0.47, 0.081],
    [1558, 0.21, 0.038],
    [2310, 0.13, 0.012],
  ])
  let nextClick = 0,
    nextRing = 0
  return {
    reset() {
      nextClick = nextRing = 0
    },
    hit(time, combo, chain) {
      const note = scale[Math.min(scale.length - 1, Math.floor(Math.log2(Math.max(1, combo))))]
      if (time >= nextClick) {
        cue(click, 0.3, note)
        nextClick = time + 0.078
      }
      if (chain && time >= nextRing) {
        cue(ring, 0.23, note * 0.75, 0.022)
        cue(ring, 0.2, note, 0.089)
        nextRing = time + 0.38
      }
    },
  }
}
