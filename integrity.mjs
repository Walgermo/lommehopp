import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { playerCode } from './src/player-code.js'
import { nickname } from './src/nickname.js'
import { models } from './src/models.js'
import { HZ, SECOND } from './src/physics.js'
import { TOUR_VERSION, TOUR_BOARD } from './src/wild.js'
import { courses } from './courses.mjs'
import { disciplineFor } from './src/goals.js'

export class Rejection extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const ttl = 30 * 60000
const token = () => randomBytes(32).toString('hex')
const hash = (text) => createHash('sha256').update(text).digest('hex')
function equal(a, b) {
  return typeof a === 'string' && /^[a-f0-9]{64}$/.test(a) && timingSafeEqual(Buffer.from(a), Buffer.from(b))
}
const player = (name) => name.normalize('NFKC').toLowerCase()
const order = (kind) => (kind === 'race' ? 1 : -1)
const difference = (a, b, kind, field) => order(kind) * (a[field] - b[field])
function personalBests(rows, kind, from = '', to = '9999-12-31', field = 'ms', today = null) {
  const players = new Map()
  for (const row of rows) {
    if (row.status !== 'live' || row.day < from || row.day > to) continue
    if (field === 'jumpCm' && !(row.jumpCm > 0)) continue
    const key = player(row.name)
    if (today && row.day === to) today.add(key)
    const old = players.get(key)
    if (!old || difference(row, old, kind, field) < 0) players.set(key, row)
  }
  return players
}
// Both full standings and the public window use the same order. A cached
// UTF-8 key saves repeated normalization when a candidate ties several rows.
function compareRows(a, b, kind, field, keyA = null, keyB = null) {
  return (
    difference(a, b, kind, field) ||
    Buffer.compare(keyA ?? Buffer.from(player(a.name)), keyB ?? Buffer.from(player(b.name)))
  )
}
function ranked(players, kind, field) {
  return [...players.values()].sort((a, b) => compareRows(a, b, kind, field))
}
function topScores(players, kind, field) {
  const limit = 100
  if (players.size <= limit) return ranked(players, kind, field)

  // Binary insertion is only needed on public boards with a cutoff.
  const top = []
  for (const [name, row] of players) {
    if (top.length === limit && difference(row, top[limit - 1].row, kind, field) > 0) continue
    const key = Buffer.from(name)
    let lo = 0
    let hi = top.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const other = top[mid]
      if (compareRows(row, other.row, kind, field, key, other.key) < 0) hi = mid
      else lo = mid + 1
    }
    if (lo === limit) continue
    top.splice(lo, 0, { key, row })
    if (top.length > limit) top.pop()
  }
  return top.map((entry) => entry.row)
}
function compact(rows, kind, day) {
  const cutoff = new Date(Date.parse(day) - 7 * 86400000).toISOString().slice(0, 10)
  const keep = new Set(personalBests(rows, kind, '', cutoff).values())
  if (/^tur[345]-/.test(kind))
    for (const row of personalBests(rows, kind, '', cutoff, 'jumpCm').values()) keep.add(row)
  // Preserve reviewed decisions. Recent daily results still affect the Oslo week.
  return rows.filter((r) => r.day > cutoff || keep.has(r) || r.status !== 'live' || r.reviewed)
}
function flags({ ticks }, inputs, sport, age) {
  const course = courses.get(sport)
  const shortest = course ? ticks / course.physics.HZ : (ticks * SECOND) / HZ / (sport === 'jump' ? 0.24 : 0.5)
  const reasons = []
  if (age + 1500 < shortest * 850)
    reasons.push('Kort spilletid · ' + (age / 1000).toFixed(1) + ' s av minst ' + shortest.toFixed(1) + ' s')
  if (inputs.length > 60 && inputs.length > shortest * 20) reasons.push('Svært mange styreendringer')
  let same = 0
  for (let i = 2; i < inputs.length; i++) {
    same = inputs[i][0] - inputs[i - 1][0] === inputs[i - 1][0] - inputs[i - 2][0] ? same + 1 : 0
    if (same >= 36) {
      reasons.push('Gjentatt styring med identiske intervaller')
      break
    }
  }
  return reasons
}

// One private object per completed attempt. Count keys without reading any replays.
export function resultKey(day, sport, name, id) {
  const mode = sport === 'fri' ? 'tur' : sport
  const tag = hash(day + '/' + player(name)).slice(0, 24)
  return 'results/' + day + '/' + mode + '/' + tag + '-' + id
}

export function protection(boards, now, adminHash, season = '') {
  // Scope only rankings and run signatures. Player identity and challenge
  // links must keep working across a season change or rollback.
  if (season && !/^[a-zA-Z0-9_-]{1,64}$/.test(season)) throw Error('Invalid LOMMEHOPP_SEASON')
  const prefix = season ? 'seasons/' + season + '/' : ''
  const mountainIndex = prefix + 'mountains'
  const boardKey = (kind) => prefix + 'boards/' + kind
  const { vault } = boards
  let secret, secretLoad
  async function loadSecret() {
    return (await vault.read('signing-key')) || (await vault.update('signing-key', (key) => key || token()))
  }
  async function signingKey() {
    // Share only the existing per-instance key load, never identities or signatures.
    const at = now()
    // A stalled read must not hold later arrivals indefinitely.
    if (!secretLoad || at < secretLoad.at || at - secretLoad.at >= 250) {
      secretLoad = { at, promise: loadSecret() }
    }
    const pending = secretLoad
    try {
      const loaded = await pending.promise
      // Keep the first success even if a slower vault triggered another read.
      secret ||= loaded
      return secret
    } finally {
      if (secretLoad === pending) secretLoad = undefined
    }
  }
  async function sign(text) {
    return createHmac('sha256', secret || (await signingKey())).update(text).digest('hex')
  }
  // Reissue access to the two independent identities after email verification.
  // Bind it to this profile incarnation so deletion can't grant access to a
  // later profile created with the same original player code.
  async function recoveryCode(owner, { id, scoreOwner }) {
    const racer = scoreOwner || (await sign('recovered-player:' + owner))
    const payload = Buffer.from(owner + racer + id.replaceAll('-', ''), 'hex')
    if (payload.length !== 80) throw Error('Invalid identity')
    const body = 'lh1.' + payload.toString('base64url')
    return body + '.' + (await sign('login:' + body))
  }
  async function identity(req) {
    const code = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    if (!code || !playerCode.test(code)) throw new Rejection(401, 'Ugyldig spillerkode.')
    if (code.length === 64)
      return { owner: await sign('profile:' + code), racer: await sign('player:' + code) }
    const [, payload, mac] = code.split('.')
    if (!equal(mac, await sign('login:lh1.' + payload))) throw new Rejection(401, 'Ugyldig spillerkode.')
    const raw = Buffer.from(payload, 'base64url').toString('hex')
    return { owner: raw.slice(0, 64), racer: raw.slice(64, 128), bound: raw.slice(128) }
  }
  async function bind(req, data, sport, seed) {
    const { racer: owner, bound, owner: profileOwner } = await identity(req)
    const name = nickname(data?.name),
      start = data?.start,
      model = data?.model ?? 'modern'
    if (
      !name ||
      !Number.isFinite(start) ||
      Math.abs(start) > 9 ||
      (courses.has(sport) && start !== 0) ||
      (sport === 'jump' && !Number.isInteger(start)) ||
      typeof model !== 'string' ||
      !Object.hasOwn(models, model)
    )
      throw new Rejection(400, 'Kontroller navn, hopper og startposisjon.')
    const scope = prefix + JSON.stringify([owner, name, start, model, sport === 'tur' ? TOUR_BOARD : sport, seed])
    return { scope, owner, bound, profileOwner, name, start, model, nameKey: 'names/' + hash(player(name)) }
  }
  function checkOwner(old, owner) {
    if (old && old !== owner)
      throw new Rejection(409, 'Navnet er i bruk. Velg et annet via pokalen eller hent spillerkoden din.')
    return owner
  }
  async function issue(req, data, sport, seed) {
    const { scope, owner, nameKey, bound, profileOwner } = await bind(req, data, sport, seed)
    const existing = await vault.read(nameKey)
    if (data.restore === true && existing !== owner) throw new Rejection(403, 'Ugyldig spillerkode.')
    if (bound && existing && existing !== owner && owner === (await sign('recovered-player:' + profileOwner)))
      throw new Rejection(409, 'Navnet er reservert. Logg inn med den opprinnelige spillerkoden eller velg et annet navn.')
    checkOwner(existing, owner)
    const id = now() + '.' + token()
    return { ticket: id + '.' + (await sign('run:' + id + scope)) }
  }
  const signedOnly = (kind) => season || courses.has(kind) || /^(alp|tur[345])-/.test(kind)
  // Older versions stored only results, with no identity or controller data.
  // Import a board atomically the first time it changes, including legacy ranks.
  async function snapshot(kind, board) {
    const rows = await vault.read(boardKey(kind))
    if (rows) return rows
    // These competitions started with signed runs and have no legacy history.
    if (signedOnly(kind)) return []
    return (await board.history()).map(([day, name, ms, details]) => ({
      id: hash(JSON.stringify([kind, day, name, ms])),
      day,
      name,
      ms,
      details,
      status: 'live',
      reasons: [],
    }))
  }
  // Derive the combined board from the moderated, current-rules mountain boards.
  // Retain only public fields. Blob versions let warm instances skip unchanged
  // mountains across periods, even when a different instance moderated a run.
  const mountains = new Map()
  const loading = new Map()
  async function allMountains() {
    const folder = boardKey(TOUR_BOARD + '-')
    const entries = []
    for await (const entry of vault.keys(folder, { withVersion: true })) {
      if (/^[1-9]\d{5}$/.test(entry.key)) entries.push(entry)
    }
    async function readRows(key) {
      const board = await vault.read(folder + key)
      return board?.filter(r => r.status === 'live').map(({ name, day, ms, jumpCm }) => ({
        name, day, ms, jumpCm, status: 'live', seed: Number(key),
      }))
    }
    async function load({ key, version }) {
      if (!version) return (await readRows(key)) ?? []
      const cached = mountains.get(key)
      if (cached?.version === version) return cached.rows
      // Share only the same listed Blob version. Let a later request bypass
      // a stalled read, and never let the late reply replace its successor.
      const pending = loading.get(key)
      if (pending?.version === version && pending.until > now()) return (await pending.rows) ?? []
      const entry = { version, until: now() + 2000, rows: readRows(key) }
      loading.set(key, entry)
      try {
        const rows = await entry.rows
        if (rows && loading.get(key) === entry) mountains.set(key, { version, rows })
        return rows ?? []
      } finally {
        if (loading.get(key) === entry) loading.delete(key)
      }
    }
    // Bound parallel reads on cold starts. Never truncate a mountain before deduplication.
    const groups = []
    for (let i = 0; i < entries.length; i += 6)
      groups.push(...await Promise.all(entries.slice(i, i + 6).map(load)))
    return groups.flat()
  }
  async function list(kind, board, from, to, distance = false) {
    const combined = kind === TOUR_BOARD
    const rows = combined ? await allMountains() : await snapshot(kind, board)
    const field = distance ? 'jumpCm' : 'ms'
    // Count the whole Oslo day, even on the week/all-time tabs and beyond the visible 100.
    const today = from === to ? null : new Set()
    const players = personalBests(rows, kind, from, to, field, today)
    const playersToday = today ? today.size : players.size
    const scores = topScores(players, kind, field).map(({ name, ms, details, jumpCm, seed }) => ({
      name,
      ms: distance ? jumpCm : ms,
      details,
      ...(combined && { seed }),
    }))
    return { scores, playersToday, ...(combined && { players: players.size }) }
  }
  async function submit(req, data, { sport, seed, kind, board, day }, validate) {
    const { scope, owner, nameKey, model, start } = await bind(req, data, sport, seed)
    const invalid = () => new Rejection(403, 'Ugyldig eller utløpt forsøk. Start en ny runde.')
    const ticket = req.headers['x-run-ticket']
    if (!/^\d{1,16}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(ticket)) throw invalid()
    const [issued, nonce, mac] = ticket.split('.')
    const at = now(),
      age = at - Number(issued)
    if (age < 0 || age > ttl || !equal(mac, await sign('run:' + issued + '.' + nonce + scope)))
      throw invalid()
    // The same descent can also earn a fall score. Bind both to identical controls
    // and duration before physics work. Compare-and-swap applies across instances.
    const digest = hash(JSON.stringify([data.inputs, data.ticks]))
    const category = kind === 'fall' ? 'fall' : 'run'
    const usedKey = 'used/' + owner
    const taken = () => new Rejection(409, 'Forsøket er allerede brukt.')
    const claim = token()
    const id = hash(nonce + category)
    const receipts = await vault.update(usedKey, (old) => {
      const recent = (old || []).filter((r) => r.until >= at)
      const found = recent.find((r) => r.nonce === nonce)
      if (found) {
        if (found.digest !== digest) throw taken()
        if (found[category] && req.headers['x-run-retry'] === '1') return recent
        if (found[category] || sport !== 'tur') throw taken()
        found[category] = claim
        found[category + 'At'] = at
      } else
        recent.push({
          nonce,
          day,
          digest,
          until: Number(issued) + ttl,
          [category]: claim,
          [category + 'At']: at,
        })
      return recent
    })
    const receipt = receipts.find((r) => r.nonce === nonce)
    day = receipt.day ?? day
    const archiveKey = prefix + resultKey(day, sport, nickname(data.name), hash(nonce))
    if (receipt[category] !== claim) {
      // A dropped HTTP response may follow a committed write. Never score a retry twice.
      const saved = (await vault.read(archiveKey))?.[category]
      if (saved?.digest === digest && saved.kind === kind) return saved.result
      if (!saved && at - receipt[category + 'At'] < 30000)
        throw new Rejection(503, 'Forsøket behandles fortsatt.')
      throw taken()
    }
    let verified
    try {
      verified = validate()
      const { name, ms, details, ticks } = verified
      await vault.update(nameKey, (old) => checkOwner(old, owner))
      const reasons = flags(verified, data.inputs, sport, age)
      // The atomic update reads the current rows on every attempt. Only older
      // competitions need a fallback from history if the signed board is absent.
      const initial = signedOnly(kind) ? [] : await snapshot(kind, board)
      const record = {
        id,
        round: hash(nonce),
        name,
        day,
        ms,
        details,
        at,
        reasons,
        status: reasons.length ? 'pending' : 'live',
        sport,
        seed,
        start,
        model,
        ticks,
        jumpCm: verified.jumpCm,
        version: sport === 'tur' ? TOUR_VERSION : (courses.get(sport)?.version ?? 1),
        log: deflateRawSync(JSON.stringify(data.inputs)).toString('base64'),
      }
      if (seed && kind !== 'fall')
        await vault.update(mountainIndex, (old) => [...new Set([kind, ...(old || [])])])
      const key = player(name)
      const mine = (r) => r.day === day && r.status === 'live' && player(r.name) === key
      const rows = await vault.update(boardKey(kind), (current) => {
        const rows = current || initial
        if (rows.some((r) => r.id === id)) return rows
        // One verified replay may win points, distance, or both. Keep the
        // daily winners independently without consuming another run ticket.
        if (reasons.length) return compact([...rows, record], kind, day)
        const today = [...rows.filter(mine), record]
        const score = personalBests(today, kind).get(key)
        const jump = record.jumpCm !== undefined ? personalBests(today, kind, day, day, 'jumpCm').get(key) : null
        if (score !== record && jump !== record) return rows
        const kept = rows.filter((r) => !mine(r) || r.reviewed || r === score || r === jump)
        return compact([...kept, record], kind, day)
      })
      let result = { name, ms, details, pending: true, improved: false }
      if (!reasons.length) {
        // Tied scores share a rank. Only the public list needs a name tie-break.
        const all = personalBests(rows, kind)
        const personal = all.get(key)
        let rank = 1
        for (const row of all.values()) if (difference(row, personal, kind, 'ms') < 0) rank++
        const today = rows.filter(mine)
        result = {
          name,
          ms,
          details,
          rank,
          improved: personalBests(today, kind).get(key)?.id === id,
          jumpImproved:
            verified.jumpCm === undefined
              ? undefined
              : personalBests(today, kind, day, day, 'jumpCm').get(key)?.id === id,
          podium: personal.id === id && rank <= 3 ? rank : undefined,
        }
      }
      // The ranking index stays compact. Archive every verified submission separately,
      // including ties and slower attempts, with its original acknowledgement.
      const saved = await vault.update(archiveKey, (old) => ({
        ...old,
        [category]: old?.[category] ?? { kind, record, digest, result },
      }))
      cachedStats = null
      return saved[category].result
    } catch (error) {
      // A transient storage failure should not burn a valid run. Row IDs are
      // deterministic, so an ambiguous write cannot duplicate a score.
      if (!(error instanceof Rejection))
        await vault.update(usedKey, (old) =>
          (old || []).flatMap((r) => {
            if (r[category] !== claim) return [r]
            delete r[category]
            return r.run || r.fall ? [r] : []
          }),
        )
      throw error
    }
  }
  async function admin(req, res, data) {
    const denied = () => new Rejection(401, 'Ugyldig moderatornøkkel eller utløpt økt.')
    if (!/^[a-f0-9]{64}$/.test(adminHash)) throw denied()
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw denied()
    const action = data?.action
    const cookie = (value, seconds) =>
      res.setHeader(
        'Set-Cookie',
        'lhReview=' +
          value +
          '; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=' +
          seconds +
          (process.env.VERCEL ? '; Secure' : ''),
      )
    if (action === 'logout') {
      cookie('', 0)
      return {}
    }
    if (action === 'login') {
      if (typeof data.key !== 'string' || !equal(adminHash, hash(data.key))) throw denied()
      const until = now() + 3600000
      cookie(until + '.' + (await sign('admin:' + adminHash + until)), 3600)
      return {}
    }
    const [, until, sig] = req.headers.cookie?.match(/(?:^|; *)lhReview=(\d+)\.([a-f0-9]{64})(?:;|$)/) || []
    if (!until || Number(until) <= now() || !equal(sig, await sign('admin:' + adminHash + until)))
      throw denied()
    if (action === 'boards') {
      const modes = ['race', 'points', 'fall', 'jump', ...courses.keys()]
      return { boards: [...modes, ...((await vault.read(mountainIndex)) || [])] }
    }
    const { kind, id } = data
    if (
      typeof kind !== 'string' ||
      (!courses.has(kind) && !/^(race|jump|points|fall|(tur|fri|alp|tur[345])-[1-9]\d{5})$/.test(kind))
    )
      throw new Rejection(400, 'Ukjent liste.')
    const board = kind.includes('-')
      ? boards.free((kind.startsWith('fri') ? 1 : -1) * Number(kind.split('-')[1]))
      : boards[kind]
    const initial = await snapshot(kind, board)
    function find(rows) {
      const row = rows.find((r) => r.id === id)
      if (!row) throw new Rejection(404, 'Resultatet er ikke lenger på listen.')
      return row
    }
    if (action === 'replay') {
      const { log, ...row } = find(initial)
      if (!log) throw new Rejection(404, 'Ingen reprise for eldre resultat.')
      return { ...row, inputs: JSON.parse(inflateRawSync(Buffer.from(log, 'base64'))) }
    }
    if (action === 'approve' || action === 'hide') {
      await vault.update(boardKey(kind), (current) => {
        const rows = current || initial
        const row = find(rows)
        row.status = action === 'approve' ? 'live' : 'hidden'
        row.reviewed = now()
        return rows
      })
      return {}
    }
    if (action !== 'list') throw new Rejection(400, 'Ukjent handling.')
    const visible = initial.filter((row) => !data.filter || row.status === data.filter)
    visible.sort(
      (a, b) =>
        Number(b.status === 'pending') - Number(a.status === 'pending') || order(kind) * (a.ms - b.ms),
    )
    const size = 50
    const pages = Math.max(1, Math.ceil(visible.length / size))
    const index = Number.isInteger(data.page) ? Math.max(0, Math.min(data.page, pages - 1)) : 0
    const rows = visible.slice(index * size, (index + 1) * size)
    return {
      rows: rows.map(({ log, ...row }) => ({ ...row, replay: !!log })),
      total: visible.length,
      pending: initial.filter((row) => row.status === 'pending').length,
      pages,
      index,
    }
  }
  let cachedStats
  async function stats(day) {
    const at = now()
    if (cachedStats?.day === day && cachedStats.until > at) return cachedStats.data
    // Publish the scan before awaiting it. A submission or day change can
    // replace this entry while pages are loading, even if the old scan fails.
    const data = countStats(day)
    cachedStats = { day, data, until: at + 30000 }
    try {
      return await data
    } catch (error) {
      if (cachedStats?.data === data) cachedStats = null
      throw error
    }
  }
  async function countStats(day) {
    const players = new Set()
    const rounds = { race: 0, jump: 0, tur: 0 }
    let partial = false
    for await (const key of vault.keys(prefix + 'results/' + day + '/')) {
      const [sport, tag, id] = key.split(/[\/-]/)
      const mode = disciplineFor(sport)
      if (courses.has(mode)) rounds[mode] ??= 0
      if (!Object.hasOwn(rounds, mode) || !tag || !id) continue
      players.add(tag)
      rounds[mode]++
      if (id.startsWith('legacy')) partial = true
    }
    return { day, players: players.size, rounds, partial }
  }
  return { issue, submit, list, stats, admin, identity, recoveryCode }
}
