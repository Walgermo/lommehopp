// Short bands of filtered noise and damped handle resonances.
export function samples(rate) {
  const bank = {}
  let seed = 89101
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1
  const coeff = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate)
  // Each layer: offset, rise and decay in ms, low/high edges in Hz, level.
  function cue(name, peak, ...layers) {
    const ms = rate / 1000
    const length = Math.ceil(ms * Math.max(...layers.map(([start, rise, decay]) => start + rise + 6 * decay)))
    const out = new Float32Array(length)
    for (const [start, rise, decay, lo, hi, level] of layers) {
      const a = coeff(hi * 0.83),
        b = coeff(lo * 0.91),
        c = coeff(110)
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
        const v = (lp2 - hp) * (1 + 2.1 * grain) * attack * envelope * Math.min(1, (n - i - 1) / (ms * 4))
        layer[i] = v
        max = Math.max(max, Math.abs(v))
      }
      for (let i = 0; i < n; i++) out[offset + i] += layer[i] * (level / max)
    }
    // A broad body resonance for solid parts. Keep the fabric and felt
    // dry, with a second softer rub underneath the main gesture.
    const body = { wood: 391, ratchet: 805, clip: 633, shelf: 214, switch: 859, snap: 472 }[name]
    if (body) {
      const offset = Math.round(ms * ({ shelf: 52, snap: 34, switch: 23 }[name] || 1))
      const step = (2 * Math.PI * body) / rate
      const fall = Math.exp(-body / (rate * 8))
      for (let i = offset, g = 0.34; i < length; i++, g *= fall) {
        const phase = step * (i - offset)
        out[i] += g * (Math.sin(phase) + 0.36 * Math.sin(phase * 2.73))
      }
    } else {
      const offset = Math.round(ms * 13)
      for (let i = length - 1; i >= offset; i--)
        out[i] += 0.23 * out[i - offset] * Math.min(1, (length - i) / offset)
    }
    let max = 0
    for (const v of out) max = Math.max(max, Math.abs(v))
    for (let i = 0; i < length; i++)
      out[i] *= ((peak * 0.86) / max) * Math.min(1, (length - 1 - i) / (ms * 3))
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

// Use the host mixer so workshop effects follow the game's mute switch.
export function benchEffects(panel, output) {
  let bank,
    last = -Infinity
  function play(name, volume = 1, pitch = 1, delay = 0) {
    const bus = output()
    if (!bus || document.hidden) return
    const ctx = bus.context
    if (!bank) {
      bank = {}
      for (const [key, pcm] of Object.entries(samples(ctx.sampleRate))) {
        const b = ctx.createBuffer(1, pcm.length, ctx.sampleRate)
        b.copyToChannel(pcm, 0)
        bank[key] = b
      }
    }
    const src = ctx.createBufferSource(),
      gain = ctx.createGain()
    src.buffer = bank[name]
    src.playbackRate.value = pitch
    gain.gain.value = volume
    src.connect(gain).connect(bus)
    src.start(ctx.currentTime + delay)
  }
  panel.addEventListener(
    'click',
    (event) => {
      const b = event.target.closest('button')
      if (!b || b.id === 'audio' || b.id === 'music' || b.disabled) return
      if (b.matches(':is(#styles,#bodies,#colors,#tabs) button[aria-pressed=true]')) return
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
        const part = panel.querySelector('#type').textContent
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
  return {
    click() {
      play('wood', 0.8)
    },
    enter() {
      play('slide', 0.42, 0.85)
      play('felt', 0.54, 0.92, 0.095)
    },
    save() {
      play('shelf', 0.92)
    },
    land(speed) {
      const v = Math.min(speed / 0.55, 1)
      if (v >= 0.09) play('felt', 0.75 * v, 0.91 + 0.24 * (1 - v))
    },
    detent() {
      const time = performance.now()
      if (time - last < 74) return
      last = time
      play('ratchet', 0.27, 0.88 + Math.random() * 0.06)
    },
  }
}
