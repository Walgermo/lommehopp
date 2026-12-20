const $ = (id) => document.getElementById(id)
const labels = {
  race: 'Fjellside',
  points: 'Hoppbakke',
  jump: 'Hoppbakke · lengde',
  fall: 'Beste fall',
  park: 'Triksparken',
  pond: 'Vannsklie',
  krasj: 'Krasj · Første løype',
  krasj2: 'Krasj · 1.0 beta',
}
const statuses = { pending: 'Til kontroll', live: 'Publisert', hidden: 'Skjult' }
function item(tag, text) {
  const element = document.createElement(tag)
  element.textContent = text
  return element
}
function lock() {
  revision++
  $('pages').hidden = true
  $('results').replaceChildren()
  $('panel').hidden = $('out').hidden = true
  $('gate').hidden = false
  if (!matchMedia('(pointer: coarse)').matches) $('key').focus()
}
async function send(action, more = {}) {
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...more }),
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 401) lock()
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}
function display(kind, ms) {
  if (kind === 'race') return (ms / 1000).toFixed(3).replace('.', ',') + ' s'
  if (kind === 'jump') return (ms / 100).toFixed(2).replace('.', ',') + ' m'
  if (kind === 'points') return (ms / 10).toFixed(1).replace('.', ',') + ' p'
  return ms + ' p'
}
function entry(row, kind) {
  const article = document.createElement('article')
  const info = document.createElement('div')
  info.append(
    item('strong', row.name + ' · ' + display(kind, row.ms)),
    item(
      'small',
      statuses[row.status] +
        ' · ' +
        row.day +
        (row.seed ? ' · ' + row.seed : '') +
        (row.replay ? '' : ' · Eldre resultat uten reprise'),
    ),
  )
  if (kind === 'park') {
    for (const { label, quality, points } of row.details.results)
      info.append(item('small', [label, quality === label ? '' : quality, points + ' p'].filter(Boolean).join(' · ')))
  }
  if (kind === 'pond') {
    const { hits, success, results } = row.details
    const centers = results.filter((gate) => gate.center).length
    info.append(item('small', [success ? 'I mål' : 'I vannet', hits + ' av 5 porter', centers + ' i midten'].join(' · ')))
  }
  if (kind === 'krasj' || kind === 'krasj2') {
    const { hits, bestCombo, secondary } = row.details
    info.append(item('small', hits + ' treff · ' + secondary + ' kjedetreff · ' + bestCombo + ' på rad'))
  }
  if (row.reasons.length) info.append(item('p', row.reasons.join(' · ')))
  const actions = document.createElement('div')
  actions.className = 'actions'
  if (row.replay && !['park', 'pond', 'krasj', 'krasj2'].includes(row.sport)) {
    const a = item('a', 'Se reprise ↗')
    const params = new URLSearchParams({ review: row.id, board: kind })
    if (row.sport === 'jump') params.set('hopp', '')
    if (row.seed) params.set('fri', row.seed)
    if (row.sport === 'fri') params.set('legacy', '1')
    if (row.sport === 'tur' && row.version < 3) params.set('archive', row.version)
    a.href = '/?' + params
    a.target = '_blank'
    a.rel = 'noopener'
    actions.append(a)
  }
  function button(label, action) {
    const b = item('button', label)
    b.className = action
    b.onclick = () =>
      perform(async () => {
        if (!confirm(label + ' resultatet til ' + row.name + '?')) return
        b.disabled = true
        try {
          await send(action, { kind, id: row.id })
          await load(currentPage)
          if (!$('panel').hidden) $('msg').focus()
        } finally {
          b.disabled = false
        }
      })
    actions.append(b)
  }
  if (row.status !== 'live') button(row.status === 'hidden' ? 'Gjenopprett' : 'Godkjenn', 'approve')
  if (row.status !== 'hidden') button('Skjul', 'hide')
  article.append(info, actions)
  return article
}
let revision = 0
let currentPage = 0
async function load(page = 0) {
  $('pages').hidden = true
  const version = ++revision
  const kind = $('kind').value
  $('results').replaceChildren()
  $('msg').textContent = 'Henter resultater …'
  const filter = $('filter').value
  const { rows, total, pending, pages, index } = await send('list', { kind, filter, page })
  if (version !== revision || $('panel').hidden) return
  currentPage = index
  $('results').replaceChildren(...rows.map((row) => entry(row, kind)))
  $('pages').hidden = pages < 2
  $('page').textContent = 'Side ' + (index + 1) + ' av ' + pages
  $('previous').disabled = index === 0
  $('next').disabled = index + 1 >= pages
  $('msg').textContent = total
    ? total + ' resultater · ' + pending + ' til kontroll på denne listen'
    : filter ? 'Ingen treff. Velg «Alle resultater» for å se resten.' : 'Ingen resultater ennå. Velg en annen toppliste.'
}
async function enter() {
  const { boards } = await send('boards')
  const current = $('kind').value
  $('kind').replaceChildren(...boards.map((kind) => new Option(labels[kind] || 'Frikjøring · ' + kind, kind)))
  if (boards.includes(current)) $('kind').value = current
  $('gate').hidden = true
  $('panel').hidden = $('out').hidden = false
  await load()
}
async function perform(fn) {
  try {
    await fn()
  } catch (error) {
    $('msg').textContent = error.name === 'TimeoutError' || error instanceof TypeError
      ? 'Ingen kontakt med serveren. Sjekk nettet og prøv igjen.'
      : error.message
  }
}
$('gate').onsubmit = (event) => {
  event.preventDefault()
  const key = $('key').value.trim()
  const button = $('gate').querySelector('button')
  if (button.disabled) return
  button.disabled = true
  button.textContent = 'Kontrollerer …'
  $('msg').textContent = ''
  perform(async () => {
    try {
      await send('login', { key })
      $('key').value = ''
      await enter()
      $('kind').focus()
    } finally {
      button.disabled = false
      button.textContent = 'Åpne panelet'
    }
  })
}
$('out').onclick = () =>
  perform(async () => {
    await send('logout')
    lock()
    $('msg').textContent = ''
  })
$('kind').onchange = $('filter').onchange = () => perform(load)
$('refresh').onclick = () => perform(enter)
$('previous').onclick = () => perform(() => load(currentPage - 1))
$('next').onclick = () => perform(() => load(currentPage + 1))
enter().catch((error) => {
  lock()
  $('msg').textContent = error.message.startsWith('Ugyldig moderator') ? '' : 'Kunne ikke kontrollere økten. Prøv igjen.'
})
