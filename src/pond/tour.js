import { storage } from '../storage.js'
import { language, t as tr } from '../i18n.js'
import { METRE } from '../physics.js'
import { todayOslo } from '../habit.js'
import { EVENTS, BANK_BONUS, GATES } from './physics.js'
import { advanceGoals, eventOfDay, gateReport, replayDriver, verifyReplay } from './challenge.js'

export const tourWords = {
  'Velg løype': 'Choose course',
  'Vis rekordsporet': 'Show personal ghost',
  'Bytt løype': 'Switch course',
  'Lokale løyper har to veivalg. Ta den smale gule porten eller gå bredt mellom de blå bøyene for 25 ekstra poeng. Dagens løype skifter hver dag. Bare Klassisk teller på topplisten.':
    'Local courses have two forks. Take the narrow yellow gate or swing wide between blue buoys for 25 extra points. The featured course changes daily. Only Classic counts on the leaderboard.',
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

export function pondTour() {
  const select = $('pondLayout')
  const today = eventOfDay(todayOslo())
  for (const key of ['classic', today, ...EVENTS.filter((id) => id !== today)]) {
    const tag =
      key === today ? copy('Dagens', 'Today') : key === 'classic' ? tr('Toppliste') : copy('Lokal', 'Local')
    select.add(new Option(titles[key] + ' · ' + tag, key))
  }
  let film, best, progress, key, medals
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
    key = 'pond-film-v1-' + course + '-' + player
    medals = 'pond-goals-v1-' + player
    progress = read(medals) || {}
    film = read(key)
    best = verifyReplay(course, film)
    $('goal').textContent = target()
    $('ghostToggle').hidden = !best
    $('layoutHint').textContent =
      course === 'classic'
        ? copy('Treff de gule portene for å bygge en serie.', 'Chain the yellow gates for a higher score.')
        : copy(
            'Kun lokalt · Ta den smale gule porten eller gå bredt på blått for +',
            'Local only · Cut through yellow or swing wide through blue for +',
          ) + BANK_BONUS
    return best?.score || 0
  }
  function summary(run, inputs) {
    const course = select.value
    const replay = { course, inputs, ticks: run.tick, score: run.score }
    const verified = verifyReplay(course, replay)
    const rows = gateReport(run, best)
    const focus = rows.reduce((a, b) => (b.extra > (a?.extra || 0) ? b : a), null)
    const centers = rows.filter((x) => x.center).length
    $('gateStats').hidden = !rows.length
    $('gateSummary').textContent =
      centers + '/' + GATES.length + copy(' blink · Se portene', ' bullseyes · Gate details')
    const old = best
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
    if (focus) {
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
    if (verified) {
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
  return {
    load,
    summary,
    ghost: () => (best && $('raceGhost').checked ? replayDriver(select.value, film.inputs) : null),
  }
}
