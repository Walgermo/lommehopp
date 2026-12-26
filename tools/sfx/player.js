/* global versions, samples */
const $ = (id) => document.getElementById(id)
const runs = [
  [
    'ride',
    'Frikjøring',
    6,
    'Carve, lift, land, finish',
    'Follow the loaded edges into a jump. Hear the second award rise in pitch on landing.',
  ],
  [
    'ridge',
    'Fjellside',
    5.5,
    'Clock, ridge, landing',
    'The exposed wind builds over the ridge. Listen for the finish bell beyond the landing.',
  ],
  [
    'jump',
    'Hoppbakke',
    5.5,
    'Gate, flight, touchdown',
    'The gate drops away, the ski flexes at the lip and the air opens up.',
  ],
  [
    'rush',
    'Fjordrush',
    5.6,
    'Pass, jump, fjord finish',
    'A rival passes on the right. Land, cross the gate and skim into the fjord.',
  ],
  [
    'park',
    'Triksparken',
    5.3,
    'Takeoff, spin, applause',
    'Listen for a knee grab between rotations and a soft chime as the skis line up.',
  ],
  [
    'pond',
    'Vannsklie',
    4.8,
    'Skim, gate, plunge',
    'The first gate rings out. A missed gate ends the chain, then the ski dips and plunges.',
  ],
  [
    'hytta',
    'Hytta',
    3.8,
    'Table, plates, chandelier',
    'A table joint gives way, then plates, glass, gravy and the chandelier.',
  ],
  [
    'krasj',
    'Krasj',
    4.8,
    'Crate, glass, barrel, bell',
    'Follow a chain of breakages across the village to the final bell.',
  ],
]
const newCues = ['menu', 'spring', 'chain']
const cues = [
  [
    'landing',
    'Snow landing',
    1.4,
    'Snow',
    'Listen for the soft thump, the skis compressing and the powder drifting out to both sides.',
  ],
  [
    'rushLand',
    'Fjordrush landing',
    1.7,
    'Snow',
    'Compare the same jump onto powder, packed snow and ice at racing speed.',
  ],
  [
    'glide',
    'Loaded carve',
    2.8,
    'Snow',
    'As the skis roll onto edge, listen for the spray on the outside of the turn.',
  ],
  ['lip', 'Takeoff', 1, 'Snow', 'The binding unloads and the ski tail flicks a last sheet of crystals.'],
  ['braking', 'Brake and kick', 2.3, 'Snow', 'The edges dig in, the spring latches and the kick fires.'],
  [
    'slide',
    'Snow slide',
    3.1,
    'Snow',
    'A front of moving snow sweeps from the right to the left, past the listener.',
  ],
  [
    'snow',
    'Tumble',
    1.5,
    'Snow',
    'Body contact compresses the base. The binding releases and a loose ski rattles.',
  ],
  [
    'branch',
    'Spruce branch',
    1,
    'Contact',
    'Brush a branch at low intensity or snap it and shake the snow loose.',
  ],
  ['pine', 'Tree impact', 1, 'Contact', 'A hollow trunk impact with a separate binding release.'],
  ['stone', 'Rock graze', 0.8, 'Contact', 'A glancing steel edge skips over stone.'],
  ['rock', 'Rock impact', 0.9, 'Contact', 'A harder strike with a short metallic rebound.'],
  ['rail', 'Rail grind', 1.7, 'Contact', 'The ski lands on a rail and rattles across the joints.'],
  ['pass', 'Rival flyby', 1.7, 'Contact', 'A faster rider approaches on the right and overtakes.'],
  [
    'grab',
    'Knee grab',
    1.7,
    'Contact',
    'Listen for the glove on the ski, then the first landing alignment signal.',
  ],
  [
    'obstacles',
    'Buoy and spinner',
    1.7,
    'Contact',
    'A hollow rebound on the right and a rotating arm on the left.',
  ],
  ['skim', 'Water skim', 1.7, 'Water', 'Listen for the spray changing sides as the ski rolls.'],
  [
    'balance',
    'Losing balance',
    1.7,
    'Water',
    'The tip dips into the water, recovers and pitches up into a stall.',
  ],
  [
    'splash',
    'Water entry',
    1.7,
    'Water',
    'A broad surface slap followed by a hollow cavity closing and drops falling.',
  ],
  ['wood', 'Timber crate', 1, 'Objects', 'The panel flexes, breaks and scatters splinters.'],
  ['floor', 'Cabin floor', 2.3, 'Objects', 'Land on timber, slide across the boards and hit the wall.'],
  ['glass', 'Window glass', 1.3, 'Objects', 'A pane collapses into a widening scatter of light shards.'],
  ['ceramic', 'Dinner plate', 1.1, 'Objects', 'Heavier pieces bounce against the timber floor.'],
  ['metal', 'Cutlery', 1, 'Objects', 'A handle strikes first, followed by the short ringing tines.'],
  ['bell', 'Village bell', 2.7, 'Objects', 'A heavy clapper excites overlapping metal resonances.'],
  [
    'firework',
    'Hytta fireworks',
    6.6,
    'Objects',
    'Hear the lift charges, travelling whistles and the reflected bursts.',
  ],
  [
    'menu',
    'Menu controls',
    1.1,
    'Interface',
    'Open, toggle and return. These three controls were silent before.',
  ],
  ['bench', 'Skistua', 1.8, 'Interface', 'Slide in the tray, turn the toy and place it on the shelf.'],
  ['chain', 'Trick chain', 2.7, 'Interface', 'Five successive awards, followed by the fork bonus.'],
  ['spring', 'Gate and spring', 1.1, 'Interface', 'Two gate adjustments and the spring release at takeoff.'],
  ['start', 'Start clock', 2.2, 'Interface', 'Two countdown pulses, then the start signal and wooden gate.'],
  ['podium', 'First place', 1.6, 'Interface', 'The first-place reward, played on softly struck metal.'],
]
const catalog = [...runs, ...cues]
let choice = cues[0],
  mix = 1,
  surface = 0,
  ticket = 0,
  current,
  player,
  gain,
  start,
  decoded,
  frames,
  raf
let pending = Promise.resolve()
const cache = new Map()
const wave = $('wave')
const pen = wave.getContext('2d')
const clock = (t) => t.toFixed(1) + ' s'
function draw(elapsed = 0) {
  const w = Math.ceil(wave.clientWidth * 2)
  const h = Math.ceil(wave.clientHeight * 2)
  if (wave.width !== w || wave.height !== h) {
    wave.width = w
    wave.height = h
  } else pen.clearRect(0, 0, w, h)
  const x = (w * elapsed) / choice[2]
  pen.fillStyle = '#8da8b851'
  pen.fillRect(0, h / 2, w, 1)
  for (let i = 0; i < w; i += 6) {
    const a = frames ? 0.92 * Math.sqrt(frames[Math.floor((i * frames.length) / w)]) : 0
    const height = Math.max(3, h * a)
    pen.fillStyle = i < x ? '#ffc58e' : '#86e6d1'
    pen.fillRect(i, (h - height) / 2, 3, height)
  }
  if (elapsed) {
    pen.fillStyle = '#fff6dc'
    pen.fillRect(x, 0, 2, h)
  }
  $('time').textContent = elapsed.toFixed(1) + ' / ' + clock(choice[2])
}
function stop() {
  ticket++
  cancelAnimationFrame(raf)
  if (current) {
    current.onended = null
    const now = player.currentTime
    current.fade.gain.cancelScheduledValues(now)
    current.fade.gain.setTargetAtTime(0, now, 0.003)
    current.stop(now + 0.021)
    current = null
  }
  $('status').textContent = 'Ready'
  draw()
}
function volume() {
  $('vol').value = $('volume').value + '%'
  if (gain) gain.gain.setTargetAtTime(Number($('volume').value) / 100, player.currentTime, 0.009)
}
async function decode() {
  const data = {}
  const ctx = new OfflineAudioContext(2, 1, 48000)
  await Promise.all(
    Object.entries(samples).map(async ([key, bytes]) => {
      data[key] = await ctx.decodeAudioData(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)).buffer)
    }),
  )
  return data
}
async function render(id, duration, variation, intensity, snow) {
  const key = [id, variation, intensity, snow].join('/')
  if (cache.has(key)) return cache.get(key)
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * 48000), 48000)
  const engine = versions[variation](ctx, await (decoded ??= decode()), 4103)
  let timeout
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(Error('Offline audio timed out')), 6000)
  })
  const buffer = await Promise.race([engine.scene(ctx, id, intensity, snow), deadline]).finally(() =>
    clearTimeout(timeout),
  )
  const peaks = new Float32Array(640)
  for (let c = 0; c < 2; c++) {
    const x = buffer.getChannelData(c)
    for (let i = 0; i < x.length; i++) {
      const k = Math.floor((i * peaks.length) / x.length)
      peaks[k] = Math.max(peaks[k], Math.abs(x[i]))
    }
  }
  if (cache.size >= 6) cache.delete(cache.keys().next().value)
  const result = { buffer, peaks }
  cache.set(key, result)
  return result
}
function audition(play = true) {
  stop()
  const serial = ticket
  const [id, , duration] = choice
  const version = mix
  const snow = ['powder', 'snow', 'ice'][surface]
  const power = $('intensity').disabled ? 0.65 : Number($('intensity').value) / 100
  frames = null
  draw()
  if (play) {
    if (!player) {
      player = new AudioContext()
      gain = player.createGain()
      gain.gain.value = Number($('volume').value) / 100
      gain.connect(player.destination)
    }
    player.resume().catch(() => {
      if (serial === ticket) $('status').textContent = 'Tap play again'
    })
  }
  $('status').textContent = 'Rendering…'
  pending = pending
    .then(async () => {
      if (serial !== ticket) return
      const { buffer, peaks } = await render(id, duration, version, power, snow)
      if (serial !== ticket) return
      frames = peaks
      draw()
      $('status').textContent = 'Ready'
      if (!play) return
      const src = (current = player.createBufferSource())
      src.buffer = buffer
      src.fade = player.createGain()
      src.connect(src.fade).connect(gain)
      src.onended = () => {
        if (current === src) stop()
      }
      start = player.currentTime
      src.fade.gain.setValueAtTime(1, start + duration - 0.09)
      src.fade.gain.linearRampToValueAtTime(0, start + duration)
      src.start(start)
      $('status').textContent =
        newCues.includes(id) && !version ? 'Silent before' : version ? 'B · Playing' : 'A · Playing'
      function animate() {
        draw(Math.min(duration, player.currentTime - start))
        if (current === src) raf = requestAnimationFrame(animate)
      }
      animate()
    })
    .catch((error) => {
      console.error(error)
      if (serial === ticket) $('status').textContent = 'Playback failed'
    })
}
function pressed(button, value) {
  button.setAttribute('aria-pressed', String(value))
}
function select() {
  const [id, name, , group, copy] = choice
  const run = runs.includes(choice)
  $('mode').textContent = run ? 'Gameplay sequence' : group + ' / Single cue'
  $('title').textContent = name
  $('description').textContent = copy
  $('play').querySelector('span').textContent = run ? 'Play run' : 'Play cue'
  const material = [
    'landing',
    'rushLand',
    'glide',
    'ride',
    'ridge',
    'jump',
    'snow',
    'rush',
    'pass',
    'rail',
    'obstacles',
  ].includes(id)
  const fixed = group === 'Interface'
  Array.from($('mix').children).forEach((b, i) => pressed(b, i === mix))
  Array.from($('surface').children).forEach((b, i) => {
    pressed(b, material && i === surface)
    b.disabled = !material
  })
  $('intensity').disabled = fixed
  $('power').value = fixed ? 'Fixed' : $('intensity').value + '%'
  $('hint').textContent = fixed
    ? 'Fixed timing and force.'
    : material
      ? 'Changes speed and contact force.'
      : 'Uses the material in this scene.'
  document.querySelectorAll('[data-id]').forEach((b) => pressed(b, b.dataset.id === id))
}
function button(text, onClick) {
  const b = document.createElement('button')
  b.innerHTML = text
  b.onclick = onClick
  return b
}
function list(key, entries) {
  $(key).replaceChildren(
    ...entries.map((entry) => {
      const [id, name, t, group] = entry
      const number = (catalog.indexOf(entry) + 1).toString().padStart(2, '0')
      const b = button(
        '<b>' +
          number +
          '</b><span>' +
          name +
          (key === 'runs' ? '<small>' + group + '</small>' : '') +
          '</span><small>' +
          clock(t) +
          '</small>',
        () => {
          choice = entry
          select()
          audition()
        },
      )
      b.dataset.id = id
      return b
    }),
  )
}
function filter(k) {
  const items = cues.filter((c) => k === 'All' || c[3] === k)
  $('count').textContent = items.length + ' cues'
  list('cues', items)
  Array.from($('filters').children).forEach((b) => pressed(b, b.textContent === k))
  select()
}
function compare(i) {
  mix = i
  select()
  audition()
}
Array.from($('surface').children).forEach(
  (b, i) =>
    (b.onclick = () => {
      surface = i
      select()
      audition()
    }),
)
Array.from($('mix').children).forEach((b, i) => (b.onclick = () => compare(i)))
for (const k of new Set(['All', ...cues.map((c) => c[3])])) $('filters').append(button(k, () => filter(k)))
$('volume').oninput = volume
$('intensity').oninput = select
$('intensity').onchange = () => audition()
$('play').onclick = () => audition()
$('stop').onclick = stop
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop()
})
window.addEventListener('resize', () => draw())
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Escape') stop()
  if (e.key.toLowerCase() === 'a') compare(0)
  if (e.key.toLowerCase() === 'b') compare(1)
  if (e.key === ' ' && !e.target.closest('button,input,summary')) {
    e.preventDefault()
    audition()
  }
})
list('runs', runs)
filter('All')
audition(false)
