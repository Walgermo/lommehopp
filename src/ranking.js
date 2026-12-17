import { playerCode } from './player-code.js'
import { t as tr } from './i18n.js'
import { currentProfile, receiveProgress, forgetProfile } from './rewards.js'
import { storage, sessionOnly } from './storage.js'
const storageKey = 'lh-player-v1'
export function newPlayerKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
}
export function player() {
  let id = storage.getItem(storageKey)
  if (!playerCode.test(id)) {
    id = newPlayerKey()
    storage.setItem(storageKey, id)
    const info = sessionOnly(storageKey) && globalThis.document?.getElementById('nameInfo')
    if (info) info.textContent += tr(' Nettleseren lagrer ikke spillerkoden. Kopier den før du lukker fanen.')
  }
  return id
}
async function ticket(query, key, data) {
  const response = await fetch('/api/ticket' + query, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(data.restore ? 12000 : 3500),
  })
  const result = await response.json()
  if (!response.ok) {
    const error = new Error(tr(result.error) || tr('Kunne ikke starte poengregistrering.'))
    error.status = response.status
    throw error
  }
  if (!result.ticket) throw Error(tr('Mangler startbekreftelse.'))
  return result.ticket
}
// Retry only temporary failures. A fresh ticket after a run would invalidate its clock.
const temporary = (e) => !e.status || e.status === 408 || e.status === 429 || e.status >= 500
export async function openRun(query, name, start, model) {
  const key = player()
  for (let i = 0; ; i++) {
    try {
      return { key, ticket: await ticket(query, key, { name, start, model }), expires: Date.now() + ttl }
    } catch (error) {
      if (!temporary(error) || error.status === 429 || i === 2 || !navigator.onLine) throw error
      await new Promise((resolve) => setTimeout(resolve, 350 * 3 ** i))
    }
  }
}

const prefix = 'lh-outbox-'
const pending = new Map()
const ttl = 30 * 60 * 1000

// A job is immutable and scoped to one signed run and category. The player key
// stays in its original storage slot, never alongside the queued controls.
async function deliver(id, job, key, waiting, retry) {
  const { ticket, query, body, expires } = job
  let delay = 1200
  try {
    while (Date.now() < expires) {
      try {
        const res = await fetch('/api/scores' + query, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
            'X-Run-Ticket': ticket,
            ...(job.profileId && { 'X-LH-Profile': job.profileId }),
            ...(retry && { 'X-Run-Retry': '1' }),
          },
          body,
          keepalive: body.length < 30000,
          signal: AbortSignal.timeout(20000),
        })
        const data = await res.json()
        if (!res.ok)
          throw Object.assign(Error(tr(data.error) || tr('Kunne ikke lagre resultatet.')), { status: res.status })
        // Profile feedback is independent of the server's score receipt.
        if (job.profileId && job.profileId === currentProfile()?.id) {
          try {
            receiveProgress(data)
          } catch {
            storage.setItem('lh-sync-error', '1')
          }
        }
        return data
      } catch (error) {
        if (!temporary(error)) throw error
        retry = true
        if (error.status === 429) delay = 60000
        await new Promise((resolve) => {
          const resume = () => {
            clearTimeout(timer)
            window.removeEventListener('online', resume)
            resolve()
          }
          const timer = setTimeout(resume, Math.min(delay, expires - Date.now()))
          window.addEventListener('online', resume)
          waiting?.(resume)
        })
        delay = Math.min(delay * 2, 60000)
      }
    }
    throw Error(tr('Fristen for å lagre denne runden er utløpt.'))
  } finally {
    pending.delete(id)
    try {
      localStorage.removeItem(id)
    } catch {
      /* Session-only storage. */
    }
  }
}

export function saveRun(auth, query, body, waiting) {
  const id = prefix + auth.ticket.split('.')[1] + (query.includes('scoring=fall') ? '-fall' : '-run')
  if (pending.has(id)) return pending.get(id)
  const job = { ticket: auth.ticket, query, body, expires: auth.expires, profileId: currentProfile()?.id }
  try {
    localStorage.setItem(id, JSON.stringify(job))
  } catch {
    /* Keep retrying in this tab. */
  }
  const task = deliver(id, job, auth.key, waiting, false)
  pending.set(id, task)
  return task
}

function restoreQueue() {
  const key = storage.getItem(storageKey)
  if (!key) return
  for (const id of Object.keys(localStorage).filter((id) => id.startsWith(prefix))) {
    try {
      const job = JSON.parse(localStorage.getItem(id))
      if (
        !Number.isFinite(job.expires) ||
        job.expires <= Date.now() ||
        typeof job.body !== 'string' ||
        typeof job.query !== 'string' ||
        (job.query !== '' && !job.query.startsWith('?'))
      ) {
        localStorage.removeItem(id)
        continue
      }
      const task = deliver(id, job, key, null, true)
      pending.set(id, task)
      task.catch(() => {})
    } catch {
      localStorage.removeItem(id)
    }
  }
}
try {
  restoreQueue()
} catch {
  /* Storage disabled. */
}

export function transfer(setName) {
  const code = document.getElementById('transferCode')
  const message = document.getElementById('transferInfo')
  const nick = document.getElementById('nick')
  document.getElementById('copyCode').onclick = async () => {
    try {
      await navigator.clipboard.writeText(player())
      message.textContent = tr('Koden er kopiert. Oppbevar den privat.')
    } catch {
      code.value = player()
      code.type = 'text'
      code.select()
      message.textContent = tr('Kopier den markerte koden manuelt.')
    }
  }
  const panel = document.getElementById('player')
  const submit = document.getElementById('restoreCode')
  let revision = 0
  function cancel() {
    revision++
    submit.disabled = false
    submit.textContent = tr('Hent spiller')
    message.textContent = ''
  }
  nick.addEventListener('input', cancel)
  code.addEventListener('input', cancel)
  document.getElementById('restore').onsubmit = async (event) => {
    event.preventDefault()
    if (submit.disabled) return
    const key = code.value.trim()
    const name = nick.value.trim()
    if (!name || !playerCode.test(key)) {
      message.textContent = tr('Skriv inn navnet på skiløperen og lim inn hele koden.')
      return
    }
    const current = ++revision
    submit.disabled = true
    submit.textContent = tr('Henter spiller …')
    try {
      await ticket('', key, { name, start: 0, restore: true })
      if (current !== revision || !panel.open) return
      if (
        storage.getItem(storageKey) &&
        !confirm(tr('Erstatt spillerkoden på denne enheten? Ta vare på den gamle først.'))
      )
        return
      if (key !== storage.getItem(storageKey)) forgetProfile()
      storage.setItem(storageKey, key)
      nick.setCustomValidity('')
      setName()
    } catch {
      if (current === revision)
        message.textContent = tr('Kunne ikke hente spilleren. Sjekk nettet, navnet og koden.')
    } finally {
      if (current === revision) {
        submit.disabled = false
        submit.textContent = tr('Hent spiller')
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
