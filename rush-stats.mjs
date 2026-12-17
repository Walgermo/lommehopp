import { createHash } from 'node:crypto'
import { dates } from './dates.mjs'

// Only a race start counts. A weekly tag and the most recent start date
// suffice for both distinct counts. No room codes, emails or player names.
export function raceStats(vault, clock) {
  const key = 'rush-participants-v1'
  let local, cached
  function read() {
    const now = clock()
    const { day, week } = dates(now)
    if (cached?.day === day && now < cached.until) return cached.counts
    // Share the in-flight read. A slow request must not overwrite a newer race start.
    const counts = Promise.resolve().then(async () => {
      const row = vault ? await vault.read(key) : local
      const days = row?.week === week ? Object.values(row.players) : []
      return { today: days.filter(d => d === day).length, week: days.length }
    })
    cached = { day, counts, until: now + 30000 }
    counts.catch(() => { if (cached?.counts === counts) cached = null })
    return counts
  }
  async function start(ids) {
    const { day, week } = dates(clock())
    const tags = ids.map(id => createHash('sha256').update(week + '/' + id).digest('hex').slice(0, 24))
    function add(row) {
      if (row?.week > week) return row
      if (row?.week !== week) row = { week, players: {} }
      for (const tag of tags) if (!(row.players[tag] >= day)) row.players[tag] = day
      return row
    }
    if (vault) await vault.update(key, add)
    else local = add(local)
    cached = null
  }
  return { read, start }
}
