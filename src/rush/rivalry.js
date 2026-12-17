import { storage } from '../storage.js'

const count = (n) => Number.isSafeInteger(n) && n > 0 ? n : 0

// Local souvenirs only. The room decides placings. Store neither the names
// nor the profile IDs of people who raced on this device.
export function recordHeat(state, myId, store = storage) {
  const { riders, rivals, round, seed, daily } = state
  const me = riders.find((r) => r.id === myId)
  if (state.phase !== 'results' || !me || !rivals?.[myId]) return
  const key = 'lh-rush-v1-' + rivals[myId]
  let old
  try {
    old = JSON.parse(store.getItem(key))
  } catch {
    // Fall back to fresh records if this device has damaged data.
  }
  // Room membership IDs survive a reconnect but change on a new join.
  const heat = myId + '/' + round
  const repeat = old?.heat === heat
  const won = me.finish != null && riders.every((r) => r.finish == null || r.finish >= me.finish)
  const streak = repeat ? count(old.streak) : won ? count(old?.streak) + 1 : 0
  const longest = Math.max(streak, count(old?.longest))
  const duels = new Map(Object.entries(old?.duels ?? {}))
  const scores = new Map()
  for (const rider of riders) {
    const id = rivals[rider.id]
    if (rider === me || !id) continue
    const oldScores = duels.get(id)
    const pair = [count(oldScores?.[0]), count(oldScores?.[1])]
    if (!repeat && me.finish !== rider.finish)
      pair[(me.finish ?? Infinity) < (rider.finish ?? Infinity) ? 0 : 1]++
    duels.delete(id)
    duels.set(id, pair)
    scores.set(rider.id, pair)
  }
  const day = daily ? seed : old?.day
  let best = old?.day === day && Number.isFinite(old?.best) && old.best > 0 ? old.best : null
  const improved = daily && me.finish != null && (best == null || me.finish < best)
  if (improved) best = me.finish
  if (!repeat) {
    const recent = Object.fromEntries([...duels].slice(-200))
    store.setItem(key, JSON.stringify({ heat, streak, longest, day, best, improved, duels: recent }))
  }
  return { scores, streak, longest, best: daily ? best : null, improved: repeat ? old.improved : improved }
}
