import { language, decimal } from './i18n.js'
import { storage } from './storage.js'
import { todayOslo } from './habit.js'
import {
  crossing,
  dailyTrial,
  gates,
  medal,
  medalTimes,
  passed,
  readTrace,
  rock,
  trace,
  trialFrom,
  trialPath,
  trials,
} from './fjell-lines.js'
import { fjellMarkers } from './fjell-markers.js'
import { sectors, time } from './fjell-sectors.js'
import './fjell.css'

const text = (nb, en) => (language === 'nb' ? nb : en)
const $ = (id) => document.getElementById(id)
const names = {
  classic: text('Klassisk', 'Classic'),
  drop: text('Frislipp', 'Hands off'),
  gates: text('Slalåm', 'Slalom'),
  rock: text('Steinhopp', 'Rock hop'),
}
const hints = {
  classic: text('Sett rekord i Granskaret.', 'Race the clock in Granskaret.'),
  drop: text('Velg start og slipp. Ingen styring.', 'Pick your start. Steering and jumps are off.'),
  gates: text('Kjør mellom alle fire portene.', 'Pass through all four pairs of flags.'),
  rock: text('Hopp over den oransje streken ved 20 m.', 'Jump over the orange bar at 20 m.'),
}
const medals = ['', text('Bronse', 'Bronze'), text('Sølv', 'Silver'), text('Gull', 'Gold')]
const position = (start) => (start * 8).toFixed(2).replace('.', decimal) + ' cm'
const recordKey = (name) => 'fjell-v1-' + name

function panelControls({ event, place, ghost, recall }) {
  const dialog = document.createElement('dialog')
  dialog.className = 'fjell-panel'
  dialog.setAttribute('aria-labelledby', 'fjell-heading')
  dialog.innerHTML = `
    <button class="x" aria-label="${text('Lukk', 'Close')}">×</button>
    <h2 id="fjell-heading">Granskaret</h2>
    <label for="fjell-pos">${text('Startposisjon', 'Start position')} · Shift + ← →</label>
    <div class="fjell-controls">
      <button id="fjell-l">−${position(0.01)}</button>
      <output id="fjell-pos"></output>
      <button id="fjell-r">+${position(0.01)}</button>
    </div>
    <div class="fjell-controls">
      <button id="fjell-save">${text('Lagre start', 'Pin start')}</button>
      <button id="fjell-restore"></button>
    </div>
    <div class="fjell-controls">
      <button id="fjell-best"></button>
      <button id="fjell-ghost"></button>
    </div>
    <small id="fjell-unlock">${text('Sett ny rekord for å lagre sporet ditt.', 'Set a new best to save your line.')}</small>
    <button id="fjell-ok" class="primary">${text('Ferdig', 'Done')}</button>
    <div id="fjell-options"></div>`
  document.body.append(dialog)
  const slider = $('slider')
  let pin = storage.getItem('fjell-pin')
  const refresh = () => {
    $('fjell-pos').textContent = position(+slider.value)
    $('fjell-restore').disabled = pin == null || !Number.isFinite(+pin) || Math.abs(+pin) > 9
    $('fjell-restore').textContent = $('fjell-restore').disabled
      ? text('Ingen lagret', 'No pin')
      : '↩ ' + position(+pin)
    const pb = recall()
    $('fjell-unlock').hidden = !!pb
    $('fjell-best').disabled = $('fjell-ghost').disabled = !pb
    $('fjell-best').textContent = text('Rekord', 'Best') + (pb ? ' · ' + position(pb.start) : ' —')
    $('fjell-ghost').textContent =
      text('Skygge', 'Ghost') + ' · ' + (ghost.on ? text('På', 'On') : text('Av', 'Off'))
    $('fjell-ghost').setAttribute('aria-pressed', ghost.on)
  }
  function nudge(dir) {
    place(+slider.value + dir * 0.01)
    refresh()
  }
  $('fjell-l').onclick = () => nudge(-1)
  $('fjell-r').onclick = () => nudge(1)
  dialog.onkeydown = (e) => {
    if (e.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault()
      nudge(e.code === 'ArrowLeft' ? -1 : 1)
    }
  }
  $('fjell-save').onclick = () => {
    pin = slider.value
    storage.setItem('fjell-pin', pin)
    refresh()
  }
  $('fjell-restore').onclick = () => {
    place(+pin)
    refresh()
  }
  $('fjell-best').onclick = () => {
    place(recall().start)
    refresh()
  }
  $('fjell-ghost').onclick = () => {
    ghost.on = !ghost.on
    storage.setItem('fjell-ghost', ghost.on ? 'on' : 'off')
    refresh()
  }
  dialog.querySelector('.x').onclick = $('fjell-ok').onclick = () => dialog.close()
  const button = document.createElement('button')
  button.id = 'fjell-settings'
  button.setAttribute('aria-haspopup', 'dialog')
  const today = dailyTrial(todayOslo())
  button.textContent = event
    ? names[event] + ' · ' + text('Uten rangering', 'Unranked') + ' ›'
    : text('Finjuster', 'Fine tune') + ' · ' + text('I dag', 'Today') + ' ' + names[today] + ' ›'
  button.onclick = () => {
    refresh()
    const list = $('fjell-options')
    list.replaceChildren()
    for (const key of ['classic', today, ...trials.filter((k) => k !== today)]) {
      const link = document.createElement('a')
      link.href = (key === 'classic' ? '/' : trialPath(key, key === 'gates' ? 1 : 0)) + '#fortsett'
      if (key === (event || 'classic')) link.setAttribute('aria-current', 'page')
      const last = medals[+storage.getItem(recordKey(key) + '-medal')]
      const prefix = key === today ? text('I dag · ', 'Today · ') : ''
      const targets = medalTimes[key]
      link.innerHTML =
        '<b>' + prefix + names[key] + (last ? ' · ' + last : '') + '</b><span>' + hints[key] + '</span>'
      if (targets) {
        const limits = document.createElement('small')
        limits.textContent = medals[3] + ' ≤ ' + time(targets[0]) + ' · ' + medals[2] + ' ≤ ' + time(targets[1])
        link.append(limits)
      }
      list.append(link)
    }
    const note = document.createElement('small')
    note.textContent = text('Bare klassisk teller på topplisten.', 'Only Classic counts on the leaderboard.')
    list.append(note)
    dialog.showModal()
    dialog.scrollTop = 0
  }
  document.querySelector('.launch').prepend(button)
}

function invite(panel, url) {
  const btn = document.createElement('button')
  btn.className = 'fjell-invite'
  btn.textContent = text('Kopier utfordring', 'Copy challenge link')
  btn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url)
      btn.textContent = text('Kopiert', 'Copied')
    } catch {
      const field = document.createElement('input')
      field.readOnly = true
      field.value = url
      field.ariaLabel = text('Utfordring', 'Challenge link')
      btn.replaceWith(field)
      field.select()
    }
  }
  panel.append(btn)
}

export function setupFjell({ place, mount }) {
  const { event, start, target } = trialFrom(new URL(location.href))
  const key = recordKey(event || 'classic')
  let bestMs = +storage.getItem(event ? key + '-best' : 'granskaret-v2-best')
  let pb = readTrace(storage.getItem(key), bestMs)
  const ghost = { on: storage.getItem('fjell-ghost') === 'on' }
  let markers
  panelControls({ event, place, ghost, recall: () => pb })
  const panel = document.createElement('div')
  panel.id = 'fjell-summary'
  $('results').querySelector('.actions').before(panel)
  const hint = document.createElement('div')
  hint.id = 'fjell-live'
  hint.hidden = true
  $('hud').append(hint)
  const marks = event === 'gates' ? gates : event === 'rock' ? [rock] : []
  let next = 0,
    made = 0
  function showHint(value) {
    if (hint.textContent !== value) hint.textContent = value
  }
  if (event) {
    document.body.dataset.fjell = event
    const aim = document.createElement('small')
    aim.id = 'fjell-task'
    aim.textContent = hints[event] + (target ? ' ' + text('Slå ', 'Beat ') + time(target) : '')
    $('fjell-settings').after(aim)
    document.querySelector('.record label').textContent = names[event]
    // The generic best label is refreshed later by main. Keep it separate.
    const local = document.createElement('span')
    local.id = 'fjell-record'
    $('best').after(local)
    local.textContent = bestMs ? time(bestMs) : '—'
  }
  return {
    event,
    releaseOnly: event === 'drop',
    start,
    change(mode, replay) {
      if (mode === 'run') {
        next = made = 0
        if (marks.length || (ghost.on && pb)) markers ??= fjellMarkers(event, mount)
        showHint(event === 'drop' ? names.drop + ' · ' + position(+$('slider').value) : hints[event] || '')
      }
      markers?.state(mode === 'run')
      hint.hidden = mode !== 'run' || !event || replay
    },
    update(r, frames) {
      markers?.update(r, ghost.on ? pb : null)
      if (!marks.length) return
      while (next < marks.length && r.s >= marks[next].s) {
        if (passed(marks[next], crossing(frames, marks[next].s))) made++
        next++
      }
      if (event === 'gates') {
        const sign =
          next < marks.length
            ? Math.abs(marks[next].x - r.x) < marks[next].radius
              ? ' ↑'
              : marks[next].x > r.x
                ? ' →'
                : ' ←'
            : ''
        showHint(names.gates + ' · ' + made + '/4' + sign)
      } else if (next) showHint(made ? text('Over!', 'Clear!') : text('Bom', 'Miss'))
      else if (r.s >= 229 && r.s <= 240) showHint(text('Hopp nå!', 'Jump now!'))
      else showHint(text('Steinhopp', 'Rock hop') + ' · ' + Math.ceil((rock.s - r.s) * 0.08) + ' m')
    },
    finish({ start, frames, personal }) {
      panel.replaceChildren()
      const last = frames.at(-1)
      const run = trace(start, frames)
      const award = medal(event, frames)
      if (event) {
        const message = document.createElement('b')
        message.textContent =
          names[event] +
          ' · ' +
          (medals[award] ||
            (last.status === 'finished' ? text('Bom · prøv igjen', 'Miss · try again') : text('Brutt', 'DNF')))
        if (award && target)
          message.textContent +=
            ' · ' +
            (last.ms === target
              ? text('Uavgjort', 'Tie')
              : last.ms < target
                ? text('Vant', 'Won')
                : text('Bak', 'Behind')) +
            ' ' +
            time(Math.abs(target - last.ms))
        panel.append(message)
        invite(panel, location.origin + trialPath(event, start, award ? last.ms : target))
        if (award) storage.setItem(key + '-medal', Math.max(award, +storage.getItem(key + '-medal') || 0))
      }
      sectors(panel, run, pb)
      if (
        personal ||
        (award && (!bestMs || last.ms < bestMs)) ||
        (!pb && last.status === 'finished' && last.ms === bestMs && (!event || award))
      ) {
        bestMs = last.ms
        pb = run
        storage.setItem(key, JSON.stringify(run))
        if (event) {
          storage.setItem(key + '-best', bestMs)
          $('fjell-record').textContent = time(bestMs)
        }
      }
    },
  }
}
