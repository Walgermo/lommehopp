import { hillLink } from './mode-picker.js'
import { language, decimal } from './i18n.js'
import { storage } from './storage.js'
import { todayOslo } from './habit.js'
import {
  crossing,
  dailyTrial,
  dailyLayout,
  layouts,
  rockClearance,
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
import { rivals, buildRival } from './fjell-rivals.js'
import { crossingReview } from './fjell-rock.js'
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
const layoutsTitle = { original: 'Granskaret', west: text('Vest', 'West'), east: text('Øst', 'East') }
const recordKey = (name, layout) =>
  'fjell-v1-' + name + (name === 'gates' && layout !== 'original' ? '-' + layout : '')
const rivalLabel = (index) => 'Rival ' + (index ? 'B' : 'A')

function panelControls({ event, layout, place, ghost, recall, changeRival }) {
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
  if (event) {
    const choices = document.createElement('div')
    choices.className = 'fjell-controls'
    ghost.tapes.forEach(([x], i) => {
      const button = document.createElement('button')
      button.textContent = rivalLabel(i) + ' · ' + position(x)
      button.onclick = () => {
        changeRival(i)
        place(x)
        refresh()
      }
      choices.append(button)
    })
    choices.id = 'fjell-rivals'
    $('fjell-unlock').after(choices)
  }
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
    $('fjell-best').disabled = !pb
    $('fjell-ghost').disabled = !event && !pb
    if (event) {
      for (const [i, b] of [...$('fjell-rivals').children].entries())
        b.setAttribute('aria-pressed', ghost.on && !ghost.best && ghost.index === i)
    }
    $('fjell-best').textContent = text('Rekord', 'Best') + (pb ? ' · ' + position(pb.start) : ' —')
    $('fjell-ghost').textContent =
      text('Skygge', 'Ghost') +
      ' · ' +
      (ghost.on
        ? event && !ghost.best
          ? rivalLabel(ghost.index)
          : text('Rekord', 'Best')
        : text('Av', 'Off'))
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
    if (event) {
      ghost.on = ghost.best = true
      storage.setItem(ghost.key, 'on')
    }
    place(recall().start)
    refresh()
  }
  $('fjell-ghost').onclick = () => {
    if (!ghost.on && event && !ghost.best) changeRival(ghost.index)
    else {
      ghost.on = !ghost.on
      storage.setItem(ghost.key, ghost.on ? 'on' : 'off')
    }
    refresh()
  }
  dialog.querySelector('.x').onclick = $('fjell-ok').onclick = () => dialog.close()
  const button = document.createElement('button')
  button.id = 'fjell-settings'
  button.setAttribute('aria-haspopup', 'dialog')
  const day = todayOslo()
  const today = dailyTrial(day)
  const rotation = dailyLayout(day)
  button.textContent = event
    ? names[event] + ' · ' + text('Uten rangering', 'Unranked') + ' ›'
    : text('Finjuster', 'Fine tune') + ' · ' + text('I dag', 'Today') + ' ' + names[today] + ' ›'
  button.onclick = () => {
    refresh()
    const list = $('fjell-options')
    list.replaceChildren()
    const keys = ['classic', today, ...trials.filter((k) => k !== today)]
    const patterns = [rotation, ...Object.keys(layouts).filter((k) => k !== rotation)]
    for (const [key, pattern] of keys.flatMap((k) =>
      k === 'gates' ? patterns.map((p) => [k, p]) : [[k, 'original']],
    )) {
      const link = document.createElement('a')
      const gate = key === 'gates'
      hillLink(link, key === 'classic' ? '/' : trialPath(key, gate ? rivals[pattern][0][0] : 0, null, pattern))
      if (key === (event || 'classic') && pattern === layout) link.setAttribute('aria-current', 'page')
      const last = medals[+storage.getItem(recordKey(key, pattern) + '-medal')]
      const prefix = key === today && (!gate || pattern === rotation) ? text('I dag · ', 'Today · ') : ''
      const targets = medalTimes[key]
      const title = names[key] + (gate ? ' · ' + layoutsTitle[pattern] : '')
      link.innerHTML =
        '<b>' + prefix + title + (last ? ' · ' + last : '') + '</b><span>' + hints[key] + '</span>'
      if (targets) {
        const limits = document.createElement('small')
        limits.textContent =
          medals[3] + ' ≤ ' + time(targets[0]) + ' · ' + medals[2] + ' ≤ ' + time(targets[1])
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

export function setupFjell({ place, mount, resumePractice }) {
  const { event, start, target, layout } = trialFrom(new URL(location.href))
  const key = recordKey(event || 'classic', layout)
  let bestMs = +storage.getItem(event ? key + '-best' : 'granskaret-v2-best')
  let pb = readTrace(storage.getItem(key), bestMs)
  const ghost = {
    key: event ? 'fjell-event-ghost' : 'fjell-ghost',
    tapes: rivals[event === 'gates' ? layout : event],
  }
  ghost.on = event ? storage.getItem(ghost.key) !== 'off' : storage.getItem(ghost.key) === 'on'
  const ghosts = []
  function load(i) {
    ghost.index = i
    ghost.best = false
    // Rock review needs the rival's launch and crossing even with its ghost hidden.
    if (!ghost.on && event !== 'rock') return
    if (ghosts[i] === undefined) {
      ghosts[i] = null
      buildRival(ghost.tapes[i], (rival) => {
        ghosts[i] = rival
      })
    }
  }
  function changeRival(i) {
    ghost.on = true
    storage.setItem(ghost.key, 'on')
    load(i)
  }
  if (event) load(Math.floor(Date.parse(todayOslo()) / 86400000) % 2)
  let markers,
    checkpoint,
    practising = false
  panelControls({ event, layout, place, ghost, changeRival, recall: () => pb })
  const panel = document.createElement('div')
  panel.id = 'fjell-summary'
  $('results').querySelector('.actions').before(panel)
  const hint = document.createElement('div')
  hint.id = 'fjell-live'
  hint.hidden = true
  $('hud').append(hint)
  const marks = event === 'gates' ? layouts[layout] : event === 'rock' ? [rock] : []
  let next = 0,
    made = 0
  let awardAtFinish = 0,
    clearance = 0,
    firstMiss = ''
  function showHint(value) {
    if (hint.textContent !== value) hint.textContent = value
  }
  if (event) {
    document.body.dataset.fjell = event
    const aim = document.createElement('small')
    aim.id = 'fjell-task'
    $('fjell-settings').after(aim)
    const label = event === 'gates' ? layoutsTitle[layout] + ' · ' : ''
    aim.textContent = label + hints[event] + (target ? ' ' + text('Slå ', 'Beat ') + time(target) : '')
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
      if (mode === 'ready') {
        checkpoint = null
        practising = false
      }
      if (mode === 'run') {
        next = made = awardAtFinish = clearance = 0
        firstMiss = ''
        if (marks.length || (ghost.on && (event || pb))) markers ??= fjellMarkers(event, mount, marks)
        hint.classList.remove('ready')
        showHint(event === 'drop' ? names.drop + ' · ' + position(+$('slider').value) : hints[event] || '')
      }
      markers?.state(mode === 'run')
      const celebrate = mode === 'coast' && !replay && awardAtFinish
      hint.hidden = !celebrate && (mode !== 'run' || !event || replay)
      if (celebrate) {
        hint.classList.add('ready')
        showHint((practising ? text('Øving · ', 'Practice · ') : '') + medals[awardAtFinish] + '!')
      }
    },
    update(r, frames, controls) {
      const rival = ghosts[ghost.index]
      markers?.update(r, ghost.on ? (event && !ghost.best ? rival : pb) : null)
      if (practising) $('lapLabel').textContent = text('Øving', 'Practice')
      if (event === 'rock' && !checkpoint && r.s >= 190 && r.status === 'running') checkpoint = { ...r }
      if (event && r.status === 'finished') awardAtFinish = medal(event, frames, layout)
      if (!marks.length) return
      while (next < marks.length && r.s >= marks[next].s) {
        const point = crossing(frames, marks[next].s)
        const clear = passed(marks[next], point)
        if (clear) made++
        else if (event === 'gates' && point && !firstMiss) {
          const dx = marks[next].x - point.x
          const shift = (Math.abs(dx) - marks[next].radius) * 8
          firstMiss =
            text('Port ', 'Gate ') +
            (next + 1) +
            ' · ' +
            (Math.ceil(shift * 10) / 10).toFixed(1).replace('.', decimal) +
            ' cm ' +
            (dx > 0 ? '→' : '←')
        }
        markers.crossed(next, clear)
        if (event === 'rock' && clear)
          clearance = ((point.air - rock.height) * 8).toFixed(1).replace('.', decimal)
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
      } else {
        const lit = !next && rockClearance(r, controls)
        hint.classList.toggle('ready', lit || !!made)
        if (next) showHint(made ? text('Over!', 'Clear!') + ' +' + clearance + ' cm' : text('Bom', 'Miss'))
        else if (lit) showHint(text('Hopp nå!', 'Jump now!'))
        else if (r.s >= 215 && r.s < 241 && !r.hopLaunch && r.hopBuffer < 0)
          showHint(text('Gjør deg klar', 'Get ready'))
        else showHint(names.rock + ' · ' + Math.ceil((rock.s - r.s) * 0.08) + ' m')
      }
    },
    finish({ start, frames, inputs, personal }) {
      panel.replaceChildren()
      const last = frames.at(-1)
      const run = trace(start, frames)
      const award = medal(event, frames, layout)
      const rival = ghosts[ghost.index]
      if (event) {
        const message = document.createElement('b')
        message.textContent =
          names[event] +
          ' · ' +
          (medals[award] ||
            (last.status === 'finished'
              ? text('Bom · prøv igjen', 'Miss · try again')
              : text('Brutt', 'DNF')))
        const opponentMs = target || (ghost.on && !ghost.best && rival?.splits[2])
        if (award && opponentMs)
          message.textContent +=
            ' · ' +
            (last.ms === opponentMs
              ? text('Uavgjort', 'Tie')
              : (last.ms < opponentMs ? text('Foran', 'Ahead') : text('Bak', 'Behind')) +
                ' ' +
                time(Math.abs(opponentMs - last.ms)))
        panel.append(message)
        if (firstMiss) {
          const advice = document.createElement('div')
          advice.textContent = firstMiss
          panel.append(advice)
        }
        if (event === 'rock' && checkpoint && !award) {
          crossingReview(panel, frames, inputs, rival, () => {
            practising = true
            resumePractice({ run: { ...checkpoint }, prefix: frames.slice(0, checkpoint.tick) })
          })
        }
        if (!practising) {
          invite(panel, location.origin + trialPath(event, start, award ? last.ms : target, layout))
          if (award) storage.setItem(key + '-medal', Math.max(award, +storage.getItem(key + '-medal') || 0))
        } else $('resultLabel').textContent = text('Øving · uten rekord', 'Practice · no record')
      }
      if (rival && ghost.on && !ghost.best) sectors(panel, run, rival, rivalLabel(ghost.index), marks)
      else sectors(panel, run, pb, undefined, marks)
      if (practising) return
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
