import { storage } from './storage.js'
import { slideMusicLevel } from './sluff-sound.js'
import { clamp } from './physics.js'

const query = new URLSearchParams(location.search),
  route = location.pathname.split('/')[1]
const freeride =
  ['fri', 'tur'].includes(route) ||
  ((!route || route === 'index.html') && !query.has('hopp') && query.has('fri'))
export let music = freeride && storage.getItem('music') !== 'off'

let output, track, fader, duck
let level = 0.065,
  target = 1,
  paused = false,
  muted = false

// Connect once, downstream of the outdoor reflections but before the shared
// compressor, volume switch and movie recorder. Keep the playhead across runs.
export function scoreBus(compressor) {
  if (!freeride) return
  output = compressor
  muted = false
  playback()
}

function playback() {
  if (!output) return
  const ctx = output.context
  if (!music || muted || paused || document.hidden) {
    track?.pause()
    fader?.gain.setTargetAtTime(0, ctx.currentTime, 0.015)
    return
  }
  if (!track) {
    track = new Audio()
    track.loop = true
    fader = ctx.createGain()
    fader.gain.value = 0
    duck = ctx.createGain()
    duck.gain.value = target
    ctx.createMediaElementSource(track).connect(fader).connect(duck).connect(output)
    track.src = '/music/fjord-breakbeat.mp3'
  }
  // WebKit needs play() in the gesture itself, before awaiting resume().
  // If permission is denied, the next unlock can retry on this same element.
  if (track.paused) {
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    track.play().catch(() => {})
  }
  fader.gain.setTargetAtTime(level, ctx.currentTime, 0.22)
}

export function pauseMusic(value) {
  paused = value
  playback()
}
export function muteScore() {
  muted = true
  playback()
}

// At cruising speed this puts the -14.2 LUFS track about 5 LU below the
// skis. Follow speed gently and leave room for the quieter wind in flight.
export function setScore(speed = 0, flying = false, amount = 1) {
  if (!freeride) return
  const next = amount * (0.08 + 0.1 * clamp((speed - 3) / 18)) * (flying ? 0.48 : 1)
  if (Math.abs(next - level) < 0.002) return
  level = next
  if (track && !track.paused) fader.gain.setTargetAtTime(level, fader.context.currentTime, 0.24)
}

// The avalanche has an independent envelope, including during slow motion.
export function duckScore(sides) {
  if (!freeride) return
  const next = slideMusicLevel(sides)
  if (next === target) return
  target = next
  if (!duck) return
  const gain = duck.gain
  gain.setTargetAtTime(next, duck.context.currentTime, next < gain.value ? 0.14 : 0.7)
}

export function toggleMusic() {
  if (!freeride) return
  music = !music
  storage.setItem('music', music ? 'on' : 'off')
  playback()
}

if (freeride) document.addEventListener('visibilitychange', playback)
