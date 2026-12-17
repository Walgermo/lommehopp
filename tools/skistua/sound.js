import { benchEffects } from '../../src/skistua/sound.js'
export { samples } from '../../src/skistua/sound.js'

export function benchSounds(button) {
  const music = document.getElementById('music')
  const dusk = document.getElementById('dusk')
  const panel = document.getElementById('studio')
  let ctx,
    master,
    bed,
    pauseTimer
  function preference(key) {
    try {
      return (
        (localStorage.getItem('lommehopp-skistue-' + key) ??
          localStorage.getItem(key) ??
          localStorage.getItem('sound')) !== 'off'
      )
    } catch {
      return true
    }
  }
  let enabled = preference('sound'),
    musicOn = preference('music')
  function sync() {
    button.setAttribute('aria-pressed', enabled)
    button.title = enabled ? 'Slå av lydeffekter' : 'Slå på lydeffekter'
    music.setAttribute('aria-pressed', musicOn)
    music.title = musicOn ? 'Slå av Fjorden at Dusk' : 'Slå på Fjorden at Dusk'
    if (!ctx) return
    master.gain.setTargetAtTime(enabled && !document.hidden ? 0.64 : 0, ctx.currentTime, 0.006)
    clearTimeout(pauseTimer)
    if (document.hidden) dusk.pause()
    if (bed)
      bed.gain.setTargetAtTime(
        musicOn && !document.hidden ? 0.12 : 0,
        ctx.currentTime,
        musicOn ? 0.43 : 0.055,
      )
    if (!musicOn) pauseTimer = setTimeout(() => dusk.pause(), 280)
    else if (!document.hidden && dusk.paused && bed) dusk.play().catch(() => {})
  }
  function unlock(event) {
    if (document.hidden || (!enabled && !musicOn) || event?.target.closest('#audio,#music')) return
    if (!ctx) {
      try {
        ctx = new AudioContext({ latencyHint: 'interactive' })
        master = ctx.createGain()
        master.gain.value = enabled ? 0.64 : 0
        master.connect(ctx.destination)
      } catch {
        button.disabled = music.disabled = true
        return
      }
      try {
        const source = ctx.createMediaElementSource(dusk)
        bed = ctx.createGain()
        bed.gain.value = 0
        source.connect(bed).connect(ctx.destination)
        dusk.currentTime = 12.74
      } catch {
        music.disabled = true
        musicOn = false
      }
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    if (musicOn && dusk.paused) sync()
  }
  function toggle(key, on) {
    try {
      localStorage.setItem('lommehopp-skistue-' + key, on ? 'on' : 'off')
    } catch {}
    unlock()
    sync()
  }
  button.onclick = () => {
    enabled = !enabled
    toggle('sound', enabled)
    if (enabled) effects.click()
  }
  music.onclick = () => {
    musicOn = !musicOn
    toggle('music', musicOn)
  }
  document.addEventListener('visibilitychange', sync)
  panel.addEventListener('pointerdown', unlock, { passive: true })
  panel.addEventListener('keydown', unlock)
  const effects = benchEffects(panel, () => enabled && master)
  sync()
  return effects
}
