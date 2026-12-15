import { blobVault } from './vault.mjs'
import { setTimeout as delay } from 'node:timers/promises'

// Private, inspectable snapshots for a small community leaderboard. Each
// discipline/seed has its own versioned object. Never cache a read before
// writing, and never replace a snapshot if another invocation has changed it.
const read = { access: 'private', useCache: false }
const write = { access: 'private', addRandomSuffix: false, contentType: 'application/json' }

export function blobBoards({ sdk = () => import('@vercel/blob'), prefix = 'lommehopp/v1' } = {}) {
  function board(id, order) {
    const key = prefix + '/' + id
    const path = key + '/scores.json'
    const card = (ms) => key + '/challenges/' + ms + '.json'
    const better = (a, b) => order * (a - b) < 0

    async function load() {
      const { get } = await sdk()
      const result = await get(path, read)
      if (!result) return { rows: [] }
      if (!result.blob.etag) throw new Error('Missing leaderboard ETag')
      return { rows: await new Response(result.stream).json(), etag: result.blob.etag }
    }
    // SQLite stores one personal best per Oslo day. Older than seven
    // days, only the best of each player can still affect a visible rank.
    function best(rows, from = '', to = '9999-12-31') {
      const players = new Map()
      for (const row of rows) {
        const [day, name, ms] = row
        if (day < from || day > to) continue
        const player = name.toLowerCase()
        if (!players.has(player) || better(ms, players.get(player)[2])) players.set(player, row)
      }
      return players
    }
    return {
      history: async () => (await load()).rows,
      async remember(ms) {
        const { put } = await sdk()
        await put(card(ms), JSON.stringify(ms), { ...write, allowOverwrite: true })
      },
      async known(ms) {
        const { get } = await sdk()
        const result = await get(card(ms), read)
        if (!result) return false
        return (await new Response(result.stream).json()) === ms
      },
      async list(from, to) {
        const { rows } = await load()
        return [...best(rows, from, to)]
          .sort(([a, x], [b, y]) => order * (x[2] - y[2]) || Buffer.compare(Buffer.from(a), Buffer.from(b)))
          .slice(0, 20)
          .map(([, [, name, ms, details]]) => (details ? { name, ms, details } : { name, ms }))
      },
      async save(day, name, ms, details) {
        const { put, BlobPreconditionFailedError } = await sdk()
        const player = name.toLowerCase()
        const cutoff = new Date(Date.parse(day) - 7 * 86400000).toISOString().slice(0, 10)
        for (let attempt = 0; ; attempt++) {
          const { rows, etag } = await load()
          const existing = rows.find(([date, nick]) => date === day && nick.toLowerCase() === player)
          const improved = !existing || better(ms, existing[2])
          if (improved) {
            const fields = details ? [name, ms, details] : [name, ms]
            if (existing) existing.splice(1, existing.length - 1, ...fields)
            else rows.push([day, ...fields])
            const recent = rows.filter(([date]) => date > cutoff)
            const snapshot = [...best(rows, '', cutoff).values(), ...recent]
            try {
              await put(path, JSON.stringify(snapshot), {
                ...write,
                ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
              })
            } catch (error) {
              // A first-write race may be reported as a generic "already
              // exists" error. Confirm creation before retrying that case.
              if (attempt >= 6) throw error
              if (!(error instanceof BlobPreconditionFailedError) && (etag || !(await load()).etag))
                throw error
              await delay((5 + Math.random() * 15) * 2 ** attempt)
              continue
            }
          }
          const all = best(rows)
          const personal = all.get(player)[2]
          let rank = 1
          for (const [, , score] of all.values()) if (better(score, personal)) rank++
          return { name, ms, rank, improved }
        }
      },
    }
  }
  return {
    vault: blobVault(sdk, prefix),
    free: (seed) => board(seed < 0 ? 'tur/' + -seed : 'fri/' + seed, -1),
    race: board('granskaret-v2', 1),
    jump: board('mini', -1),
    points: board('jump-points', -1),
    fall: board('falls', -1),
    close() {},
  }
}
