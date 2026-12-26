import { createHash } from 'node:crypto'
import { dates } from './dates.mjs'

// Only a race start counts. A weekly tag and the most recent start date
// suffice for both distinct counts. No room codes, emails or player names.
export function raceStats(vault, clock) {
  const key = 'rush-participants-v1'
  let local, cached, countedDay, queued
  const counted = new Set()
  let pending = Promise.resolve()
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
    // Back off during storage outages instead of retrying on every poll.
    counts.catch(() => {
      if (cached?.counts === counts) cached.until = clock() + 5000
    })
    return counts
  }
  function start(ids) {
    const { day, week } = dates(clock())
    const tags = ids.map(id => createHash('sha256').update(week + '/' + id).digest('hex').slice(0, 24))
    // Rooms can start on the same tick or while storage is busy. Only
    // extend the waiting tail, never a transaction already in progress.
    if (queued?.day === day && queued.tags.length + tags.length <= 4096) {
      queued.tags.push(...tags)
      return queued.write
    }
    const write = pending.then(() => {
      if (queued?.write === write) queued = null
      return record(day, week, tags)
    })
    queued = { day, tags, write }
    // A failed batch rejects all its callers but leaves later starts free to retry.
    pending = write.catch(() => {})
    return write
  }
  async function record(day, week, tags) {
    if (countedDay !== day) {
      countedDay = day
      counted.clear()
    }
    if (tags.every(tag => counted.has(tag))) return
    function add(row) {
      if (row?.week > week) return row
      if (row?.week !== week) row = { week, players: {} }
      for (const tag of tags) if (!(row.players[tag] >= day)) row.players[tag] = day
      return row
    }
    if (vault) await vault.update(key, add)
    else local = add(local)
    if (counted.size + tags.length > 4096) counted.clear()
    for (const tag of tags) counted.add(tag)
    cached = null
  }
  return { read, start }
}
