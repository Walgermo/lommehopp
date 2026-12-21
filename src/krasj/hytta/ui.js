import { CHIMNEY_BONUS, ROOF_CUT } from './chimney.js'
import './ui.css'
import { nativeRequested } from '../../gpu/view-policy.js'
import { metal, extreme, portable, touch, profileUrl } from './profile.js'
import { language } from '../../i18n.js'
import { storage, sessionOnly } from '../../storage.js'
import { bestKey } from './records.js'
import { OBJECTS, TABLE } from './layout.js'
import { HZ, LIP, START } from './physics.js'
import { createInput } from '../../input/index.js'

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
}
// Pads press the same keys, so their runs record the same masks.
createInput({
  menu: '#paused, #results',
  legend: ['steer', 'tilt', 'jump', 'pause', 'restart'],
  labels: { tilt: 'Høyt / lavt', jump: 'Start' },
})
const icons = {
  gauge: 'M4 18a10 10 0 1 1 16 0H4zm8-4 5-6M7 11l-1-1m6-4V5',
  arrow: 'M21 12H3m8-8-8 8 8 8',
  play: 'M5 5l7 7-7 7m9-14 7 7-7 7',
  note: 'M9 17V5l12-2v12M9 9l12-2M9 17a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0m12-2a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0',
  sound: 'M2 9h4l5-5v16l-5-5H2zM15 8q4 4 0 8M18 5q7 7 0 14',
  pause: 'M7 5h2v14H7zM15 5h2v14h-2z',
  reset: 'M3 4v7h7M4 10a8.5 8.5 0 1 1 2 8',
  close: 'M5 5l14 14M5 19 19 5',
  cup: 'M6 3h12v5a6 6 0 0 1-12 0zM6 5H2q0 7 5 6m11-6h4q0 7-5 6M12 14v6m-5 1h10',
  slow: 'M5 5l10 7-10 7zM20 5v14',
}
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
const action = (id, glyph, title) =>
  `<button id="${id}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`

const cabin = say('Hytta', 'The Cabin')
const bestLabel = say('Personlig rekord', 'Personal best')
const replay = say('Reprise', 'Replay')
const slow = say('Høydepunkt i sakte film', 'Slow-mo highlight')
const stressLabel = say('Ekstrem', 'Extreme')
const testTitle = say('Ytelsestest', 'Benchmark')
const testBest = say('Lokal rekord', 'Local best')
const medals = say('Medaljer', 'Medals')
const intro = say(
  'Sikt mot julebordet. Hold ↑ eller ↓ helt til kanten for å velge vinkel. Så tar fysikken over!',
  'Aim for the feast. Hold ↑ or ↓ to set your angle until takeoff. Then physics takes over!',
)
const controls = `<div class="keys">
  <span><kbd>← →</kbd> ${say('Styr', 'Steer')}</span>
  <span><kbd>↑ ↓</kbd> ${say('Høyt / lavt', 'High / low')}</span>
  <span><kbd>R</kbd> ${say('Ny tur', 'Retry')}</span>
</div>`
const best = `<div class="best">${icon('cup')}${bestLabel} <span></span></div>`
const portableSwitch = touch || portable
const menu = `
  <header>
    <a id="village" href="/krasj.html">${icon('arrow')}${say('Fjellbygda', 'Village')}</a>
    <button id="goals" aria-haspopup="dialog">${icon('cup')}<span></span></button>
    <a id="metal" hidden title="${say('Flere knusbare ting og mer detaljert ødeleggelse · Mac med WebGPU', 'More breakable objects and detailed debris · Mac with WebGPU')}">
      <strong>Metal Max</strong><span>${metal ? say('På', 'On') : say('Av', 'Off')}</span>
    </a>
    <button id="benchmark" aria-label="${testTitle}" title="${testTitle}">${icon('gauge')}<span>${testTitle}</span><strong hidden></strong></button>
    <a id="stress" hidden>${stressLabel}<span>${extreme ? say('På', 'On') : say('Av', 'Off')}</span></a>
    <a id="renderSize" hidden></a>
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
  <dialog id="benchmarkResult" aria-labelledby="benchTitle">
    <header><h2 id="benchTitle">${testTitle}</h2>${action('closeBench', 'close', say('Lukk', 'Close'))}</header>
    <div id="testDevice"></div>
    <strong id="testPoints"></strong>
    <div id="testRecord"></div>
    <dl>
      <div><dt>${say('Snitt', 'Average')}</dt><dd id="testAverage"></dd></div>
      <div><dt>${say('Laveste 1 s', 'Slowest 1 s')}</dt><dd id="testLow"></dd></div>
      <div><dt>${say('Bildetid P95', 'P95 frame')}</dt><dd id="testP95"></dd></div>
    </dl>
    <div id="testLoad"></div>
    <p>${say('Poeng = 70 × snittet for to runder + 30 × laveste bildefrekvens over ett sekund.', 'Score = 70 × average fps over two runs + 30 × fps in the slowest second.')}</p>
    <button id="repeatBench" class="primary">${icon('reset')}${say('Test igjen', 'Test again')}</button>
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
    <p>${portable ? say('Hold Høyt eller Lavt til kanten. Knus pepperkakehus, julebrus og kransekaker!', 'Hold High or Low until takeoff. Smash gingerbread houses, julebrus and ring cakes!') : metal ? say('Metal Max · Knus pepperkakehus, julebrus og kransekaker. Styr og velg vinkel før kanten!', 'Metal Max · Smash gingerbread houses, julebrus and ring cakes. Steer and set your angle before takeoff!') : intro}</p>
    ${controls}
    <button id="drop" class="primary" aria-keyshortcuts="Space">${icon('play')}${say('Slipp hopperen', 'Launch skier')}<kbd>Space</kbd></button>
    <div class="personal">${best}<button id="watchBest" hidden>${icon('play')}${say('Se rekord', 'Watch best')}</button></div>
  </section>
  <section id="paused" class="panel">
    <h2>Pause</h2>
    <p>${say('Styr mot TV-stua til venstre, ribba rett fram eller juletreet til høyre. Hold ↑ for et høyt hopp eller ↓ for et lavt. Du hopper automatisk på kanten. Derfra tar fysikken over.', 'Aim left for the TV lounge, straight for the roast or right for the tree. Hold ↑ for a high jump or ↓ for a low one. Takeoff is automatic. From there, physics takes over.')}</p>
    ${controls}
    <button id="resume" class="primary">${icon('play')}${say('Fortsett', 'Resume')}<kbd>Esc</kbd></button>
    <button id="restart">${icon('reset')}${say('Start på nytt', 'Restart')}<kbd>R</kbd></button>
  </section>
  <section id="results" class="panel">
    <div id="total" aria-live="polite"><h2></h2><strong></strong></div>
    ${best}
    <div id="takeoff"></div>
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
    <div id="approach">
      <strong id="speed"></strong><span>km/h</span>
      <b id="angle"></b>
      <div id="distance"></div>
      <div class="meter"><i id="progress"></i></div>
    </div>
    <div id="combo">
      <div id="reward" hidden><b></b><strong></strong></div>
      <div id="points" hidden>
        <strong id="score"></strong><b id="multiplier"></b>
        <div id="streak">
          <span id="series"></span>
          <span id="totals"><span><b id="broken"></b> ${say('knust', 'broken')}</span>
            <span><b id="liveSecondary"></b> ${say('følgetreff', 'chain hits')}</span></span>
          <i><i id="chain"></i></i>
        </div>
      </div>
    </div>
  </section>
  <div id="replaying"></div>
  <div id="paddles" class="ski-pad">
    <button data-bit="4" class="pad-left" aria-label="${say('Venstre', 'Left')}">${icon('arrow')}</button>
    <button data-bit="8" class="pad-right" aria-label="${say('Høyre', 'Right')}">${icon('arrow')}</button>
    <button data-bit="2" class="pad-extra">${icon('arrow')}${say('Lavt', 'Low')}</button>
    <button data-bit="1" class="pad-extra">${icon('arrow')}${say('Høyt', 'High')}</button>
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
  fyrverkeri: say('Godt nytt år!', 'Happy New Year!'),
  juletre: say('Trevelt!', 'Timber!'),
  cupstack: say('Kaffepause!', 'Coffee break!'),
}

// Group simultaneous table settings and the first flying fragments into one readable payoff.
function impact(reward, events, from, group) {
  for (let i = from; i < events.length; i++) {
    const event = events[i]
    if (!i || event.tick - group.start > HZ * 0.25) {
      group.start = event.tick
      group.hit = event
      group.points = 0
    }
    group.points += event.points
    if (event.points > group.hit.points) group.hit = event
  }
  const { hit, points } = group
  const label = hit.sweep ? say('Alle seks fat!', 'All six platters!') : callouts[OBJECTS[hit.id].kind]
  reward.firstElementChild.textContent =
    label ?? (hit.source >= 0 ? say('Kjedereaksjon!', 'Chain reaction!') : say('Krasj!', 'Crash!'))
  reward.lastElementChild.textContent = '+' + number(points)
}

// Suggest a new line from the medals still in play. Once the easy sweep
// is in the bag, teach the harder direct hits rather than repeating it.
function hint(run, awards) {
  if (run.chimneyAt)
    return say('Gjennom pipa! Nordlysbonus', 'Up the chimney! Aurora bonus') + ' +' + number(CHIMNEY_BONUS)
  if (run.hearthAt)
    return say(
      'Hold ↑ helt til hoppkanten og sikt rett inn i peisen!',
      'Keep straight and hold ↑ until takeoff to land in the fireplace!',
    )
  const missing = (name) => awards.some(({ key, earned }) => key === name && !earned)
  if (missing('ribbe'))
    return say(
      'Sikt rett fram og hold ↓. Knus alle seks ribbefatene for 2 500 ekstra poeng!',
      'Aim straight ahead and hold ↓. Smash all six ribbe platters for 2,500 bonus points!',
    )
  if (missing('swing'))
    return say(
      'Hold ↑ til kanten. Et direktetreff i lysekrona gir både poeng og medalje!',
      'Hold ↑ to the edge. Hit the chandelier directly for points and a medal!',
    )
  const hit = new Set(run.events.map((event) => OBJECTS[event.id].kind))
  if (hit.has('chandelier') && missing('bell'))
    return say(
      'Prøv å snike deg forbi lysekrona. Et direktetreff i bjella gir ekstra poeng!',
      'Try slipping past the chandelier. A direct hit on the bell pays extra!',
    )
  if (missing('tree') && !hit.has('juletre'))
    return say(
      'Sikt litt til høyre for langbordet. Velt juletreet for en ny medalje!',
      'Aim just right of the table. Topple the tree to earn another medal!',
    )
  if (!hit.has('television'))
    return say(
      'Sving mot venstre. Et direktetreff i TV-en gir ekstra poeng!',
      'Turn left. A direct hit on the TV pays extra!',
    )
  return say(
    'Sving inn på kjøkkenet til høyre. Klarer du å knuse både skapet og komfyren?',
    'Turn right into the kitchen. Can you smash both the cupboard and the stove?',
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
    broken = $('broken'),
    secondary = $('liveSecondary'),
    chain = $('chain')
  const reward = $('reward'),
    points = $('points'),
    paddles = $('paddles'),
    approach = $('approach'),
    speed = $('speed'),
    angle = $('angle'),
    distance = $('distance'),
    progress = $('progress')
  const buttons = [...root.querySelectorAll('[data-bit]')]
  const silent = location.hash === '#fortsett-stille'
  const renderer = new URLSearchParams(location.search).get('renderer')
  const village = '/krasj.html' + (renderer ? '?renderer=' + encodeURIComponent(renderer) : '')
  let muted = silent || storage.getItem('sound') === 'off'
  let music = storage.getItem('music') !== 'off'
  let phase, replayFrom, slowMotion, previousRun, previousResult
  const group = {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let flash
  let lastScore, lastCombo, lastMultiplier, lastCount, lastChain
  let lastSpeed, lastAngle, lastDistance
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
  const report = $('benchmarkResult')
  if (portableSwitch) {
    const link = $('stress')
    link.hidden = false
    link.href = profileUrl(!portable)
    link.className = 'portable'
    link.title = portable
      ? say('Til vanlig løype', 'Switch to regular course')
      : say('Spill med 320 ekstra knusbare ting', 'Play with 320 more breakable objects')
    link.setAttribute('aria-label', [stressLabel, link.lastElementChild.textContent, link.title].join(' · '))
    const extra = document.createElement('small')
    extra.textContent = say('+320 ting', '+320 objects')
    link.lastElementChild.before(extra)
    $('drop').before(link)
  } else if (metal && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const link = $('stress')
    link.hidden = false
    link.href = profileUrl(true, !extreme)
    link.title = extreme
      ? say('Tilbake til vanlig Metal Max', 'Return to regular Metal Max')
      : say(
          'Ekstrem belastning · flere og mer detaljerte skår',
          'Extreme load · denser, more detailed debris',
        )
    link.setAttribute('aria-label', link.textContent + ' · ' + link.title)
  }
  $('benchmark').onclick = actions.benchmark
  $('closeBench').onclick = () => report.close()
  $('repeatBench').onclick = () => {
    report.close()
    actions.benchmark()
  }
  function resolution(canvas) {
    const link = $('renderSize')
    const tier = canvas.dataset.graphicsTier
    const full = innerWidth * innerHeight * devicePixelRatio ** 2
    link.hidden =
      touch ||
      innerWidth < 1320 ||
      !(metal || tier === 'ultra') ||
      (!nativeRequested && full <= canvas.width * canvas.height * 1.01)
    if (link.hidden) return
    const url = new URL(location.href)
    if (nativeRequested) url.searchParams.delete('opplosning')
    else url.searchParams.set('opplosning', 'native')
    link.href = url.href
    link.title = nativeRequested
      ? say('Velg automatisk oppløsning for bedre flyt', 'Use automatic resolution for smoother play')
      : say(
          'Bruk skjermens oppløsning opptil 6K. Kan gi lavere bildefrekvens.',
          'Use display resolution up to 6K. This may lower frame rate.',
        )
    const choice = nativeRequested ? say('Maks', 'Native') : 'Auto'
    link.textContent = choice + ' · ' + canvas.width + ' × ' + canvas.height
    link.setAttribute('aria-label', link.textContent + '. ' + link.title)
  }
  function benchmarkBest(best) {
    const value = $('benchmark').querySelector('strong')
    value.hidden = !best
    value.textContent = number(best)
    const title = testTitle + (best ? ' · ' + testBest + ' ' + number(best) : '')
    $('benchmark').title = title
    $('benchmark').setAttribute('aria-label', title)
  }
  function benchmarkLabel(lap, fps) {
    $('replaying').textContent = [
      testTitle,
      lap ? lap + '/2' : say('Varmer opp', 'Warming up'),
      fps && fps + ' fps',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  function benchmarkReport(result, canvas) {
    const { rendererBackend, graphicsTier } = canvas.dataset
    const tier = {
      portable: stressLabel,
      metal: 'Metal Max',
      extreme: 'Metal Max · ' + stressLabel,
      ytelse: say('Ytelse', 'Performance'),
      kvalitet: say('Kvalitet', 'Quality'),
      ultra: 'Ultra',
    }
    $('testDevice').textContent = [
      rendererBackend === 'webgpu' ? 'WebGPU' : 'WebGL',
      tier[graphicsTier] ?? graphicsTier,
      canvas.width + ' × ' + canvas.height,
    ].join(' · ')
    $('testPoints').textContent = number(result.points) + ' p'
    $('testRecord').textContent =
      result.best === null
        ? say('Egendefinert test', 'Custom test')
        : result.record
          ? say('Ny lokal rekord!', 'New local best!')
          : testBest + ' ' + number(result.best)
    $('testAverage').textContent = factor(result.average) + ' fps'
    $('testLow').textContent = result.lowest + ' fps'
    $('testP95').textContent = factor(result.p95) + ' ms'
    $('testLoad').textContent =
      number(result.broken) +
      say(' knust · ', ' smashed · ') +
      factor(result.peak / 1e6) +
      say(' mill. trekanter på topp', ' M peak triangles')
    report.showModal()
  }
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
    return awards
  }

  const held = new Map()
  let bits = 0
  function control(owner, bit) {
    if (bit) held.set(owner, bit)
    else held.delete(owner)
    bits = 0
    for (const value of held.values()) bits |= value
    for (const button of buttons) button.classList.toggle('held', !!(bits & Number(button.dataset.bit)))
  }
  function releasePointers() {
    // Pointer capture ends when the controls disappear. Keyboard keys
    // remain physically held across pause and retry until keyup or blur.
    for (const owner of held.keys()) if (typeof owner === 'number') held.delete(owner)
    control()
  }
  for (const button of buttons) {
    button.onpointerdown = (e) => {
      if (e.button || phase !== 'run' || paddles.hidden) return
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
    if (e.ctrlKey || e.metaKey || e.altKey || phase === 'loading' || dialog.open || report.open) return
    const code = e.code
    if ((phase === 'run' || phase === 'ready') && keys[code]) {
      e.preventDefault()
      if ((phase === 'ready' || !paddles.hidden) && !e.repeat) control(code, keys[code])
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
    held.clear()
    control()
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
    const awards = goals(run)
    const high = run.score > bestScore
    if (high) {
      bestScore = run.score
      record()
    }
    $('total').firstElementChild.textContent = high ? say('Ny rekord!', 'New record!') : say('Poeng', 'Score')
    $('total').lastElementChild.textContent = number(run.score)
    $('results').querySelector('.best').hidden = high || !bestScore
    $('takeoff').textContent =
      say('Ved hoppkanten', 'At takeoff') +
      ' · ' +
      Math.round(run.speed * 3.6) +
      ' km/h · ' +
      Math.round(run.angle) +
      '°'
    $('hits').textContent = run.events.length
    $('secondary').textContent = run.secondary
    $('topCombo').textContent = run.bestCombo
    $('results').classList.toggle('nordlys', !!run.chimneyAt)
    $('tip').textContent = hint(run, awards)
  }

  function update(run, next) {
    const changed = phase !== next
    if (changed) {
      phase = next
      document.body.dataset.phase = phase
      releasePointers()
      if (phase === 'paused') $('resume').focus({ preventScroll: true })
      if (phase === 'ready') {
        goals(null)
        $('watchBest').hidden = !actions.watchBest
      }
      if (phase === 'run') document.activeElement?.blur()
      if (phase === 'replay') $('replaying').textContent = slowMotion ? slow : replay
      if (phase === 'result' && previousResult !== run) {
        result(run)
        previousResult = run
      }
    }
    if (phase !== 'run' && phase !== 'replay') return
    if (changed || run !== previousRun) {
      delete reward.dataset.cue
      flash?.cancel()
      previousRun = run
      if (!changed && held.size) releasePointers()
      lastScore = lastCombo = lastMultiplier = lastCount = lastChain = undefined
      lastSpeed = lastAngle = lastDistance = undefined
    }
    // Hide steering immediately at the lip, but leave the final speed and
    // angle visible until the first impact switches the HUD over to points.
    const launched = run.jumpAt >= 0
    if (paddles.hidden !== launched) {
      paddles.hidden = launched
      releasePointers()
    }
    const count = run.events.length
    const scoring = count > 0 || run.wallAt > 0 || run.landAt > 0 || run.chimneyAt > 0
    if (approach.hidden !== scoring) {
      approach.hidden = scoring
      points.hidden = !scoring
    }
    if (!scoring) {
      if (!reward.hidden) reward.hidden = true
      const kmh = Math.round(run.speed * 3.6)
      const degrees = Math.round(run.angle)
      const metres = launched ? 0 : Math.max(1, Math.ceil(LIP - run.s))
      if (kmh !== lastSpeed) {
        lastSpeed = kmh
        speed.textContent = kmh
      }
      if (degrees !== lastAngle) {
        lastAngle = degrees
        angle.textContent = degrees + '°'
      }
      if (metres !== lastDistance) {
        lastDistance = metres
        distance.textContent = launched
          ? say('Av gårde!', 'Launched!')
          : metres + say(' m til hoppet', ' m to takeoff')
        progress.style.transform = 'scaleX(' + (1 - metres / (LIP - START)) + ')'
      }
      return
    }
    if (lastScore !== run.score) {
      lastScore = run.score
      score.textContent = number(lastScore)
      if (!reduced && lastScore && flash?.playState !== 'running') {
        flash = score.animate(
          [{ transform: 'scale(1.06)', color: '#ffda56' }, { transform: 'scale(1)', color: 'white' }],
          { duration: 185, easing: 'ease-out' },
        )
      }
    }
    if (lastCount !== count) {
      broken.textContent = number(count)
      secondary.textContent = number(run.secondary)
      if (count && !run.chimneyAt) impact(reward, run.events, lastCount ?? 0, group)
      lastCount = count
    }
    if (lastMultiplier !== run.multiplier) {
      lastMultiplier = run.multiplier
      multiplier.textContent = '×' + factor(lastMultiplier)
    }
    if (lastCombo !== run.combo) {
      lastCombo = run.combo
      points.classList.toggle('hot', lastCombo >= 45)
      series.textContent =
        say('Kjede', 'Combo') +
        ' ' +
        lastCombo +
        (run.platters ? say('  ·  Ribbe ', '  ·  Roasts ') + run.platters + '/' + TABLE.length : '')
    }
    const level = Math.round(run.chain * 100)
    if (lastChain !== level) {
      lastChain = level
      chain.style.transform = 'scaleX(' + level / 100 + ')'
    }
    if (run.chimneyAt) {
      // Don't let delayed debris steal the bonus callout during the launch.
      const sky = run.tick - run.chimneyAt >= ROOF_CUT * HZ
      const cue = sky ? 'sky' : 'hearth'
      if (reward.dataset.cue !== cue) {
        reward.dataset.cue = cue
        reward.firstElementChild.textContent = sky
          ? say('Nordlysbonus', 'Aurora bonus')
          : say('Rett i peisen!', 'Into the fire!')
        reward.lastElementChild.textContent = '+' + number(CHIMNEY_BONUS)
        reward.hidden = false
      }
      return
    }
    const visible = count > 0 && run.tick - run.events[count - 1].tick < HZ * 0.55
    if (reward.hidden === visible) reward.hidden = !visible
  }
  update(null, 'loading')
  return {
    update,
    resolution,
    benchmarkBest,
    benchmarkLabel,
    benchmarkReport,
    mask: () => (phase === 'run' && !paddles.hidden ? bits : 0),
    get muted() {
      return muted
    },
    get music() {
      return music
    },
  }
}
