import { language, decimal, t } from './i18n.js'
import { HILL, styleMarks } from './jump.js'
import { venue, venues, short } from './jump-hills.js'
import { cmToEdge, timingPhase } from './timing.js'
import { jumpProgress, ghostTape, touchdown } from './jump-cup.js'
import { formatPoints } from './jump-score.js'

const text = (no, en) => (language === 'en' ? en : no)
const points = (amount) => formatPoints(amount, decimal) + ' p'
const degrees = (rad) => Math.round((rad * 180) / Math.PI) + '°'
const $ = (id) => document.getElementById(id)
const { hill, cup, practice } = venue

export function landingGuide(run) {
  const future = touchdown(run)
  if (!future) return null
  const good = Math.abs(future.error) < 0.05
  return {
    label: '↘ ' + degrees(future.error),
    cue: good
      ? text('Parallell · slipp', 'Aligned · release')
      : future.error < 0
        ? text('Løft tuppen', 'Raise tip')
        : text('Senk tuppen', 'Lower tip'),
    good,
  }
}

export function advice(run) {
  const gap = run.trigger === null ? null : cmToEdge(run.trigger)
  if (gap === null) return t('Prøv å satse 10 cm før kanten.')
  if (timingPhase(gap) === 'early') return t('Sats litt senere, rundt 10 cm før kanten.')
  if (timingPhase(gap) === 'late') return t('Sats litt tidligere, rundt 10 cm før kanten.')
  if (run.impact > 15.25 * Math.sqrt(HILL)) return t('Prøv én bom lavere for en mykere landing.')
  if (run.error < -0.05) return text('Løft tuppen litt før landing.', 'Raise the tip just before landing.')
  if (run.error > 0.05) return text('Senk tuppen litt før landing.', 'Lower the tip just before landing.')
  if (run.trimLoss > 0.2 * run.airSteps)
    return text('Hold 15° i svevet før du retter inn skien.', 'Hold 15° in flight before aligning the ski.')
  return text('God vinkel mot bakken!', 'Nice alignment with the slope!')
}

export function technique(run) {
  const marks = styleMarks(run)
  const gap = run.trigger === null ? t('Uten sats') : t('Sats ') + Math.round(cmToEdge(run.trigger)) + ' cm'
  const heading = t('Bom ') + run.gate + ' · ' + gap + ' · ↘ ' + degrees(run.error)
  const breakdown = marks
    ? text('Sats ', 'Takeoff ') +
      marks.takeoff +
      text(' · Svev ', ' · Flight ') +
      marks.flight +
      text(' · Landing ', ' · Landing ') +
      marks.landing
    : ''
  return [heading, breakdown.replaceAll('.', decimal), advice(run)].filter(Boolean).join('\n')
}

export function jumpUI() {
  const progress = jumpProgress()
  const box = document.createElement('section')
  box.id = 'jumpHills'
  box.setAttribute('aria-label', text('Velg hoppbakke', 'Select a hill'))
  const tabs = document.createElement('div')
  const brief = document.createElement('p')
  const badges = document.createElement('small')
  box.append(tabs, brief, badges)
  const label = (hill.k / 100).toString().replace('.', decimal) + ' m'
  const ranking = text('Lokalt', 'Local')
  const aim =
    hill === short
      ? text('Treff 2,5 m · −0,6 p/cm fra streken', 'Hit 2.5 m · −0.6 pts/cm off target')
      : text('Passer ', 'Clear ') + label + text(' · +0,3 p/cm', ' · +0.3 pts/cm')
  const links = [...venues.map((h) => [h, cup, h.name, hill === h]), [hill, !cup, 'Cup ×2', cup]]
  for (const [h, active, name, current] of links) {
    const a = document.createElement('a')
    const url = new URL('/', location.href)
    url.searchParams.set('hopp', '')
    if (h.id !== 'classic') url.searchParams.set('hill', h.id)
    if (active) url.searchParams.set('cup', '1')
    for (const key of ['renderer', 'grafikk', 'vaer']) {
      const value = new URLSearchParams(location.search).get(key)
      if (value) url.searchParams.set(key, value)
    }
    url.hash = 'fortsett'
    a.href = url.href
    a.textContent = name
    if (current) a.setAttribute('aria-current', 'true')
    if (h === hill && active === cup) a.removeAttribute('href')
    if (name === 'Cup ×2')
      a.ariaLabel = cup
        ? text('Avslutt cupen', 'Exit cup')
        : text('To hopp mot en rival', 'Two jumps against a rival')
    tabs.append(a)
  }
  if (!document.body.dataset.target) $('setup').append(box)
  document.querySelector('.record use').setAttribute('href', '#trophy')
  const scoreline = document.createElement('p')
  scoreline.id = 'cupScore'
  scoreline.hidden = !cup
  $('duelResult').after(scoreline)
  if (practice) {
    document.querySelector('.meta').textContent = hill.name + ' · ' + ranking
    $('ranking').hidden = $('fallRank').hidden = true
    $('modeHelp').querySelector('p').textContent =
      aim + '. ' + text('Lokal trening uten toppliste.', 'Local practice, no public records.')
  }
  const help = document.createElement('p')
  help.textContent = text(
    'Følg 15° i luften. Ved ↘ viser vi forventet vinkel mot bakken. Sikt mot 0°. Tre merker per bakke for K-linjen (±5 cm på Blinken), 45 stilpoeng og to cuphopp innen 10 cm av hverandre. I cupen teller begge hopp. Fall gir null.',
    'Hold 15° in flight. At ↘ aim for 0° relative to the slope. Earn three badges per hill for reaching K (within 5 cm on Blinken), 45 style points and two cup landings within 10 cm. Both cup jumps count. Falls score zero.',
  )
  $('modeHelp').append(help)
  function ready() {
    const need = progress.ready()
    const ghost = ghostTape.current
    const rival = text('Rival ', 'Rival ') + (ghost ? points(ghost.total) : '')
    const goal = (hill === short ? text('Treff ', 'Hit ') : 'K ') + label
    brief.textContent = cup
      ? (need === null ? '1/2 · ' + rival : '2/2 · ' + text('Trenger ', 'Need ') + points(need)) +
        ' · ' +
        goal
      : aim + (ghost ? ' · ' + text('Egen ', 'PB ') + points(ghost.total) : '')
    badges.textContent = [
      hill === short ? '±5 cm' : 'K',
      text('Stil 45', 'Style 45'),
      text('Jevn cup', 'Steady cup'),
    ]
      .map((name, i) => (progress.earned & (1 << i) ? '★ ' : '☆ ') + name)
      .join('   ')
  }
  function finish(run, score, inputs, personal) {
    const round = progress.finish(run, score, inputs, personal)
    if (!round) return
    const outcome =
      round.total === round.rival
        ? text('Uavgjort', 'Draw')
        : round.total > round.rival
          ? text('Du vant cupen!', 'Cup won!')
          : text('Rivalen vant', 'Rival won')
    scoreline.textContent =
      (round.first ? text('Første hopp', 'First jump') : outcome) +
      ' · ' +
      points(round.total) +
      ' / ' +
      points(round.rival) +
      (round.first ? text(' · Neste mål ', ' · Next target ') + points(round.need) : '')
    $('again').textContent = round.first ? text('Hopp 2 av 2', 'Jump 2 of 2') : text('Ny cup', 'Rematch')
  }
  ready()
  return { ready, finish }
}
