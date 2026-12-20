import './ui.css'
import { language } from '../../i18n.js'
import { storage, sessionOnly } from '../../storage.js'
import { bestKey } from './records.js'
import { OBJECTS, TABLE } from './layout.js'
import { HZ } from './physics.js'

const say = (no, en) => (language === 'en' ? en : no)
const number = new Intl.NumberFormat(language).format
const factor = new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format
const keys = {
  ArrowUp: 1,
  KeyW: 1,
  ArrowDown: 2,
  KeyS: 2,
  ArrowLeft: 4,
  KeyA: 4,
  ArrowRight: 8,
  KeyD: 8,
  Space: 16,
}
const icons = {
  arrow: 'M21 12H3m8-8-8 8 8 8',
  play: 'M5 5l7 7-7 7m9-14 7 7-7 7',
  note: 'M9 17V5l12-2v12M9 9l12-2M9 17a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0m12-2a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0',
  sound: 'M2 9h4l5-5v16l-5-5H2zM15 8q4 4 0 8M18 5q7 7 0 14',
  pause: 'M7 5h2v14H7zM15 5h2v14h-2z',
  reset: 'M3 4v7h7M4 10a8.5 8.5 0 1 1 2 8',
  close: 'M5 5l14 14M5 19 19 5',
  cup: 'M6 3h12v5a6 6 0 0 1-12 0zM6 5H2q0 7 5 6m11-6h4q0 7-5 6M12 14v6m-5 1h10',
  slow: 'M5 5l10 7-10 7zM20 5v14',
  bolt: 'M15 2 3 14h7l-1 8 12-13h-8z',
}
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
const action = (id, glyph, title) =>
  `<button id="${id}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`

const cabin = say('Hytta', 'The Cabin')
const bestLabel = say('Personlig rekord', 'Personal best')
const jump = say('Hopp', 'Jump')
const boost = say('Spark', 'Kick')
const dive = say('Stup', 'Slam')
const replay = say('Reprise', 'Replay')
const slow = say('Høydepunkt i sakte film', 'Slow-mo highlight')
const medals = say('Medaljer', 'Medals')
const intro = say(
  'Finn din egen linje i løssnøen. Bruk tre kraftspark til å holde kjeden i gang.',
  'Pick your line through the powder. Use three kicks to keep your combo alive.',
)
const controls = `<div class="keys">
  <span><kbd>← →</kbd> ${say('Styr', 'Steer')}</span>
  <span><kbd>↑ ↓</kbd> ${say('Fart', 'Speed')}</span>
  <span><kbd>Space</kbd> ${say('Hopp / spark', 'Jump / kick')}</span>
</div>`
const best = `<div class="best">${icon('cup')}${bestLabel} <span></span></div>`
const menu = `
  <header>
    <a id="village" href="/krasj.html">${icon('arrow')}${say('Fjellbygda', 'Village')}</a>
    <button id="goals" aria-haspopup="dialog">${icon('cup')}<span></span></button>
    <nav>
      ${action('music', 'note', say('Musikk', 'Music'))}
      ${action('audio', 'sound', say('Lyd', 'Sound'))}
      ${action('reset', 'reset', say('Start på nytt', 'Restart') + ' (R)')}
      ${action('pause', 'pause', 'Pause (Esc)')}
      ${action('exitReplay', 'close', say('Avslutt reprise', 'Exit replay') + ' (Esc)')}
    </nav>
  </header>
  <dialog id="medals" aria-labelledby="medalTitle">
    <div><h2 id="medalTitle">${medals}</h2>${action('closeGoals', 'close', say('Lukk', 'Close'))}</div>
    <ul></ul>
  </dialog>
  <section id="intro">
    <h1>
      <small>${say('Krasj', 'Crash')}</small>
      ${cabin}
      <svg viewBox="0 0 94 96" aria-hidden="true">
        <path fill="#ffce39" d="M3 67 51 1 42 37 92 18 60 54 93 63 50 73 68 92 26 79Z"/>
        <path fill="#ff4826" d="M7 71 38 28 32 51 70 35 48 59 74 63 41 68 56 84 17 76Z"/>
        <path fill="white" d="M12 68 28 47 24 60 49 48 34 64 50 66 27 72Z M64 8l15 2-15 10zM78 79l8-3-1 12z"/>
      </svg>
    </h1>
    <p>${intro}</p>
    ${controls}
    <button id="drop" class="primary" aria-keyshortcuts="Space">${icon('play')}${say('Slipp hopperen', 'Launch skier')}<kbd>Space</kbd></button>
    <div class="personal">${best}<button id="watchBest" hidden>${icon('play')}${say('Se rekord', 'Watch best')}</button></div>
  </section>
  <section id="paused" class="panel">
    <h2>Pause</h2>
    <p>${say('Sikt mot TV-stua til venstre, ribba på langbordet eller kjøkkenet og juletreet til høyre. Spark i lufta for å stupe, eller fra gulvet for å hoppe opp.', 'Aim left for the TV lounge, straight for the roast or right for the kitchen and Christmas tree. Kick in the air to slam down or on the floor to leap up.')}</p>
    ${controls}
    <button id="resume" class="primary">${icon('play')}${say('Fortsett', 'Resume')}<kbd>Esc</kbd></button>
    <button id="restart">${icon('reset')}${say('Start på nytt', 'Restart')}<kbd>R</kbd></button>
  </section>
  <section id="results" class="panel">
    <div id="total" aria-live="polite"><h2></h2><strong></strong></div>
    ${best}
    <dl>
      <div><dt>${say('Knust', 'Smashed')}</dt><dd id="hits"></dd></div>
      <div><dt>${say('Følgetreff', 'Chain hits')}</dt><dd id="secondary"></dd></div>
      <div><dt>${say('Beste kjede', 'Top combo')}</dt><dd id="topCombo"></dd></div>
    </dl>
    <p id="tip"></p>
    <button id="again" class="primary">${icon('reset')}${say('Prøv igjen', 'Try again')}<kbd>Space</kbd></button>
    <div class="films">
      <button id="full">${icon('play')}${replay}</button>
      <button id="replay">${icon('slow')}${slow}</button>
    </div>
  </section>
  <section id="hud" aria-label="${say('Poeng', 'Score')}">
    <div id="points">
      <strong id="score"></strong><b id="multiplier"></b>
      <div id="series"></div><div class="meter"><i id="chain"></i></div>
    </div>
    <div id="reward" hidden><b></b><strong></strong></div>
  </section>
  <div id="replaying"></div>
  <div id="paddles">
    <button data-bit="4" aria-label="${say('Venstre', 'Left')}">${icon('arrow')}</button>
    <button data-bit="8" aria-label="${say('Høyre', 'Right')}">${icon('arrow')}</button>
    <button data-bit="2" aria-label="${say('Brems', 'Brake')}">${icon('arrow')}</button>
    <button data-bit="1" aria-label="${say('Mer fart', 'Accelerate')}">${icon('arrow')}</button>
    <button data-bit="16" id="kick"><kbd>Space</kbd><b></b><span>${icon('bolt').repeat(3)}</span></button>
  </div>`

const callouts = {
  window: say('Glasskår!', 'Glass smash!'),
  bell: say('Full klaff!', 'Ding ding!'),
  chandelier: say('Lysene går!', 'Lights out!'),
  waffles: say('Vaffelrøre!', 'Waffle smash!'),
  cheese: say('Brunostras!', 'Cheese slide!'),
  cake: say('Kakefest!', 'Cake smash!'),
  accordion: say('Trekkspill!', 'Accordion!'),
  fiddle: say('Felespill!', 'Fiddle hit!'),
  trophy: say('Pokal!', 'Trophy!'),
  snowman: say('Slaps!', 'Slush!'),
  dartboard: say('Blink!', 'Bullseye!'),
  clock: say('Tida er ute!', 'Time’s up!'),
  banquet: say('Bordknekken!', 'Table smash!'),
  ribbe: say('Sprø svor!', 'Crackling!'),
  julglass: say('Julebrus!', 'Soda shower!'),
  julplate: say('Tallerkenknus!', 'Plate smash!'),
  jullys: say('Lysene slukket!', 'Candles out!'),
  saus: say('Saus overalt!', 'Gravy splash!'),
  television: say('Sendeslutt!', 'Off the air!'),
  gaver: say('Gavedryss!', 'Present shower!'),
  pakke: say('God jul!', 'Merry Christmas!'),
  juletre: say('Trevelt!', 'Timber!'),
  cupstack: say('Kaffepause!', 'Coffee break!'),
}

// Group simultaneous table settings and the first flying fragments into one readable payoff.
function impact(reward, events) {
  let hit = events[0],
    start = hit.tick,
    points = 0
  for (const event of events) {
    if (event.tick - start > HZ * 0.4) {
      start = event.tick
      hit = event
      points = 0
    }
    points += event.points
    if (event.points > hit.points) hit = event
  }
  const label = hit.sweep ? say('Alle seks fat!', 'All six platters!') : callouts[OBJECTS[hit.id].kind]
  reward.firstElementChild.textContent =
    label ?? (hit.source >= 0 ? say('Kjedereaksjon!', 'Chain reaction!') : say('Krasj!', 'Crash!'))
  reward.lastElementChild.textContent = '+' + number(points)
}

function hint(run) {
  if (run.platters < TABLE.length)
    return say(
      'Knus alle seks ribbefatene for 2 500 ekstra poeng!',
      'Smash all six ribbe platters for 2,500 extra points!',
    )
  if (!run.kicks)
    return say(
      'Prøv høyresiden og send tønna inn på kjøkkenet.',
      'Go right and send the barrel flying into the kitchen.',
    )
  if (!run.events.some((hit) => OBJECTS[hit.id].kind === 'bell'))
    return say(
      'Sikt mot bjella. Spark fra gulvet like før du når den!',
      'Aim for the bell. Kick off the floor just before you reach it!',
    )
  return say(
    'Sving mot venstre og treff instrumentene i én kjede.',
    'Head left and hit the instruments in one combo.',
  )
}

export function createUI(actions) {
  const root = document.createElement('main')
  root.id = 'cabin'
  root.innerHTML = menu
  document.body.append(root)
  document.documentElement.lang = language
  document.title = say('Krasj', 'Crash') + ' – ' + cabin + ' | Lommehopp'
  document.querySelector('#view').setAttribute('aria-label', document.title)
  const $ = (id) => root.querySelector('#' + id)
  const score = $('score'),
    multiplier = $('multiplier'),
    series = $('series'),
    chain = $('chain')
  const reward = $('reward'),
    kick = $('kick'),
    verb = kick.querySelector('b')
  const buttons = [...root.querySelectorAll('[data-bit]')]
  const silent = location.hash === '#fortsett-stille'
  const renderer = new URLSearchParams(location.search).get('renderer')
  const village = '/krasj.html' + (renderer ? '?renderer=' + encodeURIComponent(renderer) : '')
  let muted = silent || storage.getItem('sound') === 'off'
  let music = storage.getItem('music') !== 'off'
  let phase, replayFrom, slowMotion, previousRun, previousResult
  let lastScore, lastCombo, lastMultiplier, lastCount, lastChain, lastKicks
  let bestScore = Number(storage.getItem(bestKey)) || 0

  function sound() {
    $('audio').setAttribute('aria-pressed', String(!muted))
    $('music').setAttribute('aria-pressed', String(music))
    $('village').href = village + (muted && (silent || sessionOnly('sound')) ? '#fortsett-stille' : '')
  }
  $('audio').onclick = () => {
    muted = !muted
    storage.setItem('sound', muted ? 'off' : 'on')
    sound()
    actions.mute(muted)
  }
  $('music').onclick = () => {
    music = !music
    storage.setItem('music', music ? 'on' : 'off')
    sound()
    actions.music(music)
  }
  sound()
  $('drop').onclick = () => actions.start()
  $('pause').onclick = () => actions.pause()
  $('resume').onclick = () => actions.resume()
  $('reset').onclick = $('restart').onclick = $('again').onclick = () => actions.restart()
  $('exitReplay').onclick = () => actions.stopReplay(replayFrom)
  $('watchBest').onclick = () => {
    replayFrom = 'ready'
    slowMotion = false
    actions.watchBest()
  }
  function watch(highlight) {
    replayFrom = 'result'
    slowMotion = highlight
    actions.replay(highlight)
  }
  $('replay').onclick = () => watch(true)
  $('full').onclick = () => watch(false)

  const dialog = $('medals')
  $('goals').onclick = () => dialog.showModal()
  $('closeGoals').onclick = () => dialog.close()
  function goals(run) {
    const awards = actions.goals(run)
    const count = awards.filter((goal) => goal.earned).length
    const fresh = awards.filter((goal) => goal.fresh).length
    const summary = count + '/' + awards.length
    $('goals').querySelector('span').textContent = fresh ? '+' + fresh : summary
    $('goals').classList.toggle('fresh', fresh > 0)
    $('goals').title = medals + ' · ' + summary
    $('goals').setAttribute('aria-label', $('goals').title)
    $('medalTitle').textContent = $('goals').title
    const list = dialog.querySelector('ul')
    list.replaceChildren()
    for (const { title, earned, fresh } of awards) {
      const item = document.createElement('li')
      item.classList.toggle('won', earned)
      item.innerHTML = icon('cup')
      item.append((fresh ? say('Ny! ', 'New! ') : earned ? '✓ ' : '') + title)
      list.append(item)
    }
  }

  const held = new Map()
  let bits = 0,
    edge = false
  function control(owner, bit) {
    if (bit === 16 && !(bits & bit)) edge = true
    if (bit) held.set(owner, bit)
    else held.delete(owner)
    bits = 0
    for (const value of held.values()) bits |= value
    for (const button of buttons) button.classList.toggle('held', !!(bits & Number(button.dataset.bit)))
  }
  function clear() {
    held.clear()
    control()
    edge = false
  }
  function mask() {
    const value = (bits & 15) | (edge ? 16 : 0)
    edge = false
    return value
  }
  for (const button of buttons) {
    button.onpointerdown = (e) => {
      if (e.button || phase !== 'run' || button.ariaDisabled === 'true') return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      control(e.pointerId, Number(button.dataset.bit))
    }
    button.onlostpointercapture =
      button.onpointercancel =
      button.onpointerup =
        (e) => {
          if (held.has(e.pointerId)) control(e.pointerId, 0)
        }
    button.oncontextmenu = (e) => e.preventDefault()
  }
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || phase === 'loading' || dialog.open) return
    const code = e.code
    if (phase === 'run' && keys[code]) {
      e.preventDefault()
      if (!e.repeat) control(code, keys[code])
      return
    }
    if (e.repeat) return
    if (code === 'KeyM') $('audio').click()
    if (code === 'KeyB') $('music').click()
    if (code === 'Escape') {
      if (phase === 'run') actions.pause()
      else if (phase === 'paused') actions.resume()
      else if (phase === 'replay') actions.stopReplay(replayFrom)
    }
    if (code === 'Space' && !e.target.closest('button,a')) {
      e.preventDefault()
      if (phase === 'ready') actions.start()
      if (phase === 'result') actions.restart()
    }
    if (code === 'KeyR' && ['paused', 'run', 'result'].includes(phase)) actions.restart()
    if (phase === 'result' && (code === 'KeyH' || code === 'KeyF')) watch(code === 'KeyH')
  })
  window.addEventListener('keyup', (e) => {
    if (held.has(e.code)) control(e.code, 0)
  })
  function blur() {
    clear()
    if (phase === 'run') actions.pause()
  }
  window.addEventListener('blur', blur)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) blur()
  })

  function record() {
    for (const node of root.querySelectorAll('.best')) {
      node.hidden = !bestScore
      node.querySelector('span').textContent = number(bestScore)
    }
  }
  record()
  function result(run) {
    const high = run.score > bestScore
    if (high) {
      bestScore = run.score
      record()
    }
    $('total').firstElementChild.textContent = high ? say('Ny rekord!', 'New record!') : say('Poeng', 'Score')
    $('total').lastElementChild.textContent = number(run.score)
    $('results').querySelector('.best').hidden = high || !bestScore
    $('hits').textContent = run.events.length
    $('secondary').textContent = run.secondary
    $('topCombo').textContent = run.bestCombo
    $('tip').textContent = hint(run)
  }

  function update(run, next) {
    const changed = phase !== next
    if (changed) {
      phase = next
      document.body.dataset.phase = phase
      clear()
      if (phase === 'paused') $('resume').focus({ preventScroll: true })
      if (phase === 'ready') {
        goals(null)
        $('watchBest').hidden = !actions.watchBest
      }
      if (phase === 'run') document.activeElement?.blur()
      if (phase === 'replay') $('replaying').textContent = slowMotion ? slow : replay
      if (phase === 'result' && previousResult !== run) {
        goals(run)
        result(run)
        previousResult = run
      }
    }
    if (phase !== 'run' && phase !== 'replay') return
    if (changed || run !== previousRun) {
      previousRun = run
      lastScore = lastCombo = lastMultiplier = lastCount = lastChain = lastKicks = undefined
    }
    if (lastScore !== run.score) {
      lastScore = run.score
      score.textContent = number(lastScore)
    }
    if (lastMultiplier !== run.multiplier) {
      lastMultiplier = run.multiplier
      multiplier.textContent = '×' + factor(lastMultiplier)
    }
    if (lastCombo !== run.combo) {
      lastCombo = run.combo
      series.textContent =
        say('Kjede', 'Combo') +
        ' ' +
        lastCombo +
        (run.platters ? '  ·  Ribbe ' + run.platters + '/' + TABLE.length : '')
    }
    const level = Math.round(run.chain * 100)
    if (lastChain !== level) {
      lastChain = level
      chain.style.transform = 'scaleX(' + level / 100 + ')'
    }
    const count = run.events.length
    if (lastCount !== count) {
      if (count) impact(reward, run.events)
      lastCount = count
    }
    const visible = count > 0 && run.tick - run.events[count - 1].tick < HZ
    if (reward.hidden === visible) reward.hidden = !visible
    if (phase !== 'run') return
    const label = run.s < 18 ? jump : run.y > 0.55 ? dive : boost
    if (verb.textContent !== label) verb.textContent = label
    const disabled =
      run.finishAt > 0 || (run.s < 18 ? !!run.jumped : !run.kicks || run.tick - run.kickAt < HZ * 0.3)
    // Keep receiving pointerup even when the cooldown begins mid-press.
    if (kick.ariaDisabled !== String(disabled)) kick.ariaDisabled = String(disabled)
    if (lastKicks !== run.kicks) {
      lastKicks = run.kicks
      kick.dataset.left = lastKicks
      kick.querySelector('span').setAttribute('aria-label', say('Spark igjen ', 'Kicks left ') + lastKicks)
    }
  }
  update(null, 'loading')
  return {
    update,
    mask,
    get muted() {
      return muted
    },
    get music() {
      return music
    },
  }
}
