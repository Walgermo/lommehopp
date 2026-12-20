import { language, t, translatePage } from '../i18n.js'
import words from './en.json' with { type: 'json' }
import { HZ, kickWindow } from './physics.js'
import { LENGTH, OBJECTS } from './layout.js'
import { OBJECTS as legacyObjects } from './legacy/layout.js'

const $ = (id) => document.getElementById(id)
const number = new Intl.NumberFormat(language).format
const callouts = {
  glass: 'Gjennom ruta!',
  cake: 'Kakefest!',
  table: 'Bordet er ryddet!',
  tower: 'Raset går!',
  bell: 'Full klaff!',
  rack: 'Skisalat!',
  snowman: 'Slaps!',
  crate: 'Plankehaug!',
  chair: 'Stolleken!',
  sled: 'Kanefart!',
  barrel: 'Tønnerull!',
  sign: 'Skiltet gikk!',
  log: 'Tømmerstokk!',
  cart: 'Bagasjekaos!',
  fish: 'Fiskesuppe!',
  support: 'Stolpen gikk!',
}

export const places = {
  creek: 'Juvet',
  cafe: 'Kafé Sol',
  mill: 'Sagbruket',
  hotel: 'Grand',
  bell: 'Bjella',
  pier: 'Brygga',
}
const forks = [[places.creek, places.cafe], [places.mill, places.hotel], [places.bell, places.pier], ['Brems i juvet!']]

// Give both choices before the last viable turn, even while tumbling.
// Leave the screen clear inside the buildings and across the finish.
function guide(r) {
  if (!r.banked && r.s >= 68 && r.s < 114 && r.x < -7) return forks[3]
  if (r.s < 79) return forks[0]
  if (r.s >= 129 && r.s < 216) return forks[1]
  if (r.s >= 254 && r.s < 329) return forks[2]
  return null
}

function describe(hit, legacy) {
  if (hit.bonus === 'brake') return 'Bremsebonus!'
  if (hit.bonus === 'route' || (legacy && hit.switchBonus)) return 'Linjeskift!'
  if (hit.charged) return 'Kraftspark!'
  if (hit.bonus === 'setup') return 'Treff på hoppet!'
  if (hit.secondary) return 'Kjedereaksjon!'
  const kind = (legacy ? legacyObjects : OBJECTS)[hit.id].kind
  return callouts[kind] ?? 'Krasj!'
}

function nextRunTip({ events, route }) {
  const [upper, lower, finish] = route
  if (upper === 'creek' && !events.some((hit) => hit.bonus === 'brake'))
    return 'Brems idet du treffer noe under brua for å få bonus.'
  if (!upper) return 'Sikt på hoppet til høyre og fly inn på Kafé Sol!'
  if (upper === 'creek' && lower !== 'hotel') return 'Bytt side på torget og treff bagasjevogna på Grand.'
  if (upper === 'cafe' && lower !== 'mill') return 'Bytt side på torget og treff tømmeret ved sagbruket.'
  if (!finish) return 'Sving til venstre mot bjella før mål.'
  if (!events.some((hit) => hit.charged))
    return lower === 'hotel' ? 'Gi bagasjevogna på Grand et spark!' : 'Treff stolpen ved sagbruket og løsne tømmeret!'
  return finish === 'bell'
    ? 'Ta til høyre før mål og send fiskekassene til sjøs!'
    : 'Sikt på bjella til venstre og treff den med ×4!'
}

// Keep the cause visible as its fragments land. Reconstruct from the
// event log on each new contact so reverse seeks give the same subtotal.
function showImpact(reward, r, lastCause) {
  const events = r.events
  let i = events.length - 1
  // Give a newly scored bonus half a second to read, even when the
  // next doorway or loose chair is just a few metres away.
  if (!r.legacy) {
    while (i > 0 && events[i].secondary) i--
    for (let j = i; j >= 0 && events[i].tick - events[j].tick < HZ * 0.5; j--) {
      if (events[j].bonus) {
        i = j
        break
      }
    }
  }
  const hit = events[i]
  const cause = hit.root ?? hit.id
  let count = 0,
    points = 0
  if (r.legacy) while (i > 0 && events[i - 1].tick === hit.tick) i--
  for (let j = i; j < events.length; j++) {
    const event = events[j]
    if (!r.legacy && event.root !== cause) continue
    points += event.points
    count++
  }
  write(reward.children[0], t(describe(hit, r.legacy)))
  write(reward.children[1], '+' + number(points))
  write(reward.children[2], count > 1 ? t('{0} treff', count) : '')
  if (cause !== lastCause) reward.dataset.pop = reward.dataset.pop === '1' ? '0' : '1'
  return cause
}

function write(node, value) {
  if (node.textContent !== value) node.textContent = value
}
function scale(node, ratio) {
  node.style.transform = 'scaleX(' + Math.min(1, Math.max(0, ratio)) + ')'
}

export function createHud() {
  translatePage(document, words)
  const buttons = [...document.querySelectorAll('[data-bit]')]
  const action = $('action')
  const special = document.querySelector('[data-bit="16"]')
  const reward = $('reward')
  const progress = $('route').firstElementChild
  const fork = $('fork')
  const signs = fork.querySelectorAll('b')
  let currentPhase, lastHit, lastCause, lastFork, lastMuted, music
  function update(r, phase, muted, musicOn = true) {
    if (lastMuted !== muted) {
      lastMuted = muted
      $('audio').querySelector('use').setAttribute('href', muted ? '#off' : '#on')
      $('audio').setAttribute('aria-pressed', String(!muted))
    }
    if (music !== musicOn) {
      music = musicOn
      $('music').setAttribute('aria-pressed', String(music))
    }
    if (currentPhase !== phase) {
      currentPhase = phase
      document.body.dataset.phase = phase
      lastHit = lastCause = lastFork = null
      fork.hidden = true
      if (phase === 'result') {
        $('total').textContent = number(r.score) + ' p'
        $('hits').textContent = r.hits
        $('secondary').textContent = r.secondary
        $('bestCombo').textContent = r.bestCombo
        $('tip').textContent = t(nextRunTip(r))
        $('verdict').textContent = r.route.map((zone) => t(places[zone] ?? 'Midten')).join('  ›  ')
        $('results').scrollTop = 0
      }
      if (phase === 'run') {
        $('shareStatus').textContent = ''
        $('status').textContent = ''
      }
    }
    if (phase !== 'run' && phase !== 'replay') return
    // Read the current frame so scrubbing a cup replay shows the mark
    // actually earned by this tick, never a finish value from the room.
    const leg = document.body.dataset.cupLeg
    write($('score'), leg === '1' ? t('{0} treff', r.bestCombo) : leg === '2' ? r.precision + '%' : number(r.score) + ' p')
    write($('multiplier'), '×' + number(r.multiplier))
    write($('series'), t('{0} på rad', r.combo))
    scale($('chain'), r.chain)
    scale(progress, r.s / LENGTH)
    const hit = r.events.at(-1)
    const visible = !!hit && r.tick - hit.tick < HZ * 0.76
    if (reward.hidden === visible) reward.hidden = !visible
    if (visible && lastHit !== hit) {
      lastCause = showImpact(reward, r, lastCause)
      lastHit = hit
    }
    if (phase === 'replay') return
    const turn = guide(r)
    if (turn !== lastFork) {
      lastFork = turn
      fork.hidden = !turn
      if (turn) {
        fork.classList.toggle('brake', turn.length === 1)
        write(signs[0], t(turn[0]))
        write(signs[1], leg === '2' && turn === forks[2] ? t('Kjelken') : turn[1] ? t(turn[1]) : '')
      }
    }
    const boost = kickWindow(r)
    const hot = boost && r.kick >= 1
    const command = t(boost ? (hot ? 'Spark!' : 'Lader') : 'Hopp')
    for (const pad of [action, special]) {
      write(pad.children[1], command)
      scale(pad.lastElementChild, r.kick)
      pad.classList.toggle('hot', hot)
    }
  }
  function held(mask) {
    for (const button of buttons) button.classList.toggle('held', !!(mask & Number(button.dataset.bit)))
  }
  return { update, held }
}
