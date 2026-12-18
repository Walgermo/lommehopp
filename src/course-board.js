import { t as tr } from './i18n.js'
import { readWardrobe } from './wardrobe.js'
import { nickname } from './nickname.js'
import { openRun, saveRun as submit } from './ranking.js'

export function courseBoard(sport) {
  const query = '?sport=' + sport
  const start = 0

  // Name conflicts can be resolved before launch. Network errors still allow a practice run.
  async function startRun(input) {
    const name = nickname(input)
    if (!name) return { error: tr('Velg et gyldig navn før neste runde.') }
    try {
      const { model } = readWardrobe()
      const auth = await openRun(query, name, start, model)
      return { name, model, ...auth }
    } catch (error) {
      if (error.status === 409) return { taken: true, error: tr('Navnet er i bruk. Velg et annet navn.') }
      if (error.status === 429) return { error: tr('For mange forsøk. Vent litt før neste runde.') }
      return { error: tr('Ingen kontakt med topplisten ved start.') }
    }
  }

  async function saveRun(ticketPromise, inputs, { done, tick, score }, onWaiting) {
    if (!done) return tr('Runden er ikke fullført.')
    try {
      const auth = await ticketPromise
      if (auth.error) return tr('Ikke lagret · ') + auth.error
      const body = JSON.stringify({ name: auth.name, start, model: auth.model, ticks: tick, inputs })
      // If there is no live status callback, report the queue immediately while
      // the shared outbox keeps retrying the same signed result in the background.
      const waiting = tr('Venter på nett · Prøver igjen automatisk')
      const data = await new Promise((resolve, reject) => {
        const notify = onWaiting ?? (() => resolve(null))
        submit(auth, query, body, () => notify(waiting)).then(resolve, reject)
      })
      if (data === null) return waiting
      if (data.name !== auth.name || data.ms !== score) return tr('Kunne ikke bekrefte poengsummen.')
      if (data.pending) return tr('Resultatet venter på kontroll.')
      if (data.improved === false) return tr('Lagret · Din beste poengsum i dag står fortsatt.')
      return tr('Lagret · Nr. ') + data.rank + tr(' gjennom tidene')
    } catch (error) {
      return error.constructor === Error ? error.message : tr('Kunne ikke lagre resultatet.')
    }
  }

  async function leaders(period) {
    if (!['day', 'week', 'all'].includes(period)) throw Error(tr('Velg en gyldig periode.'))
    try {
      const res = await fetch('/api/scores' + query + '&period=' + period, {
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) throw Error()
      const { scores } = await res.json()
      // As on the server, equal scores share a place even when names break the display tie.
      let rank
      return scores.map(({ name, ms }, i) => {
        if (!i || ms !== scores[i - 1].ms) rank = i + 1
        return { name, score: ms, rank }
      })
    } catch {
      throw Error(tr('Fikk ikke kontakt med topplisten. Prøv igjen.'))
    }
  }

  return { startRun, saveRun, leaders }
}
