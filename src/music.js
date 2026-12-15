import { storage } from './storage.js'
// Ryggvind. Decode once, keep both stems on the same sample clock between attempts.
import { slideMusicLevel } from './sluff-sound.js'
import { clamp } from './physics.js'
const query = new URLSearchParams(location.search),
  route = location.pathname.split('/')[1]
const freeride =
  ['fri', 'tur'].includes(route) ||
  ((!route || route === 'index.html') && !query.has('hopp') && query.has('fri'))
export let music = freeride && storage.getItem('music') !== 'off'
let loading,
  context,
  scoreGain,
  target = 1,
  faders,
  drive = 0,
  air = 0,
  amount = 0.55
function start() {
  if (!context || loading || !music) return
  loading = Promise.all(
    ['egga', 'puls'].map(async (name) => {
      const res = await fetch('/music/' + name + '.mp3')
      if (!res.ok) throw Error('Mangler lydspor')
      const decode = new OfflineAudioContext(2, 1, 32000)
      return decode.decodeAudioData(await res.arrayBuffer())
    }),
  )
    .then((buffers) => {
      const when = context.currentTime + 0.03
      faders = buffers.map((buffer) => {
        const source = context.createBufferSource(),
          gain = context.createGain()
        gain.gain.value = 0
        source.buffer = buffer
        source.loop = true
        source.loopEnd = Math.min(80, ...buffers.map((b) => b.duration))
        source.connect(gain).connect(scoreGain)
        source.start(when)
        return gain.gain
      })
      mix()
    })
    .catch(() => {
      loading = null
    })
}
function mix() {
  if (!faders) return
  const t = context.currentTime
  const gain = music && !document.hidden ? amount : 0
  faders[0].setTargetAtTime(gain * (0.29 + 0.08 * drive + 0.046 * air), t, gain ? 0.22 : 0.039)
  faders[1].setTargetAtTime(gain * 0.28 * drive * (1 - 0.74 * air), t, gain ? 0.145 : 0.039)
}
export function scoreBus(ctx, bus) {
  if (!freeride) return
  if (!scoreGain) {
    context = ctx
    scoreGain = ctx.createGain()
    scoreGain.connect(bus)
  }
  start()
}
// Preserve the speed/air mix and playback position of both stems. Audio
// clock smoothing continues across render frames, even in slow motion.
export function duckScore(sides) {
  if (!scoreGain) return
  const next = slideMusicLevel(sides)
  if (next === target) return
  target = next
  const gain = scoreGain.gain
  gain.setTargetAtTime(next, context.currentTime, next < gain.value ? 0.14 : 0.7)
}
export function setScore(speed = 0, flying = false, gain = 0.43) {
  const pulse = clamp((speed - 3) / 18),
    lift = Number(flying)
  if (Math.abs(pulse - drive) < 0.025 && lift === air && amount === gain) return
  drive = pulse
  air = lift
  amount = gain
  mix()
}
export function toggleMusic() {
  if (!freeride) return
  music = !music
  storage.setItem('music', music ? 'on' : 'off')
  start()
  mix()
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', mix)
