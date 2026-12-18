import { playable, playableWardrobe } from '../wardrobe-play.js'
import { normalizeWardrobe } from '../wardrobe.js'
import { models } from '../models.js'
import { decimal, t } from '../i18n.js'
import { METRE, KPH } from '../physics.js'
import { grindBonus } from './workbench.js'
import { createRace, stepRace } from './race.js'
import { createHighlights } from './highlights.js'
import { scoreTable } from './recap.js'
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
  const frame = { ...createRace(course, players), seed: course.seed, round, phase: 'countdown', players, remaining: 3 }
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

// Track the duel independently of each simulation. Screen sides and key bindings
// stay fixed, even when swapping start lanes or replaying an unfinished heat.
export function createDuel(course, players, target = 2) {
  let round = 0
  let game
  let wins = { left: 0, right: 0 }
  function start() {
    if (!game || game.frame.phase === 'results') round++
    if (wins.left === target || wins.right === target) wins = { left: 0, right: 0 }
    const racers = players.map((p, i) => ({ ...p, start: (i === round % 2 ? 1 : -1) / 8 }))
    game = createSplit(course, racers, round)
    return game
  }
  function score() {
    if (game?.frame.phase !== 'results') return
    if (game.result) return game.result
    const [a, b] = game.frame.riders
    const left = a.finish ?? Infinity
    const right = b.finish ?? Infinity
    const winner = left === right ? null : left < right ? a : b
    if (winner) wins[winner.id]++
    game.result = { winner, complete: !!winner && wins[winner.id] === target }
    return game.result
  }
  return {
    start,
    score,
    target,
    get wins() {
      return wins
    },
  }
}

export function bindSplit({ view, sound, mode, raceCue, launchFrame, recap, play, getCourse, getColor }) {
  const $ = (id) => document.getElementById(id)
  const panels = [$('leftHud'), $('rightHud')]
  const fields = [$('leftName'), $('rightName')]
  const highlights = createHighlights()
  let game, duel, colors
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
    if (!host?.name) return
    // Local split only needs a host name. Online Fjordrush still verifies email.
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
    }))
    duel = createDuel(getCourse(), players, $('bestOfThree').checked ? 2 : 1)
    nextRace()
  }
  function nextRace() {
    highlights.dispose()
    game = duel.start()
    if (guestLook) game.frame.looks = { right: guestLook }
    mode('split')
    $('splitSetup').hidden = $('copyRoom').hidden = $('splitResults').hidden = true
    $('splitHud').hidden = $('restartSplit').hidden = false
    $('settings').querySelector('p b').textContent = t('Løpet er satt på pause for begge.')
    $('leave').textContent = t('Tilbake til Fjordrush')
    panels.forEach((panel, i) => {
      panel.style.setProperty('--dye', colors[i])
      if (duel.target === 2) panel.firstElementChild.dataset.wins = duel.wins[game.frame.riders[i].id]
    })
    sound.unlock()
  }
  $('splitSetup').onsubmit = (e) => {
    e.preventDefault()
    start()
  }
  right.oninput = () => right.setCustomValidity('')
  $('rematch').onclick = nextRace
  $('restartSplit').onclick = () => {
    $('settings').close()
    nextRace()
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
    const { winner, complete } = duel.score()
    const series = duel.target === 2
    const { left, right } = duel.wins
    $('splitRound').hidden = !series
    $('splitRound').textContent = t('Best av tre') + t(' · Løp ') + (left + right + (winner ? 0 : 1))
    $('winner').textContent = !winner
      ? a.finish == null
        ? t('Tiden er ute')
        : t('Dødt løp!')
      : complete && series
        ? t('{0} vant duellen!', winner.name)
        : winner.name + t(' vant!')
    $('splitGap').hidden = !winner || b.finish == null
    if (!$('splitGap').hidden) {
      const gap = b.finish - a.finish
      $('splitGap').textContent = t('Seiersmargin · {0}', gap < 1 ? '< 0' + decimal + '001 s' : seconds(gap))
    }
    $('rematch').textContent = complete
      ? t('Revansj')
      : !winner
        ? t('Løp om igjen')
        : left === right
          ? t('Avgjørende løp')
          : t('Neste løp')
    $('restartSplit').hidden = true
    $('standings').replaceChildren(
      ...order.map((r) => {
        const row = document.createElement('li')
        row.style.setProperty('--dye', r.color)
        const name = document.createElement('strong'),
          time = document.createElement('span')
        name.textContent = r.name
        time.textContent = r.finish == null ? t('Ikke i mål') : seconds(r.finish)
        if (series) {
          const score = document.createElement('b')
          score.dataset.wins = duel.wins[r.id]
          score.setAttribute('aria-label', t('{0} av 2 seire', duel.wins[r.id]))
          score.setAttribute('role', 'img')
          row.append(score)
        }
        row.append(name, time)
        return row
      }),
    )
    const shots = highlights.pick(game.frame)
    const clip = shots.find(s => s.kind === 'finish') ?? shots[0]
    $('splitReplay').hidden = !clip
    $('splitReplay').onclick = () => play(clip)
    $('splitScores').replaceChildren(scoreTable(game.frame.riders))
    $('splitResults').hidden = false
    $('splitResults').scrollTop = 0
    $('rematch').focus({ preventScroll: true })
    recap.start(game.frame, shots)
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
    // Sample local poses at the room broadcast rate, including the last
    // tick via pick(). Keep the guest's clips in memory for this heat only.
    if (frame.phase === 'race' && frame.tick >= (game.nextSample ?? 0)) {
      highlights.record(frame)
      game.nextSample = frame.tick + 4
    }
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
      if (frame.phase === 'results' && duel.target === 2) name.dataset.wins = duel.wins[r.id]
      name.textContent = (frame.phase === 'race' ? place + '. ' : '') + r.name
      cue.classList.toggle('railBonus', frame.phase === 'race' && !!grindBonus(r, frame.time))
      cue.textContent = frame.phase === 'race' ? raceCue(frame, r, rim, place === 1, false) : ''
      pace.hidden = frame.phase === 'results'
      pace.textContent = countdown
        ? i
          ? t('4 / 6 · 8 / 2 · 0 eller piltaster + Enter')
          : t('A / D · W / S · Mellomrom')
        : r.finish != null
          ? seconds(r.finish)
          : Math.round(Math.hypot(r.v, r.vx, r.vy) * KPH) +
            t(' km/t  ·  ') +
            Math.ceil(Math.max(0, rim - r.s) * METRE) +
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
