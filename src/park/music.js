import { storage } from '../storage.js'
import { assets } from '../core/assets.js'

// Start a few seconds before the drums open up on the first jump. Keep one
// stream running through the edit so cuts and slow motion never stretch a beat.
const entries = new Map([
  ['fjord-breakbeat', 33.3],
  ['fjord-ascent', 18.5],
  ['half-down-the-slope', 43.3],
  ['half-down-the-slope-2', 53.6],
])

export function parkMusic(ctx, master) {
  const selected = storage.getItem('ride-music')
  const song = entries.has(selected) ? selected : 'fjord-breakbeat'
  const volume = Math.max(0, Math.min(100, Number(storage.getItem('ride-volume') ?? 70) || 0))
  const level = 0.576 * (volume / 100) ** 2
  let track, fader
  return (enabled, phase) => {
    if (!enabled || !level || phase === 'pause') {
      track?.pause()
      return
    }
    if (!track) {
      track = new Audio()
      track.loop = true
      fader = ctx.createGain()
      fader.gain.value = 0
      ctx.createMediaElementSource(track).connect(fader).connect(master)
      track.src = assets.media('/music/' + song + '.mp3') + '#t=' + entries.get(song)
    }
    // Call play synchronously in the gesture that unlocked the context.
    if (track.paused) track.play().catch(() => {})
    const mix = phase === 'run' ? 1 : phase === 'replay' ? 1.14 : 0.47
    fader.gain.setTargetAtTime(level * mix, ctx.currentTime, 0.15)
  }
}
