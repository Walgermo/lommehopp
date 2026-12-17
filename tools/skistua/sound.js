// Short, overlapping bands of filtered noise with no pitched oscillators.
export function samples(rate) {
  const bank = {}
  let seed = 18517
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1
  const coeff = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate)
  // Each layer: offset, rise and decay in ms, low/high edges in Hz, level.
  function cue(name, peak, ...layers) {
    const ms = rate / 1000
    const length = Math.ceil(ms * Math.max(...layers.map(([start, rise, decay]) => start + rise + 6 * decay)))
    const out = new Float32Array(length)
    for (const [start, rise, decay, lo, hi, level] of layers) {
      const a = coeff(hi),
        b = coeff(lo),
        c = coeff(75)
      const offset = Math.round(ms * start)
      const n = Math.min(length - offset, Math.ceil(ms * (rise + 6 * decay)))
      const layer = new Float32Array(n)
      const release = Math.exp(-1 / (ms * decay))
      let lp = 0,
        lp2 = 0,
        hp = 0,
        grain = 0,
        envelope = 1,
        max = 0
      for (let i = 0; i < n; i++) {
        lp += a * (noise() - lp)
        lp2 += a * (lp - lp2)
        hp += b * (lp2 - hp)
        grain += c * (noise() - grain)
        if (i > ms * rise) envelope *= release
        const attack = Math.min(1, i / (ms * rise))
        const v = (lp2 - hp) * (1 + 3 * grain) * attack * envelope * Math.min(1, (n - i - 1) / (ms * 4))
        layer[i] = v
        max = Math.max(max, Math.abs(v))
      }
      for (let i = 0; i < n; i++) out[offset + i] += layer[i] * (level / max)
    }
    let max = 0
    for (const v of out) max = Math.max(max, Math.abs(v))
    for (let i = 0; i < length; i++) out[i] *= peak / max
    bank[name] = out
  }
  // Felt pad, fingertip on wood, quiet ratchet and a rubberized clip.
  cue('felt', 0.51, [0, 3, 28, 60, 235, 1], [0, 1, 13, 230, 735, 0.5], [8, 8, 24, 600, 1400, 0.15])
  cue('wood', 0.38, [0, 1, 5, 650, 1800, 0.56], [1, 2, 15, 155, 520, 1], [12, 2, 7, 220, 700, 0.19])
  cue('ratchet', 0.29, [0, 1, 7, 245, 850, 1], [3, 1, 4, 680, 1700, 0.5])
  cue('clip', 0.39, [0, 1, 6, 510, 1700, 0.7], [6, 1, 12, 195, 700, 1], [19, 1, 5, 390, 1080, 0.3])
  // Two strokes of fabric, then the sound of setting a toy on a shelf.
  cue('cloth', 0.29, [0, 17, 20, 310, 1200, 0.85], [14, 21, 28, 870, 2350, 0.45], [47, 9, 26, 165, 820, 0.7])
  cue(
    'shelf',
    0.48,
    [0, 14, 24, 360, 1250, 0.35],
    [50, 1, 9, 460, 1630, 0.56],
    [51, 2, 23, 95, 375, 1],
    [96, 2, 12, 195, 690, 0.41],
  )
  cue('swatch', 0.27, [0, 1, 8, 260, 820, 1], [3, 3, 9, 710, 1960, 0.47])
  cue('switch', 0.4, [0, 1, 5, 490, 1550, 0.69], [23, 1, 6, 630, 1970, 0.62], [24, 1, 13, 215, 650, 1])
  cue(
    'snap',
    0.42,
    [0, 4, 12, 495, 1580, 0.55],
    [33, 0.8, 6, 680, 2200, 0.63],
    [34, 1.4, 16, 150, 575, 1],
    [46, 1, 6, 465, 1210, 0.28],
  )
  cue('slide', 0.3, [0, 13, 37, 135, 625, 0.62], [5, 29, 26, 605, 1660, 0.51], [56, 12, 21, 280, 1070, 0.73])
  return bank
}

export function benchSounds(button) {
  const music = document.getElementById('music')
  const dusk = document.getElementById('dusk')
  const panel = document.getElementById('studio')
  const bank = {}
  let ctx,
    master,
    bed,
    pauseTimer,
    last = -1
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
        for (const [key, pcm] of Object.entries(samples(ctx.sampleRate))) {
          const b = ctx.createBuffer(1, pcm.length, ctx.sampleRate)
          b.copyToChannel(pcm, 0)
          bank[key] = b
        }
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
  function play(name, volume = 1, pitch = 1, delay = 0) {
    if (!enabled || !ctx || document.hidden || !bank[name]) return
    const src = ctx.createBufferSource(),
      gain = ctx.createGain()
    src.buffer = bank[name]
    src.playbackRate.value = pitch
    gain.gain.value = volume
    src.connect(gain).connect(master)
    src.start(ctx.currentTime + delay)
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
    if (enabled) play('wood', 0.8)
  }
  music.onclick = () => {
    musicOn = !musicOn
    toggle('music', musicOn)
  }
  document.addEventListener('visibilitychange', sync)
  panel.addEventListener('pointerdown', unlock, { passive: true })
  panel.addEventListener('keydown', unlock)
  panel.addEventListener(
    'click',
    (event) => {
      const b = event.target.closest('button')
      if (!b || b === button || b === music || b.disabled) return
      unlock()
      if (!enabled || !ctx || b.matches(':is(#styles,#bodies,#colors,#tabs) button[aria-pressed=true]'))
        return
      const pitch = 0.96 + Math.random() * 0.08
      if (b.id === 'motor' || b.id === 'light') play('switch', 0.78, pitch)
      else if (b.id === 'mix') {
        play('slide', 0.58)
        play('cloth', 0.52, 1, 0.042)
        play('clip', 0.66, 1, 0.119)
      } else if (b.id === 'try') play('cloth', 0.68, pitch)
      else if (b.closest('#bodies')) {
        play('felt', 0.76, pitch)
        play('wood', 0.59, pitch, 0.046)
      } else if (b.closest('#styles')) {
        const part = document.getElementById('type').textContent
        if (part === 'Ski') {
          play('slide', 0.6, pitch)
          play('wood', 0.7, pitch, 0.085)
        } else if (part === 'Skisko' || part === 'Binding') play('snap', 0.82, pitch)
        else if (part === 'Drakt' || part === 'Hansker' || b.textContent.endsWith('lue'))
          play('cloth', 0.83, pitch)
        else play('clip', 0.78, pitch)
      } else if (b.closest('#colors')) play('swatch', 0.74, pitch)
      else if (!b.matches('#prev,#next,#keep,#slots button')) play('wood', 0.52, pitch)
    },
    true,
  )
  sync()
  return {
    save() {
      play('shelf', 0.92)
    },
    land(speed) {
      const v = Math.min(speed / 0.55, 1)
      if (v >= 0.09) play('felt', 0.75 * v, 0.91 + 0.24 * (1 - v))
    },
    detent() {
      if (!ctx || ctx.currentTime - last < 0.074) return
      last = ctx.currentTime
      play('ratchet', 0.27, 0.88 + Math.random() * 0.06)
    },
  }
}
