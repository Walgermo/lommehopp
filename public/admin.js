const $ = (id) => document.getElementById(id)
const labels = { race: 'Fjellside', points: 'Hoppbakke', jump: 'Hoppbakke · lengde', fall: 'Beste fall' }
const statuses = { pending: 'Til kontroll', live: 'Publisert', hidden: 'Skjult' }
function item(tag, text) {
  const element = document.createElement(tag)
  element.textContent = text
  return element
}
function lock() {
  $('results').replaceChildren()
  $('panel').hidden = $('out').hidden = true
  $('gate').hidden = false
  $('key').focus()
}
async function send(action, more = {}) {
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...more }),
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
  if (row.reasons.length) info.append(item('p', row.reasons.join(' · ')))
  const actions = document.createElement('div')
  actions.className = 'actions'
  if (row.replay) {
    const a = item('a', 'Se reprise ↗')
    const params = new URLSearchParams({ review: row.id, board: kind })
    if (row.sport === 'jump') params.set('hopp', '')
    if (row.seed) params.set('fri', row.seed)
    if (row.sport === 'fri') params.set('legacy', '1')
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
          await load()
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
async function load() {
  const version = ++revision
  const kind = $('kind').value
  $('results').replaceChildren()
  $('msg').textContent = 'Henter resultater …'
  const { rows } = await send('list', { kind })
  if (version !== revision || $('panel').hidden) return
  const filter = $('filter').value
  const visible = rows.filter((row) => !filter || row.status === filter)
  visible.sort(
    (a, b) =>
      Number(b.status === 'pending') - Number(a.status === 'pending') ||
      (kind === 'race' ? 1 : -1) * (a.ms - b.ms),
  )
  $('results').replaceChildren(...visible.map((row) => entry(row, kind)))
  $('msg').textContent =
    visible.length +
    ' vist · ' +
    rows.filter((row) => row.status === 'pending').length +
    ' til kontroll på denne listen'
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
    $('msg').textContent = error.message
  }
}
$('gate').onsubmit = (event) => {
  event.preventDefault()
  const key = $('key').value.trim()
  $('key').value = ''
  perform(async () => {
    await send('login', { key })
    await enter()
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
enter().catch(() => lock())
