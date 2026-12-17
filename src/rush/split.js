import { playable, playableWardrobe } from '../wardrobe-play.js'
import { normalizeWardrobe } from '../wardrobe.js'
import { models } from '../models.js'
import { decimal, t } from '../i18n.js'
import { createRace, stepRace } from './race.js'
import { nickname } from '../nickname.js'

const codes = [
  [['KeyA'], ['KeyD'], ['KeyW'], ['KeyS'], ['Space']],
  [
    ['Numpad4', 'ArrowLeft'],
    ['Numpad6', 'ArrowRight'],
    ['Numpad8', 'ArrowUp'],
    ['Numpad2', 'ArrowDown'],
    ['Numpad0', 'NumpadEnter', 'Enter'],
  ],
]
const bindings = new Set(codes.flat(2))
const seconds = (ms) => (ms / 1000).toFixed(3).replace('.', decimal) + ' s'

// Both players step on exactly the same simulation tick. Latch a short jump
// until that tick, even if its key is released before the next animation frame.
export function createSplit(course, players, round = 1) {
  const frame = { ...createRace(course, players), round, phase: 'countdown', players, remaining: 3 }
  const inputs = new Map(players.map((p) => [p.id, { steer: 0, tilt: 0, jump: false }]))
  const held = new Set()
  let countdown = 180,
    elapsed = 0,
    deadline = 120
  function key(code, down) {
    if (!bindings.has(code) || frame.phase === 'results') return false
    if (down && held.has(code)) return true
    if (down) held.add(code)
    else held.delete(code)
    codes.forEach(([left, right, up, back, jump], i) => {
      const input = inputs.get(players[i].id)
      const has = (keys) => Number(keys.some((k) => held.has(k)))
      input.steer = has(right) - has(left)
      input.tilt = has(back) - has(up)
      if (down && jump.includes(code) && frame.phase === 'race') input.jump = true
    })
    return true
  }
  function reset() {
    held.clear()
    for (const input of inputs.values()) Object.assign(input, { steer: 0, tilt: 0, jump: false })
  }
  function advance(dt) {
    if (frame.phase === 'results') {
      frame.time += dt
      return
    }
    elapsed += dt * 60
    while (elapsed >= 1) {
      elapsed--
      if (countdown) {
        if (--countdown) frame.remaining = countdown / 60
        else {
          frame.phase = 'race'
          frame.remaining = deadline
        }
        continue
      }
      stepRace(frame, inputs)
      for (const input of inputs.values()) input.jump = false
      const [a, b] = frame.riders
      deadline = Math.min(deadline, 20 + Math.min(a.finish ?? Infinity, b.finish ?? Infinity) / 1000)
      frame.remaining = Math.max(0, deadline - frame.time)
      if (!frame.remaining || (a.finish != null && b.finish != null)) {
        frame.phase = 'results'
        break
      }
    }
  }
  return { frame, advance, key, reset }
}

export function bindSplit({ view, sound, mode, raceCue, launchFrame, getCourse, getColor }) {
  const $ = (id) => document.getElementById(id)
  const panels = [$('leftHud'), $('rightHud')]
  const fields = [$('leftName'), $('rightName')]
  let game,
    colors,
    round = 0
  const right = fields[1]
  let host, designs, guestLook
  const design = $('guestDesign')
  function setup(profile) {
    host = profile
    right.setCustomValidity('')
    right.value = ''
    right.placeholder = profile.name.toLowerCase() === t('Gjest').toLowerCase() ? t('Spiller 2') : t('Gjest')
    $('join').hidden = true
    $('splitSetup').hidden = false
    fields[0].value = profile.name
    const first = getColor()
    // Contrast with custom Skistua suits as well as the standard race colors.
    const warm = parseInt(first.slice(1, 3), 16) > parseInt(first.slice(5), 16)
    colors = [first, warm ? '#1260ea' : '#ed3019']
    designs = playableWardrobe().slots.map(slot => slot && normalizeWardrobe({ outfit: playable(slot) }))
    design.replaceChildren(new Option(t('Standard'), ''))
    designs.forEach((look, i) => {
      if (look) design.add(new Option((i + 1) + ' · ' + t(models[look.model][0]), String(i)))
    })
    $('guestSkier').hidden = design.length === 1
    const fallback = colors[1]
    design.onchange = () => {
      guestLook = designs[design.value]
      colors[1] = guestLook && guestLook.color !== first ? guestLook.color : fallback
      fields.forEach((field, i) => field.labels[0].style.setProperty('--dye', colors[i]))
    }
    design.onchange()
    $('splitStart').focus()
  }
  $('splitBack').onclick = () => {
    $('splitSetup').hidden = true
    $('join').hidden = false
    $('split').focus()
  }
  function start() {
    if (!host?.emailVerified) return
    // Guest names stay on this page. Only the host has a profile.
    const guest = nickname(right.value.trim() || right.placeholder)
    if (!guest || guest.toLowerCase() === host.name.toLowerCase()) {
      right.setCustomValidity(guest ? t('Velg et annet navn enn spiller 1.') : t('Velg et navn med bokstaver eller tall.'))
      right.reportValidity()
      return
    }
    const players = [host.name, guest].map((name, i) => ({
      id: i ? 'right' : 'left',
      name,
      color: colors[i],
      // Alternate the two starting lanes on rematches, but keep screen sides fixed.
      start: (i === round % 2 ? -1 : 1) / 8,
    }))
    game = createSplit(getCourse(), players, ++round)
    if (guestLook) game.frame.looks = { right: guestLook }
    mode('split')
    $('splitSetup').hidden = $('copyRoom').hidden = $('splitResults').hidden = true
    $('splitHud').hidden = $('restartSplit').hidden = false
    $('settings').querySelector('p b').textContent = t('Løpet er satt på pause for begge.')
    $('leave').textContent = t('Tilbake til Fjordrush')
    panels.forEach((panel, i) => panel.style.setProperty('--dye', colors[i]))
    sound.unlock()
  }
  $('splitSetup').onsubmit = (e) => {
    e.preventDefault()
    start()
  }
  right.oninput = () => right.setCustomValidity('')
  $('rematch').onclick = start
  $('restartSplit').onclick = () => {
    $('settings').close()
    start()
  }
  window.addEventListener('keydown', (e) => {
    if (!$('splitSetup').hidden && e.code === 'Escape') $('splitBack').click()
    if (!game || $('settings').open || e.metaKey || e.ctrlKey || e.altKey) return
    if (!e.repeat && game.key(e.code, true)) e.preventDefault()
    else if (e.repeat && bindings.has(e.code)) e.preventDefault()
  })
  window.addEventListener('keyup', (e) => game?.key(e.code, false))
  window.addEventListener('blur', () => game?.reset())
  document.addEventListener('visibilitychange', () => game?.reset())
  function results(order) {
    const [a, b] = order
    $('winner').textContent =
      a.finish == null ? t('Tiden er ute') : a.finish === b.finish ? t('Dødt løp!') : a.name + t(' vant!')
    $('standings').replaceChildren(
      ...order.map((r) => {
        const row = document.createElement('li')
        row.style.setProperty('--dye', r.color)
        const name = document.createElement('strong'),
          time = document.createElement('span')
        name.textContent = r.name
        time.textContent = r.finish == null ? t('Ikke i mål') : seconds(r.finish)
        row.append(name, time)
        return row
      }),
    )
    $('splitResults').hidden = false
    $('rematch').focus()
  }
  function draw(dt) {
    const { frame } = game
    const course = frame.course
    if (!$('settings').open) game.advance(dt)
    const [left, right] = frame.riders
    sound.update(
      frame,
      $('settings').open ? null : left.finish != null && right.finish == null ? right.id : left.id,
      course,
    )
    view.drawSplit(launchFrame(frame, frame.phase, frame.remaining))
    const countdown = frame.phase === 'countdown'
    const order = [...frame.riders].sort(
      (a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.s - a.s,
    )
    if (frame.phase === 'results') {
      if (!$('splitResults').hidden) return
      results(order)
    }
    panels.forEach((panel, i) => {
      const [name, cue, pace, progress] = panel.children
      const r = frame.riders[i]
      const rim = course.iceEdge(r.x)
      const place = order.indexOf(r) + 1
      name.textContent = (frame.phase === 'race' ? place + '. ' : '') + r.name
      cue.textContent = frame.phase === 'race' ? raceCue(frame, r, rim, place === 1, false) : ''
      pace.hidden = frame.phase === 'results'
      pace.textContent = countdown
        ? i
          ? t('4 / 6 · 8 / 2 · 0 eller piltaster + Enter')
          : t('A / D · W / S · Mellomrom')
        : r.finish != null
          ? seconds(r.finish)
          : Math.round(Math.hypot(r.v, r.vx, r.vy) * 3.6) +
            t(' km/t  ·  ') +
            Math.ceil(Math.max(0, rim - r.s)) +
            t(' m igjen')
      progress.style.width = (r.finish != null ? 100 : Math.min(99, (100 * r.s) / rim)) + '%'
    })
  }
  return {
    setup,
    get active() {
      return !!game
    },
    draw,
    pause() {
      game?.reset()
    },
  }
}
