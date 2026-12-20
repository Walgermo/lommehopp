import { hillLink } from './mode-picker.js'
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
  const levels = document.createElement('div')
  levels.id = 'cupLevels'
  const plan = document.createElement('p')
  plan.id = 'cupLine'
  plan.setAttribute('aria-live', 'polite')
  let gate = 10
  box.append(tabs, brief, badges)
  if (cup) {
    box.classList.add('cup')
    box.append(levels, plan)
    for (const [level, name] of [
      ['open', text('Vanlig', 'Open')],
      ['expert', text('Ekspert', 'Expert')],
      ['personal', text('Mot egen rekord', 'Race my best')],
    ]) {
      const option = document.createElement('button')
      option.type = 'button'
      option.dataset.level = level
      option.textContent = name
      option.onclick = () => {
        if (progress.level === level) return
        progress.select(level)
        preview(gate)
      }
      levels.append(option)
    }
  }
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
    hillLink(a, url)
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
  const rematch = document.createElement('button')
  rematch.id = 'cupRematch'
  rematch.textContent = text('Ny cup', 'Rematch')
  rematch.hidden = true
  rematch.onclick = () => {
    progress.restart()
    $('again').click()
  }
  if (cup) $('again').after(rematch)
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
  if (cup)
    help.append(
      text(
        ' Bomlinjen viser et mulig hopp med sats 10 cm før kanten. Høyere bom gir lengre svev, men hardere landing. Mot egen rekord møter du ditt beste lokale hopp to ganger. Stiloppdrag endrer ikke cupresultatet.',
        ' The gate example uses a takeoff 10 cm before the edge. Higher gates give more distance but harder landings. Choose Race my best to face your top local jump twice. Style goals never change the cup score.',
      ),
    )
  $('modeHelp').append(help)
  function goalText(goal) {
    if (goal.style) return text('Stilmål ', 'Style goal ') + points(goal.style)
    if (!goal.need) return text('Du leder', 'Lead secured')
    return text('For seier ', 'To win ') + points(goal.need)
  }
  function preview(next) {
    if (!cup) return
    gate = next
    const game = progress.cup
    const goal = game.goal
    const example = game.preview(gate)
    levels.hidden = !!goal
    for (const b of levels.children) {
      b.hidden = b.dataset.level === 'personal' && !progress.hasPersonal
      b.setAttribute('aria-pressed', b.dataset.level === progress.level)
    }
    const rival = text('Rival ', 'Rival ') + points(game.ghost.total)
    const target = hill === short ? text('Treff ', 'Hit ') : 'K '
    brief.textContent = goal
      ? '2/2 · ' +
        goalText(goal) +
        (goal.need > example.total ? text(' · Prøv bom ', ' · Try gate ') + goal.gate : '')
      : '1/2 · ' + rival + ' · ' + target + label
    plan.textContent =
      text('Bom ', 'Gate ') +
      gate +
      ' · ' +
      example.cm +
      text(' cm · stil ', ' cm · style ') +
      formatPoints(example.style, decimal) +
      ' → ' +
      points(example.total)
    plan.classList.toggle('enough', !!goal?.need && goal.need <= example.total)
  }
  function ready() {
    progress.ready()
    const ghost = ghostTape.current
    if (cup) preview(gate)
    else brief.textContent = aim + (ghost ? ' · ' + text('Egen ', 'PB ') + points(ghost.total) : '')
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
      (round.first ? ' · ' + goalText(round.goal) : '')
    if (!round.first && round.goal.style && score?.style >= round.goal.style)
      scoreline.append(text(' · Stilmål nådd!', ' · Style goal met!'))
    rematch.hidden = !(round.first && round.goal.style)
    $('again').textContent = round.first ? text('Hopp 2 av 2', 'Jump 2 of 2') : text('Ny cup', 'Rematch')
  }
  ready()
  return { ready, finish, preview }
}
