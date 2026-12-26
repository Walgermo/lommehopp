import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { dates } from './dates.mjs'

// Only a race start counts. A weekly tag and the most recent start date
// suffice for both distinct counts. No room codes, emails or player names.
export function raceStats(vault, clock) {
  const key = 'rush-participants-v1'
  let local, cached, countedDay, queued
  const counted = new Set()
  let pending = Promise.resolve()
  let individualUntil = 0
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
    // Collect at most 32 rooms from the same tick or behind a busy write.
    // Seal the batch before calling the vault, which may rerun its transform.
    if (queued?.day !== day || queued.rooms.length >= 32) {
      const rooms = []
      queued = { day, rooms }
      pending = pending.then(() => {
        if (queued?.rooms === rooms) queued = null
        return flush(day, week, rooms)
      }).catch(error => {
        for (const room of rooms) room.reject(error)
      })
    }
    const room = { tags, ...Promise.withResolvers() }
    queued.rooms.push(room)
    return room.promise
  }
  async function flush(day, week, rooms) {
    if (rooms.length > 1 && clock() >= individualUntil) {
      const tags = rooms.flatMap(room => room.tags)
      // A lost acknowledgement is safe to retry. Tags identify distinct
      // players and add() never moves their last start backwards.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await record(day, week, tags)
          for (const room of rooms) room.resolve()
          return
        } catch {
          if (!attempt) await delay(100 + Math.random() * 100)
        }
      }
      individualUntil = clock() + 5000
    }
    // Revert to one transaction per start during an outage. Settle each
    // caller independently so one failure cannot discard another room.
    for (const room of rooms) {
      try {
        await record(day, week, room.tags)
        room.resolve()
      } catch (error) {
        individualUntil = clock() + 5000
        room.reject(error)
      }
    }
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
