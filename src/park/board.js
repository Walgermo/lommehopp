import { storage } from '../storage.js'
import { models } from '../models.js'
import { nickname } from '../nickname.js'
import { openRun, saveRun as submit } from '../ranking.js'

const query = '?sport=park'
const type = storage.getItem('jumperType')
const start = 0,
  model = Object.hasOwn(models, type) ? type : 'modern'

// Name conflicts can be resolved before launch. Network errors still allow a practice run.
export async function startRun(input) {
  const name = nickname(input)
  if (!name) return { error: 'Velg et gyldig navn før neste runde.' }
  try {
    const auth = await openRun(query, name, start, model)
    return { name, ...auth }
  } catch (error) {
    if (error.status === 409) return { taken: true, error: 'Navnet er i bruk. Velg et annet navn.' }
    if (error.status === 429) return { error: 'For mange forsøk. Vent litt før neste runde.' }
    return { error: 'Ingen kontakt med topplisten ved start.' }
  }
}

export async function saveRun(ticketPromise, inputs, { done, tick, score }, onWaiting) {
  if (!done) return 'Runden er ikke fullført.'
  try {
    const auth = await ticketPromise
    if (auth.error) return 'Ikke lagret · ' + auth.error
    const body = JSON.stringify({ name: auth.name, start, model, ticks: tick, inputs })
    // If there is no live status callback, report the queue immediately while
    // the shared outbox keeps retrying the same signed result in the background.
    const waiting = 'Venter på nett · Prøver igjen automatisk'
    const data = await new Promise((resolve, reject) => {
      const notify = onWaiting ?? (() => resolve(null))
      submit(auth, query, body, () => notify(waiting)).then(resolve, reject)
    })
    if (data === null) return waiting
    if (data.name !== auth.name || data.ms !== score) return 'Kunne ikke bekrefte poengsummen.'
    if (data.pending) return 'Resultatet venter på kontroll.'
    if (data.improved === false) return 'Lagret · Din beste poengsum i dag står fortsatt.'
    return 'Lagret · Nr. ' + data.rank + ' gjennom tidene'
  } catch (error) {
    return error.constructor === Error ? error.message : 'Kunne ikke lagre resultatet.'
  }
}

export async function leaders(period) {
  if (!['day', 'week', 'all'].includes(period)) throw Error('Velg en gyldig periode.')
  try {
    const res = await fetch('/api/scores' + query + '&period=' + period, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw Error()
    const { scores } = await res.json()
    return scores.map(({ name, ms }) => ({ name, score: ms })).sort((a, b) => b.score - a.score)
  } catch {
    throw Error('Fikk ikke kontakt med topplisten. Prøv igjen.')
  }
}
