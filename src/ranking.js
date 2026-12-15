import { storage, sessionOnly } from './storage.js'
const storageKey = 'lh-player-v1'
function player() {
  let id = storage.getItem(storageKey)
  if (!/^[a-f0-9]{64}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    )
    storage.setItem(storageKey, id)
    if (sessionOnly(storageKey)) {
      document.getElementById('nameInfo').textContent +=
        ' Nettleseren lagrer ikke spillerkoden. Kopier den før du lukker fanen.'
    }
  }
  return id
}
async function ticket(query, key, data) {
  const response = await fetch('/api/ticket' + query, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(12000),
  })
  const result = await response.json()
  if (!response.ok) {
    const error = new Error(result.error || 'Kunne ikke starte poengregistrering.')
    error.status = response.status
    throw error
  }
  return result.ticket
}
// Capture the credential for this specific run, even if another tab changes it.
export async function openRun(query, name, start, model) {
  try {
    const key = player()
    return { key, ticket: await ticket(query, key, { name, start, model }) }
  } catch (error) {
    return { error }
  }
}
export async function saveRun(attempt, query, body) {
  const auth = await attempt
  if (auth.error) throw auth.error
  return fetch('/api/scores' + query, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + auth.key,
      'X-Run-Ticket': auth.ticket,
    },
    body,
    keepalive: body.length < 60000,
    signal: AbortSignal.timeout(20000),
  })
}
export function transfer(setName) {
  const code = document.getElementById('transferCode')
  const message = document.getElementById('transferInfo')
  const nick = document.getElementById('nick')
  document.getElementById('copyCode').onclick = async () => {
    try {
      await navigator.clipboard.writeText(player())
      message.textContent = 'Koden er kopiert. Oppbevar den privat.'
    } catch {
      code.value = player()
      code.type = 'text'
      code.select()
      message.textContent = 'Kopier den markerte koden manuelt.'
    }
  }
  const panel = document.getElementById('player')
  const submit = document.getElementById('restoreCode')
  let revision = 0
  function cancel() {
    revision++
    submit.disabled = false
    submit.textContent = 'Hent spiller'
    message.textContent = ''
  }
  nick.addEventListener('input', cancel)
  code.addEventListener('input', cancel)
  document.getElementById('restore').onsubmit = async (event) => {
    event.preventDefault()
    if (submit.disabled) return
    const key = code.value.trim()
    const name = nick.value.trim()
    if (!name || !/^[a-f0-9]{64}$/.test(key)) {
      message.textContent = 'Fyll ut kallenavnet over og lim inn hele koden.'
      return
    }
    const current = ++revision
    submit.disabled = true
    submit.textContent = 'Henter spiller …'
    try {
      await ticket('', key, { name, start: 0, restore: true })
      if (current !== revision || !panel.open) return
      if (
        storage.getItem(storageKey) &&
        !confirm('Erstatt spillerkoden på denne enheten? Ta vare på den gamle først.')
      )
        return
      storage.setItem(storageKey, key)
      nick.setCustomValidity('')
      setName()
    } catch {
      if (current === revision) message.textContent = 'Kunne ikke hente spilleren. Sjekk nettet, kallenavnet og koden.'
    } finally {
      if (current === revision) {
        submit.disabled = false
        submit.textContent = 'Hent spiller'
      }
    }
  }
  panel.addEventListener('close', () => {
    cancel()
    code.type = 'password'
    code.value = message.textContent = ''
    document.getElementById('transfer').open = false
  })
}
