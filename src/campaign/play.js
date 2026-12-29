import { campaignSound } from './sound.js'
import { fixedStep } from '../core/fixed-step.js'
import { storage } from '../storage.js'
import { versions, village, villageCount, legs, sections, cleared } from './journey.js'
import { partInfo, partIndex, buttons, routes } from './legs.js'
import { icon } from './atlas.js'
import { places, say, number, unlockVillageStop } from './text.js'

const controls = {
  summit: [],
  fork: ['left', 'right'],
  rock: ['left', 'action', 'right'],
  jump: ['up', 'action', 'down'],
  park: ['left', 'right', 'action', 'up', 'down'],
  cafe: ['left', 'right', 'action', 'up', 'down'],
  cabin: ['left', 'right', 'up', 'down'],
  pond: ['left', 'right', 'up', 'down'],
  fjord: ['left', 'right', 'action', 'up', 'down'],
}
const keyMap = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowUp: 'up',
  KeyA: 'left',
  KeyD: 'right',
  KeyS: 'down',
  KeyW: 'up',
  Space: 'action',
}
const arrows = { left: '←', right: '→', down: '↓', up: '↑' }
const sayMap = say('Kart', 'Map')
export async function play({ root, id, go, book, notice, action, checkpoint, failure }) {
  const journey = legs.includes(id)
  const selected = Number(new URL(location.href).searchParams.get('part')) - 1
  const part =
    journey &&
    Number.isInteger(selected) &&
    selected >= 0 &&
    selected < sections &&
    selected <= cleared(book.state, id)
      ? selected
      : partIndex(book.state, id)
  const [name, course, , goal, tip, help] = journey ? partInfo(id, part) : places[id]
  const keysShown = journey ? buttons(id, part) : controls[id]
  root.dataset.leg = journey ? id : ''
  root.dataset.part = String(part)
  const canvas = document.querySelector('#view')
  const button = (key, label, cls = '') =>
    '<button data-do="' + key + '" class="' + cls + '">' + label + '</button>'
  const mapButton = action('map', icon('back') + sayMap)
  root.innerHTML =
    '<div class="panel loading"><small>' +
    course +
    '</small><h1>' +
    name +
    '</h1><p>' +
    goal +
    '</p><progress></progress>' +
    mapButton +
    '</div>'
  const mod = await (id === 'ridge' || id === 'forest'
    ? import('./slopes.js')
    : id === 'kite' || id === 'channel'
      ? import('./crossings.js')
      : id === 'rounds'
        ? import('./rounds.js')
        : id === 'fjord'
          ? import('./fjord.js')
          : village.includes(id) || id === 'pond'
            ? import('./village.js')
            : import('./alpine.js'))
  const effects = campaignSound(id)
  const stage = mod.create(id, part, effects)
  canvas.hidden = false
  canvas.ariaLabel = name
  await stage.load(canvas)
  let phase = 'ready',
    demo = false,
    pin = 0,
    side = 1,
    record,
    result,
    misses = 0,
    time = 0,
    last = 0
  let sound = storage.getItem('sound') !== 'off'
  const clock = fixedStep(1 / 120, 16),
    held = new Map(),
    taps = new Set()
  const labels = {
    ...arrows,
    action:
      id === 'rounds'
        ? part === 1
          ? say('Hent', 'Pick up')
          : say('Lever', 'Hand over')
        : id === 'jump'
          ? say('Sats', 'Push')
          : say('Hopp', 'Jump'),
  }
  const guideButton = () =>
    '<button data-do="guide" aria-pressed="' +
    book.state.guided +
    '">' +
    say('Hjelp', 'Guided') +
    ' · ' +
    (book.state.guided ? say('På', 'On') : say('Av', 'Off')) +
    '</button>'
  const soundButton = () =>
    button('sound', say('Lyd', 'Sound') + ' · ' + (sound ? say('På', 'On') : say('Av', 'Off')))
  const demoButton = () =>
    id === 'fork'
      ? button('leftDemo', say('Vis stup', 'Show Drop')) + button('demo', say('Vis pudder', 'Show Powder'))
      : button('demo', say('Vis spor', 'Show line'))
  const hint = () => (book.state.guided && help ? help : tip)
  const directions =
    id === 'fork'
      ? '<div class="directions"><b>← ' +
        say('Stup', 'Drop') +
        '<span>' +
        places.jump[0] +
        '</span></b><b>' +
        say('Pudder', 'Powder') +
        ' →<span>' +
        places.rock[0] +
        '</span></b></div>'
      : '<p>' + goal + '</p>'
  const keys = keysShown.includes('action')
    ? '<span class="spaceKey">' + say('Mellomrom', 'Space') + ' · ' + labels.action + '</span>'
    : ''
  function clear() {
    held.clear()
    taps.clear()
    root.querySelectorAll('.held').forEach((b) => b.classList.remove('held'))
    clock.reset()
    last = 0
  }
  function updateBalance() {
    const rail = root.querySelector('.trimRail')
    const offset = stage.balance()
    rail.hidden = offset === null
    // One unit is the tolerance used by the tip cue. The green
    // band extends one unit either side of the rail's midpoint.
    if (!rail.hidden)
      rail.querySelector('i').style.left = 50 + Math.max(-49, Math.min(49, 12.5 * offset)) + '%'
  }
  function screen() {
    clear()
    root.dataset.phase = phase
    root.dataset.demo = String(demo)
    const cue = '<output class="cue"></output>'
    const status = stage.balance
      ? '<div class="trimStatus">' + cue + '<div hidden class="trimRail">' +
        say('Lav', 'Low') + '<span><i></i></span>' + say('Høy', 'High') + '</div></div>'
      : cue
    const menu = '<div class="tools">' + mapButton + soundButton() + '</div>'
    const notes = directions + '<p class="hint">' + hint() + '</p>' + keys
    const options = '<div class="choices">' + guideButton() + demoButton() + '</div>'
    const warning = notice() ? '<div class="warning">' + notice() + '</div>' : ''
    if (phase === 'ready') {
      const adjustable = id === 'summit' || id === 'jump'
      const dial = adjustable
        ? '<div class="dial">' +
          button('minus', '−') +
          '<output>' +
          (id === 'jump' ? say('Bom ', 'Gate ') + (pin + 10) : number(pin * 8, 0) + ' cm') +
          '</output>' +
          button('plus', '+') +
          '</div>'
        : ''
      root.innerHTML =
        menu +
        '<section class="panel ready"><small>' +
        course +
        '</small><h1>' +
        name +
        '</h1>' +
        notes +
        dial +
        button(
          'start',
          journey ? say('Start etappen', 'Start section') : say('Slipp hopperen', 'Release skier'),
          'primary',
        ) +
        options +
        warning +
        '</section>'
    } else if (phase === 'run') {
      const pad = keysShown
        .map(
          (key) =>
            '<button aria-label="' + labels[key] + '" data-pad="' + key + '">' + labels[key] + '</button>',
        )
        .join('')
      root.innerHTML =
        '<div class="tools running"><strong>' +
        (demo ? say('Visning', 'Preview') : journey ? course : name) +
        '</strong>' +
        button('pause', icon('pause')) +
        '</div>' +
        status +
        (stage.feedback ? '<output class="gateFeedback"></output>' : '') +
        (journey
          ? '<progress class="courseProgress" aria-label="' + course + '" max="1" value="0"></progress>'
          : '') +
        (stage.canClaim && !demo
          ? '<button hidden data-do="claim" class="claim">' +
            say('Ta stempelet', 'Take stamp') +
            '<span class="spaceKey"> · Enter</span></button>'
          : '') +
        (demo
          ? button('back', say('Avslutt visning', 'End preview'), 'exitDemo')
          : '<div class="pad">' + pad + '</div>')
      root.querySelector('[data-do="pause"]').ariaLabel = say('Pause', 'Pause')
    } else if (phase === 'pause') {
      const panel = stage.panelLeft?.() ? 'panel onLeft' : 'panel'
      root.innerHTML =
        (journey || stage.balance ? status : '') +
        '<section class="' + panel + '"><div class="pauseIntro"><small>' +
        name +
        '</small><h1>Pause</h1>' +
        notes +
        '</div>' +
        button('resume', say('Fortsett', 'Resume'), 'primary') +
        '<div class="choices">' +
        button('back', say('Ny start', 'Restart')) +
        soundButton() +
        '</div>' +
        options +
        '<div class="choices">' +
        mapButton +
        action('home', say('Lagre og avslutt', 'Save and leave')) +
        '</div>' +
        warning +
        '</section>'
      if (journey || stage.balance) root.querySelector('.cue').textContent = stage.hud()
      if (stage.balance) updateBalance()
    } else {
      const won = result.won && !demo
      const next = book.state.active
      const continueLeg = won && journey && part + 1 < sections
      const firstVillage = won && village.includes(id) && villageCount(book.state) === 1
      const ferry = won && id === 'fjord'
      const heading = demo
        ? say('Prøv selv', 'Your turn')
        : ferry
          ? say('Posten er framme!', 'Mail delivered!')
          : won && journey
            ? say('Framme!', 'Made it!')
            : won
              ? say('Stemplet!', 'Stamped!')
              : say('Prøv igjen', 'Try again')
      const label = continueLeg
        ? partInfo(id, part + 1)[0]
        : routes[next]
          ? routes[next].name
          : ferry || next === 'card'
            ? say('Se postkort', 'View postcard')
            : next === 'village'
              ? firstVillage
                ? say('Velg et annet sted', 'Choose another stop')
                : say('Velg i bygda', 'Choose a village stop')
              : places[next]?.[0]
      const onward = continueLeg
        ? id + '@' + (part + 2)
        : ferry || next === 'card'
          ? 'card'
          : next === 'village'
            ? 'map'
            : next
      const landing = ferry
        ? '<div class="delivery" aria-hidden="true">' + icon('letter') + icon('fjord') + '</div>'
        : ''
      root.innerHTML =
        menu +
        '<section class="panel recap ' +
        (stage.panelLeft?.() ? 'onLeft ' : '') +
        (won ? 'success' : '') +
        '">' +
        landing +
        (won ? '<div class="stamp">' + icon(journey ? 'check' : id) + '</div>' : '') +
        '<small>' +
        name +
        '</small><h1>' +
        heading +
        '</h1><p>' +
        (firstVillage ? 'Fjellvik · 1/2 · ' : '') +
        result.detail +
        '</p>' +
        (firstVillage && next === 'rounds' ? '<p>' + unlockVillageStop + '</p>' : '') +
        (won
          ? action(onward, label + ' →', 'primary') +
            button('back', say('Spill igjen', 'Play again'), 'plain')
          : (demo
              ? button('back', say('Til start', 'Back to start'), 'primary')
              : button('start', say('Nytt forsøk', 'Retry'), 'primary') +
                button('back', say('Til start', 'Back to start'), 'plain') +
                '<p class="hint">' +
                hint() +
                '</p>' +
                keys) +
            (misses > 1 && !book.state.guided
              ? '<p>' + say('Slå på hjelp for et enklere forsøk.', 'Try Guided for extra help.') + '</p>'
              : '') +
            options) +
        warning +
        '</section>'
    }
    root.querySelector('.primary')?.focus({ preventScroll: true })
  }
  function silence() {
    stage.silence?.()
    effects.stop()
  }
  function listen() {
    const ctx = stage.audio?.(sound)
    if (sound) effects.start(ctx)
  }
  function reset() {
    silence()
    demo = false
    phase = 'ready'
    time = 0
    stage.reset(journey ? part : pin)
    screen()
  }
  function launch(preview = false, direction = 1) {
    silence()
    demo = preview
    side = direction
    stage.reset(journey ? part : demo ? 0 : pin)
    record = book.attempt(id, versions[id], demo, part)
    time = 0
    phase = 'run'
    listen()
    effects.paper(false)
    screen()
  }
  function pause() {
    if (phase !== 'run') return effects.stop()
    silence()
    phase = 'pause'
    screen()
  }
  function resume() {
    phase = 'run'
    listen()
    screen()
  }
  function adjust(dir) {
    pin = Math.max(-9, Math.min(9, pin + dir * (id === 'jump' ? 1 : 0.125)))
    stage.reset(journey ? part : pin)
    screen()
  }
  root.addEventListener('click', (e) => {
    const choice = e.target.closest('[data-do]')?.dataset.do
    switch (choice) {
      case 'start':
        launch()
        break
      case 'claim':
        taps.add('claim')
        break
      case 'pause':
        pause()
        break
      case 'resume':
        resume()
        break
      case 'back':
        reset()
        break
      case 'demo':
        launch(true)
        break
      case 'leftDemo':
        launch(true, -1)
        break
      case 'minus':
        adjust(-1)
        break
      case 'plus':
        adjust(1)
        break
      case 'guide':
        book.guide(!book.state.guided)
        checkpoint()
        screen()
        break
      case 'sound':
        sound = !sound
        if (!sound) silence()
        storage.setItem('sound', sound ? 'on' : 'off')
        screen()
        break
    }
  })
  function press(source, key) {
    held.set(source, key)
    taps.add(key)
    root.querySelector('[data-pad="' + key + '"]')?.classList.add('held')
  }
  function release(source) {
    const key = held.get(source)
    held.delete(source)
    if (![...held.values()].includes(key))
      root.querySelector('[data-pad="' + key + '"]')?.classList.remove('held')
  }
  // A finger may still be holding a pad when the result replaces it.
  // Ignore the click synthesized on release over a newly revealed button.
  let pressedPad = false
  root.addEventListener(
    'click',
    (e) => {
      if (pressedPad && e.detail > 0 && !e.target.closest('[data-pad]')) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true,
  )
  root.addEventListener('pointerdown', (e) => {
    pressedPad = !!e.target.closest('[data-pad]')
    const pad = e.target.closest('[data-pad]')
    if (!pad) return
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    press(e.pointerId, pad.dataset.pad)
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    root.addEventListener(type, (e) => release(e.pointerId))
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    const key = id === 'forest' && part > 0 && keyMap[e.code] === 'up' ? 'action' : keyMap[e.code]
    if (phase === 'run' && key) {
      e.preventDefault()
      if (!demo && !e.repeat) press(e.code, key)
    } else if (e.repeat) return
    else if (
      phase === 'run' &&
      !demo &&
      e.code === 'Enter' &&
      stage.canClaim?.() &&
      !e.target.closest?.('button')
    ) {
      e.preventDefault()
      taps.add('claim')
    } else if (e.code === 'Escape') phase === 'run' ? pause() : phase === 'pause' ? resume() : go('map')
    else if (e.code === 'KeyR') reset()
    else if (phase === 'ready' && ['summit', 'jump'].includes(id) && ['left', 'right'].includes(key))
      adjust(key === 'left' ? -1 : 1)
  })
  addEventListener('keyup', (e) => release(e.code))
  addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  function animate(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.12) : 0
    last = now
    if (phase !== 'pause') time += dt
    if (phase === 'run') {
      clock.add(dt)
      const input = { guided: book.state.guided, demo, side }
      for (const k of held.values()) if (k !== 'action') input[k] = true
      while (clock.due()) {
        clock.consume()
        const outcome = stage.step(
          taps.size
            ? Object.assign({ ...input }, Object.fromEntries([...taps].map((k) => [k, true])))
            : input,
        )
        taps.clear()
        if (outcome) {
          result = outcome
          phase = 'result'
          stage.silence?.()
          if (!demo && !result.won) misses++
          checkpoint(record(result))
          screen()
          if (demo) effects.stop()
          else effects.finish(result.won, journey)
          break
        }
      }
      const cue = root.querySelector('.cue')
      if (cue) {
        if (stage.balance) updateBalance()
        if (journey) root.querySelector('.courseProgress').value = stage.progress()
        if (id === 'rounds' && !demo) {
          const action = root.querySelector('[data-pad=action]')
          const label = stage.actionLabel()
          if (action.textContent !== label) {
            action.textContent = label
            action.ariaLabel = label
          }
        }
        if (stage.canClaim && !demo) root.querySelector('[data-do=claim]').hidden = !stage.canClaim()
        if (stage.feedback) {
          const badge = root.querySelector('.gateFeedback')
          const result = stage.feedback()
          const label = result?.text ?? ''
          if (badge.textContent !== label) {
            badge.textContent = label
            badge.classList.toggle('hit', !!result?.hit)
          }
        }
        const text = stage.hud()
        if (cue.textContent !== text) cue.textContent = text
      }
    }
    if (phase !== 'pause') stage.draw(phase, time, dt)
    requestAnimationFrame(frame)
  }
  function frame(now) {
    try {
      animate(now)
    } catch (error) {
      silence()
      failure(error)
    }
  }
  reset()
  requestAnimationFrame(frame)
}
