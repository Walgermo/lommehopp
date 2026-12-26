// Run with node tools/bench-rush-stats.mjs. No network or persistent data.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { raceStats } from '../rush-stats.mjs'
import { dates } from '../dates.mjs'

const clock = () => Date.parse('2026-12-19T12:00:00Z')
const { day, week } = dates(clock())
for (const [players, ms, gap, perTick] of [
  [0, 20, 0, 32],
  [10000, 40, 2, 1],
  [50000, 100, 5, 1],
  [50000, 100, 0, 32],
  [50000, 100, 16, 4],
]) {
  const entries = Array.from({ length: players }, (_, i) => [i.toString(16).padStart(24, '0'), day])
  let stored = JSON.stringify({ week, players: Object.fromEntries(entries) })
  let bytes = 0, calls = 0
  const stats = raceStats({
    async update(_, add) {
      calls++
      await delay(ms / 2)
      bytes += stored.length
      stored = JSON.stringify(add(JSON.parse(stored)))
      bytes += stored.length
      await delay(ms / 2)
    },
    read: () => JSON.parse(stored),
  }, clock)
  const t = performance.now()
  const promises = []
  for (let i = 0; i < 32; i++) {
    if (i && i % perTick === 0) await delay(gap)
    promises.push(stats.start(['a' + i, 'b' + i]))
  }
  await Promise.all(promises)
  const elapsed = performance.now() - t
  assert.deepEqual(await stats.read(), { today: players + 64, week: players + 64 })
  console.log({ players, ms, gap, perTick, calls, bytes, elapsed })
}
