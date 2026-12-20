import { storage } from '../storage.js'
import { language, t as tr } from '../i18n.js'
import { METRE } from '../physics.js'
import { todayOslo } from '../habit.js'
import { EVENTS, FORMATS, HZ, GATES } from './physics.js'
import {
  advanceGoals,
  eventOfDay,
  formatOfDay,
  forkPreview,
  practiceTarget,
  routeOf,
  gateReport,
  replayDriver,
  verifyReplay,
} from './challenge.js'

export const tourWords = {
  'Velg løype': 'Choose course',
  'Vis rekordsporet': 'Show personal ghost',
  'Bytt løype': 'Switch course',
  'Velg øvelse': 'Choose event',
  'Velg rekordspor': 'Choose ghost',
  'Øving uten lagring': 'Unranked practice',
  'Prøv porten igjen': 'Retry gate',
  'Til resultatet': 'Back to result',
  'På lokale løyper velger du gul eller blå port to ganger. Øvelsen bestemmer bonusen. Tiden ved blått er et anslag mot gul linje. Bare Klassisk teller på topplisten.':
    'On local courses, choose yellow or blue at two forks. The event sets the bonus. The blue time estimates the difference from yellow. Only Classic counts on the leaderboard.',
}
const $ = (id) => document.getElementById(id)
const copy = (nb, en) => (language === 'nb' ? nb : en)
const n = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format
const cmFromCentre = (x) => n(Math.abs(x) * METRE * 100)
const signed = (x) => (x > 0 ? '+' : '') + n(x)
const titles = {
  classic: copy('Klassisk', 'Classic'),
  bay: copy('Solvika', 'Sunny Bay'),
  inlet: copy('Sundet', 'The Narrows'),
  cape: copy('Neset', 'The Cape'),
}

const formats = {
  open: [
    copy('Åpen', 'Open'),
    copy('Blå port gir +25 p. Gul er smalere.', 'Blue gate +25 pts. Yellow is narrower.'),
  ],
  sprint: [
    copy('Sprint', 'Sprint'),
    copy(
      'Kryss vannet før 12 s. +50 p per tidel spart.',
      'Clear the pond before 12 s. Each tenth saved adds 50 pts.',
    ),
  ],
  precision: [
    copy('Presisjon', 'Precision'),
    copy(
      'Blink i veivalg gir +125 p på blått, +50 p på gult.',
      'At forks, a bullseye adds 125 pts on blue or 50 on yellow.',
    ),
  ],
  BY: [
    copy('Blå → gul', 'Blue → yellow'),
    copy(
      'Først blå, så gul. +125 p per blink i rett farge.',
      'Blue first, then yellow. Each matching bullseye adds 125 pts.',
    ),
  ],
  YB: [
    copy('Gul → blå', 'Yellow → blue'),
    copy(
      'Først gul, så blå. +125 p per blink i rett farge.',
      'Yellow first, then blue. Each matching bullseye adds 125 pts.',
    ),
  ],
}
const routeLabel = (route) =>
  route
    .split('')
    .map((c) => (c === 'B' ? copy('Blå', 'Blue') : copy('Gul', 'Yellow')))
    .join(' → ')
const seconds = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format

export function pondTour() {
  const select = $('pondLayout')
  const day = todayOslo()
  const today = eventOfDay(day)
  const featured = formatOfDay(day)
  const event = $('pondFormat')
  const route = $('pondRoute')
  for (const key of [featured, ...FORMATS.filter((k) => k !== featured), 'open']) {
    event.add(new Option(formats[key][0] + (key === featured ? copy(' · Dagens', ' · Today') : ''), key))
  }
  const format = () => (select.value === 'classic' ? 'open' : event.value)
  for (const key of ['classic', today, ...EVENTS.filter((id) => id !== today)]) {
    const tag =
      key === today ? copy('Dagens', 'Today') : key === 'classic' ? tr('Toppliste') : copy('Lokal', 'Local')
    select.add(new Option(titles[key] + ' · ' + tag, key))
  }
  let film, best, progress, key, medals, routesKey
  const ghosts = new Map()
  const opponent = () => ghosts.get(route.value)?.run ?? best
  function read(id) {
    try {
      return JSON.parse(storage.getItem(id))
    } catch {
      return null
    }
  }
  function target() {
    if (!progress.crossed) return copy('1/3 · Kom over vannet', '1/3 · Reach the far bank')
    if (!progress.clean) return copy('2/3 · Fem blink og i mål', '2/3 · Finish with five bullseyes')
    if (progress.beaten) return copy('3/3 ✓ Alle tre mål nådd', '3/3 ✓ All three goals complete')
    if (progress.clean === select.value)
      return copy('3/3 · Slå rekordsporet i en annen løype', '3/3 · Beat your ghost on another course')
    if (!best) return copy('3/3 · Sett et rekordspor her først', '3/3 · Set a ghost here first')
    return copy('3/3 · Slå rekordsporet og fullfør', '3/3 · Beat your ghost and finish')
  }
  function load(player) {
    const course = select.value
    const rule = format()
    event.hidden = course === 'classic'
    key =
      rule === 'open'
        ? 'pond-film-v1-' + course + '-' + player
        : 'pond-film-v2-' + rule + '-' + course + '-' + player
    routesKey = 'pond-routes-v1-' + rule + '-' + course + '-' + player
    medals = 'pond-goals-v1-' + player
    progress = read(medals) || {}
    film = read(key)
    best = verifyReplay(course, film, rule)
    $('goal').textContent = target()
    $('ghostToggle').hidden = !best
    $('layoutHint').textContent = event.hidden
      ? copy('Treff de gule portene for å bygge en serie.', 'Chain the yellow gates for a higher score.')
      : formats[rule][1]
    const last = route.value
    ghosts.clear()
    route.replaceChildren()
    if (!event.hidden && best) {
      const saved = read(routesKey)
      for (const line of ['YY', 'YB', 'BY', 'BB']) {
        const tape = saved?.[line]
        const run = verifyReplay(course, tape, rule)
        if (run?.success && routeOf(run) === line) ghosts.set(line, { film: tape, run })
      }
      if (best.success) ghosts.set(routeOf(best), { film, run: best })
      for (const [line, { run }] of ghosts) {
        route.add(
          new Option(
            routeLabel(line) + ' · ' + seconds(run.exitAt / HZ) + ' s · ' + n(run.score) + ' p',
            line,
          ),
        )
      }
      if (!best.success) route.add(new Option(copy('Beste forsøk', 'Best attempt'), ''))
      route.value = ghosts.has(last) ? last : best.success ? routeOf(best) : ''
    }
    route.hidden = route.options.length < 1
    route.disabled = !$('raceGhost').checked
    $('raceGhost').onchange = () => {
      route.disabled = !$('raceGhost').checked
    }
    return best?.score || 0
  }
  function summary(run, inputs) {
    const course = select.value
    const replay = { course, format: format(), inputs, ticks: run.tick, score: run.score }
    const verified = verifyReplay(course, replay, format())
    const rows = gateReport(run, opponent())
    const focus = practiceTarget(run, rows)
    const centers = rows.filter((x) => x.center).length
    $('gateStats').hidden = !rows.length
    $('gateSummary').textContent =
      centers + '/' + GATES.length + copy(' blink · Se portene', ' bullseyes · Gate details')
    const old = opponent()
    const caption = document.createElement('div')
    caption.textContent =
      copy('Avvik fra midten · Poeng', 'Offset from centre · Points') +
      (old ? copy(' (mot spor)', ' (vs ghost)') : '')
    $('gateRows').replaceChildren(
      caption,
      ...rows.map((g) => {
        const line = document.createElement('div')
        const cm = cmFromCentre(g.offset)
        const label = g.center ? '◎' : g.hit ? '✓' : '×'
        line.textContent = [
          g.index + 1,
          label,
          g.bank ? copy('Blå', 'Blue') : '',
          (g.offset < 0 ? '← ' : '→ ') + cm + ' cm',
          g.points + ' p',
          old ? '(' + signed(g.delta) + ')' : '',
        ]
          .filter(Boolean)
          .join('   ')
        return line
      }),
    )
    if (focus?.extra && !focus.hit) {
      const note = document.createElement('div')
      note.textContent = copy('Mulig gevinst inkluderer serien.', 'Potential gain includes the chain bonus.')
      $('gateRows').append(note)
    }
    $('reviewGate').hidden = !focus
    $('trainGate').hidden = !focus || !verified
    if (focus) {
      const colour = focus.bank ? copy('blå', 'blue') : copy('gul', 'yellow')
      $('trainGate').textContent =
        copy('Øv på port ', 'Practice gate ') +
        (focus.index + 1) +
        ' · ' +
        colour +
        ' · +' +
        n(focus.extra) +
        ' p'
      const side = focus.offset < 0 ? copy('til høyre', 'right') : copy('til venstre', 'left')
      const hint =
        copy('Port ', 'Gate ') +
        (focus.index + 1) +
        copy(' · Sikt ', ' · Aim ') +
        cmFromCentre(focus.offset) +
        ' cm ' +
        side +
        ' (+' +
        focus.extra +
        ' p)'
      if (!run.crash) $('advice').textContent = hint
      $('reviewGate').textContent =
        '▶ ' + (run.crash ? hint : copy('Se port ', 'Review gate ') + (focus.index + 1))
    }
    if (run.success && centers === GATES.length) {
      $('advice').textContent =
        copy('Fem blink! ', 'Five bullseyes! ') +
        (focus
          ? $('advice').textContent
          : (routeOf(run) ? routeLabel(routeOf(run)) + ' · ' : '') + seconds(run.exitAt / HZ) + ' s')
    }
    if (verified) {
      const line = routeOf(run)
      if (line && verified.success && verified.score > (ghosts.get(line)?.run.score ?? 0)) {
        ghosts.set(line, { film: replay, run: verified })
        storage.setItem(
          routesKey,
          JSON.stringify(Object.fromEntries([...ghosts].map(([k, v]) => [k, v.film]))),
        )
      }
      progress = advanceGoals(progress, verified, best)
      storage.setItem(medals, JSON.stringify(progress))
      if (!best || run.score > best.score) {
        storage.setItem(key, JSON.stringify(replay))
        best = verified
        film = replay
      }
    }
    $('progressGoal').textContent = target()
    return { focus, verified }
  }
  let lastRun, lastGate
  function cue(run) {
    const i = run.crash ? -1 : run.results.length
    if (lastRun === run && i === lastGate) return
    lastRun = run
    lastGate = i
    const preview = forkPreview(run, i)
    const el = $('forkCue')
    el.hidden = !preview
    if (!preview) return
    const { yellow, blue, seconds: cost, blueLeft } = preview
    const y = document.createElement('b')
    const b = document.createElement('strong')
    y.textContent = copy('Gul', 'Yellow') + ' +' + yellow
    b.textContent =
      (blueLeft ? '← ' : '→ ') +
      copy('Blå', 'Blue') +
      ' +' +
      blue +
      '  ≈ ' +
      (cost > 0 ? '+' : '') +
      seconds(cost) +
      ' s'
    el.replaceChildren(y, '  ·  ', b)
  }
  return {
    format,
    cue,
    load,
    summary,
    ghost: () =>
      best && $('raceGhost').checked
        ? replayDriver(select.value, (ghosts.get(route.value)?.film ?? film).inputs, format())
        : null,
  }
}
