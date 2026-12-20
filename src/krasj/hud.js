import { language, t, translatePage } from '../i18n.js'
import words from './en.json' with { type: 'json' }
import { HZ, kickWindow } from './physics.js'
import { LENGTH, OBJECTS } from './layout.js'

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
  sled: 'Kanefart!',
  barrel: 'Tønnerull!',
  sign: 'Skiltet gikk!',
}

function describe(hit) {
  if (hit.switchBonus) return 'Linjeskift!'
  if (hit.charged) return 'Kraftspark!'
  if (hit.secondary) return 'Kjedereaksjon!'
  return callouts[OBJECTS[hit.id].kind] ?? 'Krasj!'
}

function nextRunTip(events) {
  if (!events.some(hit => hit.switchBonus)) return 'Bytt spor midt i serien for å få bonus!'
  if (!events.some(hit => hit.charged)) return 'Spark rett før et treff for 50 % ekstra!'
  const bell = events.find(hit => OBJECTS[hit.id].kind === 'bell')
  if (bell?.multiplier === 4) return 'Full uttelling på bjella! ×4'
  if (!bell) return 'Sikt på bjella midt på torget til slutt!'
  return 'Prøv å treffe bjella med firedoble poeng!'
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
  let currentPhase, lastHit, lastMuted, music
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
      lastHit = null
      if (phase === 'result') {
        $('total').textContent = number(r.score) + ' p'
        $('hits').textContent = r.hits
        $('secondary').textContent = r.secondary
        $('bestCombo').textContent = r.bestCombo
        $('tip').textContent = t(nextRunTip(r.events))
        $('verdict').textContent = t('Krasj i Fjellvik')
        $('results').scrollTop = 0
      }
      if (phase === 'run') {
        $('shareStatus').textContent = ''
        $('status').textContent = ''
      }
    }
    if (phase !== 'run' && phase !== 'replay') return
    write($('score'), number(r.score) + ' p')
    write($('multiplier'), '×' + number(r.multiplier))
    write($('series'), t('{0} på rad', r.combo))
    scale($('chain'), r.chain)
    scale(progress, r.s / LENGTH)
    const hit = r.events.at(-1)
    const visible = !!hit && r.tick - hit.tick < HZ * 0.76
    if (reward.hidden === visible) reward.hidden = !visible
    if (visible && lastHit !== hit.tick) {
      lastHit = hit.tick
      // Group simultaneous breaks and keep the strongest cause on screen.
      let points = 0, winner = hit
      for (let i = r.events.length - 1; i >= 0 && r.events[i].tick === hit.tick; i--) {
        const event = r.events[i]
        points += event.points
        if (event.points > winner.points) winner = event
      }
      write(reward.firstElementChild, t(describe(winner)))
      write(reward.lastElementChild, '+' + number(points))
      reward.dataset.pop = reward.dataset.pop === '1' ? '0' : '1'
    }
    if (phase === 'replay') return
    const boost = kickWindow(r)
    const hot = boost && r.kick >= 1
    const command = t(boost ? hot ? 'Spark!' : 'Lader' : 'Hopp')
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
