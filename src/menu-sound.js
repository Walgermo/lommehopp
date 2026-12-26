// Only discrete menu choices. Never sonify focus, hover, held gameplay
// controls, synthetic proxy clicks or Skistua's own workshop controls.
export function menuSounds(ctx, bus, ski, silent) {
  let next = -1
  function click(event) {
    if (!event.isTrusted || document.hidden || silent() || ctx.state !== 'running' || ctx.currentTime < next)
      return
    const b = event.target.closest?.('button, a')
    if (
      !b ||
      b.disabled ||
      b.closest('#collection, #studio') ||
      b.matches('#sound,#audio,#mute,#modeSound,[aria-disabled=true]')
    )
      return
    if (
      !b.matches('#welcome, #menuButton, [aria-haspopup=dialog], [data-mode-choice], dialog button, dialog a')
    )
      return
    const back = b.matches('.x, .dismiss, [id*=close i], [id*=back i]')
    const select = b.hasAttribute('aria-pressed')
    next = ctx.currentTime + 0.065
    menuCue(ctx, bus, ski, back ? 'back' : select ? 'toggle' : 'open')
  }
  document.addEventListener('click', click)
  return () => document.removeEventListener('click', click)
}

export function menuCue(ctx, bus, ski, kind) {
  const back = kind === 'back'
  const rate = (back ? 0.84 : 1.13) * (0.98 + 0.04 * Math.random())
  function tap(buffer, level, pitch, delay) {
    const voice = ctx.createBufferSource()
    const g = ctx.createGain()
    voice.buffer = buffer
    voice.playbackRate.value = rate * pitch
    g.gain.value = level
    voice.connect(g).connect(bus)
    voice.start(ctx.currentTime + delay)
  }
  tap(back ? ski.latch : ski.wood, 0.15, 1.32, 0)
  tap(back ? ski.wood : ski.latch, 0.12, kind === 'toggle' ? 1.37 : 0.96, kind === 'toggle' ? 0.033 : 0.014)
}
