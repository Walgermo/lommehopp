import { dates } from './dates.mjs'
import { emailAuth } from './email-auth.mjs'
import { rushIssuer } from './rush-auth.mjs'
import { profileRequest, profileStore, award, wardrobe as raceWardrobe } from './profiles.mjs'
import { sqliteVault } from './vault.mjs'
import { protection, Rejection } from './integrity.mjs'
import { jumpScore } from './src/jump-score.js'
import { replayFall } from './fall-score.mjs'
import { nickname } from './src/nickname.js'
import { verificationTerrain } from './verification-terrain.mjs'
import { LIMIT, TOUR_BOARD } from './src/wild.js'
import { startFree, stepFree, validSeed } from './src/freeride.js'
import { metadata, poster } from './cards/poster.mjs'
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { isIP } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { blobBoards } from './blob-boards.mjs'
import { createRun, step, METRE } from './src/physics.js'
import { createJump, stepJump } from './src/jump.js'
import { isRaceCode } from './src/input/levels.js'
import { rushOrigin } from './rush-url.mjs'
import { courses } from './courses.mjs'

const here = import.meta.dirname
function leaderboard(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;')
  // Read historical results without rewriting them. New rows live in the private vault.
  function competition(jump) {
    const table = jump ? 'mini_jumps' : 'granskaret_v2_scores'
    const challenges = jump ? 'mini_jump_challenges' : 'granskaret_v2_challenges'
    const value = jump ? 'cm' : 'ms'
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${challenges}(${value} INTEGER PRIMARY KEY) STRICT;
      CREATE TABLE IF NOT EXISTS ${table} (
        day TEXT NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL, ${value} INTEGER NOT NULL,
        PRIMARY KEY(day, player)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS ${jump ? 'mini_player_jumps' : 'granskaret_v2_times'} ON ${table}(player, ${value});
    `)
    const remember = db.prepare(`INSERT OR IGNORE INTO ${challenges}(${value}) VALUES(?)`)
    const known = db.prepare(`SELECT 1 FROM ${challenges} WHERE ${value}=?`)
    return {
      history: () =>
        db
          .prepare(`SELECT day,name,${value} AS ms FROM ${table}`)
          .all()
          .map((r) => [r.day, r.name, r.ms]),
      remember: (ms) => remember.run(ms),
      known: (ms) => known.get(ms),
    }
  }
  // The same nickname can have independent personal bests on each mountain.
  db.exec(`
  CREATE TABLE IF NOT EXISTS free_runs(seed INTEGER NOT NULL, day TEXT NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL, points INTEGER NOT NULL, PRIMARY KEY(seed,day,player)) STRICT;
  CREATE TABLE IF NOT EXISTS free_cards(seed INTEGER NOT NULL, points INTEGER NOT NULL, PRIMARY KEY(seed,points)) STRICT;
  CREATE INDEX IF NOT EXISTS free_players ON free_runs(seed,player,points);
  `)
  const card = db.prepare('INSERT OR IGNORE INTO free_cards VALUES(?,?)')
  const known = db.prepare('SELECT 1 FROM free_cards WHERE seed=? AND points=?')
  const free = (seed) => ({
    history: () =>
      db
        .prepare('SELECT day,name,points FROM free_runs WHERE seed=?')
        .all(seed)
        .map((r) => [r.day, r.name, r.points]),
    remember: (ms) => card.run(seed, ms),
    known: (ms) => known.get(seed, ms),
  })
  // Keep historical centimetres and new decipoints in separate tables.
  function points(table) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${table} (
        day TEXT NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL,
        score INTEGER NOT NULL, details TEXT NOT NULL, PRIMARY KEY(day,player)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ${table}_cards (score INTEGER PRIMARY KEY) STRICT;
    `)
    const remember = db.prepare(`INSERT OR IGNORE INTO ${table}_cards VALUES (?)`)
    const known = db.prepare(`SELECT 1 FROM ${table}_cards WHERE score=?`)
    return {
      remember: (ms) => remember.run(ms),
      known: (ms) => known.get(ms),
      history: () =>
        db
          .prepare(`SELECT day,name,score,details FROM ${table}`)
          .all()
          .map((r) => [r.day, r.name, r.score, JSON.parse(r.details)]),
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS habit_events (
      day TEXT NOT NULL,
      event TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT '',
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(day, event, mode)
    ) STRICT;
  `)
  const habitUpsert = db.prepare(`
    INSERT INTO habit_events(day, event, mode, count) VALUES(?, ?, ?, 1)
    ON CONFLICT(day, event, mode) DO UPDATE SET count = count + 1
  `)
  return {
    vault: sqliteVault(db),
    free,
    race: competition(false),
    jump: competition(true),
    points: points('jump_points'),
    fall: points('falls'),
    habit: (event, data) => {
      const day = dates(Date.now()).day
      const mode = typeof data?.mode === 'string' ? data.mode.slice(0, 16) : ''
      habitUpsert.run(day, event.slice(0, 40), mode)
    },
    close: () => db.close(),
  }
}

function validateCourse({ name, ticks, inputs }, { title, physics, maxTicks, maxMask, details }) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > maxTicks)
    throw new Rejection(400, 'Ugyldig varighet i ' + title + '.')
  if (!Array.isArray(inputs) || inputs.length > ticks) throw new Rejection(400, 'Ugyldige styredata.')
  const run = physics.createRun()
  let mask = 0
  // A mask applies at the given tick and stays active until the next change.
  for (const change of inputs) {
    if (!Array.isArray(change) || change.length !== 2) throw new Rejection(400, 'Ugyldige styredata.')
    const [tick, next] = change
    if (
      !Number.isInteger(tick) ||
      tick < run.tick ||
      tick >= ticks ||
      !Number.isInteger(next) ||
      next < 0 ||
      next > maxMask
    )
      throw new Rejection(400, 'Ugyldige styredata.')
    while (run.tick < tick && !run.done) physics.step(run, mask)
    if (run.done) throw new Rejection(422, 'Styredata etter målgang.')
    mask = next
    physics.step(run, mask)
  }
  while (run.tick < ticks && !run.done) physics.step(run, mask)
  if (!run.done || run.tick !== ticks || !Number.isSafeInteger(run.score) || run.score < 0)
    throw new Rejection(422, 'Runden i ' + title + ' kunne ikke bekreftes.')
  return { name: nickname(name), ms: run.score, ticks, details: details(run) }
}

function validate(data, jump, seed, endless, scoring) {
  const name = nickname(data?.name)
  if (!name) {
    throw new Rejection(
      400,
      'Bruk 1–16 tegn og minst én bokstav eller ett tall. Mellomrom, punktum, bindestrek og understrek er tillatt.',
    )
  }
  const { start, inputs } = data
  if (endless && (!Number.isInteger(data.ticks) || data.ticks < 1 || data.ticks > LIMIT))
    throw new Rejection(400, 'Ugyldig turlengde.')
  const maxTicks = endless ? data.ticks : seed ? 12000 : jump ? 3600 : 7200
  const validStart = jump ? Number.isInteger(start) : Number.isFinite(start)
  if (!validStart || Math.abs(start) > 9 || !Array.isArray(inputs) || inputs.length > maxTicks) {
    throw new Rejection(400, 'Ugyldig start eller løpsdata.')
  }
  let prev = -1,
    triggered = false
  for (const change of inputs) {
    if (
      !Array.isArray(change) ||
      change.length !== 2 ||
      !Number.isInteger(change[0]) ||
      change[0] <= prev ||
      change[0] >= maxTicks ||
      !(
        [-1, 0, 1].includes(change[1]) ||
        (!jump && isRaceCode(change[1])) ||
        (jump && !triggered && change[1] === 2)
      )
    ) {
      throw new Rejection(400, 'Ugyldige styredata.')
    }
    if (change[1] === 2) triggered = true
    prev = change[0]
  }

  // The browser can only specify the release position and steering changes.
  const mountain = seed ? verificationTerrain(seed, endless) : undefined
  const advance = seed ? stepFree : jump ? stepJump : step
  const run = seed
    ? startFree(start, mountain)
    : jump
      ? createJump(start)
      : createRun(Math.round(start * 100) / 100)
  let cursor = 0,
    direction = 0
  for (let tick = 0; tick < maxTicks && run.status === 'running'; tick++) {
    if (inputs[cursor]?.[0] === tick) direction = inputs[cursor++][1]
    advance(run, direction, mountain)
    if (!jump && direction >= 11) direction -= 16
    if (direction === 2) direction = 0
  }
  if (scoring === 'fall') {
    if (run.status !== 'crash' || cursor !== inputs.length || (endless && run.tick !== data.ticks))
      throw new Rejection(422, 'Ingen fall å registrere.')
    const details = replayFall(run, data.model, mountain)
    if (!details || !Number.isSafeInteger(details.total) || details.total <= 0)
      throw new Rejection(422, 'Fallet kunne ikke bekreftes.')
    details.course = jump ? 'Hoppbakke' : seed ? 'Frikjøring' : 'Fjellside'
    return { name, ms: details.total, details, ticks: run.tick }
  }
  const details = scoring === 'points' ? jumpScore(run) : undefined
  const ms = details ? details.total : seed ? run.points : jump ? run.cm : Math.round(run.ms)
  if (
    (endless ? run.tick !== data.ticks : run.status !== 'finished') ||
    !Number.isInteger(ms) ||
    ms <= 0 ||
    ms > (endless ? 999999 : jump ? 30000 : 60000) ||
    cursor !== inputs.length
  ) {
    if (jump) throw new Rejection(422, 'Hoppet kunne ikke bekreftes. Prøv et nytt hopp.')
    throw new Rejection(422, 'Løpet kunne ikke bekreftes. Prøv et nytt løp.')
  }
  return {
    name,
    ms,
    details,
    ticks: run.tick,
    jumpCm: endless ? Math.round(run.longest * METRE * 100) : undefined,
  }
}

async function readJSON(req, endless) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Rejection(415, 'Send løpsdata som JSON.')
  }
  const maxBytes = endless ? 2 * 1024 * 1024 : 128 * 1024
  if (Number(req.headers['content-length']) > maxBytes) throw new Rejection(413, 'For mye løpsdata.')
  // Some serverless runtimes parse JSON before calling the Node handler.
  if ('body' in req) {
    try {
      const body = req.body
      if (body === undefined) throw new Error()
      const raw = Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body)
      if (Buffer.byteLength(raw) > maxBytes) throw new Rejection(413, 'For mye løpsdata.')
      return JSON.parse(raw.toString())
    } catch (error) {
      if (error instanceof Rejection) throw error
      throw new Rejection(400, 'Kunne ikke lese løpsdataene.')
    }
  }
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new Rejection(413, 'For mye løpsdata.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new Rejection(400, 'Kunne ikke lese løpsdataene.')
  }
}

function rateLimit(trustProxy, now, posts = 20) {
  const counters = new Map()
  let window = 0
  return (req) => {
    const minute = Math.floor(now() / 60000)
    if (minute !== window) {
      window = minute
      counters.clear()
    }
    const ip = req.headers['x-real-ip']
    const address = trustProxy && typeof ip === 'string' && isIP(ip) ? ip : req.socket.remoteAddress
    const key =
      req.method +
      address +
      (req.url.startsWith('/api/ticket') ? ':issue' : req.url.startsWith('/api/admin') ? ':admin' : '')
    const count = counters.get(key) ?? 0
    if (count >= (req.method === 'POST' ? posts : 120) || (!count && counters.size >= 20000)) {
      throw new Rejection(429, 'For mange forsøk. Vent et minutt og prøv igjen.')
    }
    counters.set(key, count + 1)
  }
}

const mime = {
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.wasm': 'application/wasm',
  '.ktx2': 'image/ktx2',
  '.wav': 'audio/wav',
}

async function serveFile(req, res, root, path) {
  if (!['GET', 'HEAD'].includes(req.method)) throw new Rejection(405, 'Metoden støttes ikke.')
  const file = resolve(root, path === '/' ? 'index.html' : path.slice(1))
  const type = mime[extname(file)]
  if (!type || !file.startsWith(root + sep)) throw new Rejection(404, 'Finner ikke filen.')
  // Production serves media from the CDN. Support the same byte probes,
  // seeking and loop restarts in standalone WebKit without buffering the entire file.
  if (type === 'audio/mpeg' || type === 'audio/webm' || type === 'video/mp4') {
    const info = await stat(file).catch(() => null)
    if (!info?.isFile() || !info.size) throw new Rejection(404, 'Finner ikke filen.')
    const { size } = info
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
    const partial = range && (range[1] || range[2]) && req.method === 'GET'
    const start = !partial ? 0 : range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    const end = partial && range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
    if (start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      return res.end()
    }
    res.writeHead(partial ? 206 : 200, {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      ...(partial && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size }),
    })
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file, { start, end })
    res.once('close', () => stream.destroy())
    stream.on('error', () => res.destroy()).pipe(res)
    return
  }
  const content = await readFile(file).catch((err) => {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(err.code)) throw new Rejection(404, 'Finner ikke filen.')
    throw err
  })
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': content.length,
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  res.end(req.method === 'GET' ? content : undefined)
}

export function createApp(options) {
  const handler = createHandler(options)
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, handler)
  server.rushKey = handler.rushKey
  server.rushVault = handler.rushVault
  server.once('close', handler.close)
  return server
}

export function createHandler({
  storage,
  profiles,
  auth,
  rush = rushOrigin(process.env.VITE_RUSH_URL),
  adminHash = process.env.LOMMEHOPP_ADMIN_HASH,
  season = process.env.LOMMEHOPP_SEASON,
  dbPath = process.env.DB_PATH,
  dist = join(here, 'dist'),
  readIndex = () => readFile(join(dist, 'index.html'), 'utf8'),
  now = Date.now,
  attemptNow = now,
  trustProxy = process.env.TRUST_PROXY === '1',
} = {}) {
  const root = resolve(dist)
  const site = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : null
  function origin(req) {
    if (site) return site
    const host = req.headers.host || 'localhost'
    if (!/^[a-z0-9.-]+(:[0-9]{1,5})?$/i.test(host)) return 'http://localhost'
    return (/^(localhost|127[.]|0[.]0[.]0[.]0)/.test(host) ? 'http://' : 'https://') + host
  }
  const path = dbPath || join(here, 'data', 'scores.sqlite')
  if (resolve(path).startsWith(root + sep)) throw new Error('DB_PATH må være utenfor dist.')
  const onVercel = process.env.VERCEL === '1' && !dbPath
  const blob = !dbPath && (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
  const boards = storage ?? (blob ? blobBoards() : onVercel ? null : leaderboard(path))
  const guard = boards && protection(boards, attemptNow, adminHash, season)
  const limit = rateLimit(trustProxy, now)
  const issuer = boards && rushIssuer(boards.vault)
  const profileLimit = rateLimit(trustProxy, now)
  const emailLimit = rateLimit(trustProxy, now, 4)
  const mail = auth ?? emailAuth(!dbPath && process.env.LH_SUPABASE_URL, !dbPath && process.env.LH_SUPABASE_SECRET)
  const accounts = profiles ?? (boards && profileStore(boards.vault,
    !dbPath && process.env.LH_SUPABASE_URL, !dbPath && process.env.LH_SUPABASE_SECRET))
  const handler = async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; connect-src 'self' blob:${rush && /^\/(?:fjordrush|krasj)\.html(?:\?|$)/.test(req.url) ? ' ' + rush : ''}; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'`,
    )
    const send = (status, payload) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(payload))
    }
    try {
      let url
      try {
        url = new URL(req.url, 'http://localhost')
      } catch {
        throw new Rejection(400, 'Ugyldig adresse.')
      }
      const route = url.pathname
      const sport = url.searchParams.get('sport') ?? 'race'
      const course = courses.get(sport)
      if (
        route.startsWith('/api/') &&
        sport !== 'race' &&
        sport !== 'jump' &&
        !course &&
        sport !== 'fri' &&
        sport !== 'tur'
      )
        throw new Rejection(400, 'Ukjent konkurranse.')
      const jump = sport === 'jump',
        endless = sport === 'tur'
      if (course && route === '/api/challenge') throw new Rejection(400, course.title + ' har ingen duellkort.')
      const scope = url.searchParams.get('scope')
      const combined = scope === 'all' && endless && route === '/api/scores' && req.method === 'GET'
      if (route.startsWith('/api/') && scope !== null && !combined)
        throw new Rejection(400, 'Ugyldig fjellvalg.')
      const seed =
        (endless || sport === 'fri') && route.startsWith('/api/') && (!combined || url.searchParams.has('seed'))
          ? Number(url.searchParams.get('seed'))
          : undefined
      if (seed !== undefined && !validSeed(seed)) throw new Rejection(400, 'Ugyldig fjellkode.')
      if (route === '/api/habit') {
        if (req.method !== 'POST') throw new Rejection(405, 'Bruk POST')
        limit(req)
        const data = await readJSON(req, false)
        const event = typeof data?.event === 'string' ? data.event.slice(0, 40) : ''
        if (!event) throw new Rejection(400, 'Mangler hendelse.')
        if (boards?.habit) boards.habit(event, data)
        return send(204)
      }
      if (!boards && route.startsWith('/api/'))
        throw new Rejection(503, 'Topplisten er midlertidig utilgjengelig.')
      if (route === '/api/profile') {
        if (req.method === 'GET' && url.searchParams.get('rush') === 'key')
          return send(200, { key: await issuer.publicKey() })
        if (req.method !== 'POST') throw new Rejection(405, 'Bruk POST')
        profileLimit(req)
        const identity = await guard.identity(req)
        const data = await readJSON(req, false)
        if (!data?.action) throw new Rejection(400, 'Mangler profilvalg.')
        try {
          if (data.action === 'sendCode') {
            emailLimit(req)
            await mail.send(data.email, data.purpose !== 'login')
            return send(200, { ok: true })
          }
          if (data.action === 'login') {
            const verified = await mail.verify(data.email, data.token)
            const row = verified && (await accounts.byAuth(verified))
            if (!row || row.profile.authId !== verified)
              throw new Rejection(404, 'Fant ingen profil. Bruk spillerkode eller opprett profil.')
            const key = await guard.recoveryCode(row.owner, row.profile)
            const { authId, scoreOwner, ...details } = row.profile
            return send(200, { key, profile: { ...details, emailVerified: true } })
          }
          if (data.action === 'rush') {
            if (typeof data.challenge !== 'string' || !/^[a-f0-9]{48}$/.test(data.challenge))
              throw new Rejection(400, 'Ugyldig romforespørsel.')
            const profile = await profileRequest(accounts, identity, { action: 'read' })
            if (!profile.authId) throw new Rejection(403, 'Bekreft e-posten før du spiller på nett.')
            const { model, outfit } = raceWardrobe(data.look ?? profile.wardrobe, profile)
            const look = outfit || model !== 'modern' ? { model, outfit } : undefined
            return send(200, { ticket: await issuer.issue(profile, data.challenge, look) })
          }
          if (data.action === 'register' || data.action === 'save')
            await guard.issue(req, {name:data.name, start:0}, 'race')
          const result = await profileRequest(accounts, identity, data, attemptNow(), mail)
          const { authId, scoreOwner, ...details } = result ?? {}
          const profile = result && { ...details, emailVerified: !!authId }
          return send(200, { profile, day: dates(now()).day })
        } catch (err) {
          if (err instanceof Rejection) throw err
          return send(503, { error: 'Kunne ikke synkronisere. Du kan fortsatt spille lokalt.' })
        }
      }
      const scoring = route.startsWith('/api/') ? url.searchParams.get('scoring') : null
      const distance = scoring === 'distance' && endless && route === '/api/scores' && req.method === 'GET'
      if (
        scoring !== null &&
        !distance &&
        !(jump && scoring === 'points') &&
        !(scoring === 'fall' && route === '/api/scores' && !course)
      )
        throw new Rejection(400, 'Ukjent poengberegning.')
      if (combined && scoring === 'fall') throw new Rejection(400, 'Beste fall gjelder alle grener.')
      const board =
        scoring && !distance
          ? boards?.[scoring]
          : seed
            ? boards?.free(endless ? -seed : seed)
            : boards?.[sport]
      if (route === '/api/ticket' || route === '/api/admin') {
        if (req.method !== 'POST') throw new Rejection(405, 'Bruk POST')
        limit(req)
        const data = await readJSON(req, false)
        if (route === '/api/admin') return send(200, await guard.admin(req, res, data))
        return send(200, await guard.issue(req, data, sport, seed))
      }
      if (route === '/api/challenge') {
        if (req.method !== 'POST') throw new Rejection(405, 'Bruk POST')
        limit(req)
        const { ms } = validate(
          { ...(await readJSON(req, endless)), name: 'Anonym' },
          jump,
          seed,
          endless,
          scoring,
        )
        await board.remember(ms)
        return send(200, {
          ms,
          path:
            (seed
              ? (endless ? '/tur/' : '/fri/') + seed + '/'
              : scoring === 'points'
                ? '/hopp/p/'
                : jump
                  ? '/hopp/'
                  : '/duell/') + ms,
        })
      }
      if (route === '/hopp.png') return await serveFile(req, res, join(here, 'cards'), '/hopp.png')
      const freeMatch = route.match(/^\/(?:fri|tur)\/([1-9]\d{5})\/([1-9]\d{0,5})(\.png)?$/)
      const match = freeMatch || route.match(/^\/(duell|hopp|hopp\/p)\/([1-9]\d{0,4})(\.png)?$/)
      if (route === '/' || route === '/index.html' || match) {
        const englishCard = !!match && url.searchParams.get('lang') === 'en'
        if (!['GET', 'HEAD'].includes(req.method)) throw new Rejection(405, 'Bruk GET')
        const pointsCard = match ? match[1] === 'hopp/p' : url.searchParams.has('hopp')
        const jumpCard = pointsCard || match?.[1] === 'hopp'
        const routeSeed = freeMatch
          ? Number(freeMatch[1])
          : !match && !jumpCard && url.searchParams.has('fri')
            ? validSeed(Number(url.searchParams.get('fri')))
              ? Number(url.searchParams.get('fri'))
              : 'daily'
            : undefined
        const ms = match ? Number(match[2]) : 0
        if (match) {
          if (!boards) throw new Rejection(503, 'Utfordringer er midlertidig utilgjengelige.')
          const challenges = routeSeed
            ? boards.free(route.startsWith('/tur/') ? -routeSeed : routeSeed)
            : pointsCard
              ? boards.points
              : jumpCard
                ? boards.jump
                : boards.race
          if (!(await challenges.known(ms))) throw new Rejection(404, 'Utfordringen finnes ikke.')
        }
        if (match?.[3]) {
          limit(req)
          const png = await poster(ms, jumpCard, routeSeed, pointsCard, englishCard)
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': png.length,
            'Cache-Control': 'public, max-age=604800',
          })
          return res.end(req.method === 'HEAD' ? undefined : png)
        }
        const html = metadata(
          await readIndex(),
          origin(req),
          ms,
          jumpCard,
          routeSeed,
          route.startsWith('/tur/'),
          pointsCard,
          url.searchParams.has('review'),
          englishCard,
        )
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
        return res.end(req.method === 'HEAD' ? undefined : html)
      }
      if (url.pathname !== '/api/scores') return await serveFile(req, res, root, url.pathname)
      if (!['GET', 'POST'].includes(req.method)) throw new Rejection(405, 'Metoden støttes ikke.')
      limit(req)
      // Only rank tours sharing the same terrain, contacts and combo rules.
      const kind = (!distance && scoring) || (endless ? TOUR_BOARD + '-' + seed : seed ? sport + '-' + seed : sport)
      if (req.method === 'GET') {
        const period = url.searchParams.get('period') ?? 'day'
        const from = dates(now())
        if (url.searchParams.get('stats') === 'today') return send(200, await guard.stats(from.day))
        if (!Object.hasOwn(from, period)) throw new Rejection(400, 'Ugyldig periode.')
        return send(200, await guard.list(combined ? TOUR_BOARD : kind, board, from[period], from.day, distance))
      }
      const data = await readJSON(req, endless)
      const result = await guard.submit(req, data, { sport, seed, kind, board, day: dates(now()).day }, () =>
        course ? validateCourse(data, course) : validate(data, jump, seed, endless, scoring),
      )
      // Guests never query the profile store. A profile outage must not
      // change the leaderboard acknowledgement or burn a verified run.
      const profileId = req.headers['x-lh-profile']
      if (
        profileId &&
        !result.pending &&
        kind !== 'fall' &&
        (course || ['race', 'points', 'tur'].includes(scoring || sport))
      ) {
        const issued = Number(req.headers['x-run-ticket'].split('.')[0])
        const day = dates(issued).day
        try {
          const { owner, bound } = await guard.identity(req)
          if (bound && profileId.replaceAll('-', '') !== bound) throw new Error('Profile changed')
          const current = await accounts.update(owner, old =>
            award(old, profileId, issued, day, endless ? TOUR_BOARD : sport, result.ms, seed))
          if (current?.id === profileId)
            return send(200, { ...result, progress: { id: current.id, best: current.best, days: current.days, last: current.last, seed:current.seed } })
        } catch {
          return send(200, { ...result, syncFailed: true })
        }
      }
      send(200, result)
    } catch (err) {
      if (res.destroyed || res.headersSent) return
      if (err instanceof Rejection) return send(err.status, { error: err.message })
      console.error(err)
      send(500, { error: 'Topplisten er midlertidig utilgjengelig.' })
    }
  }
  handler.rushKey = issuer?.publicKey
  handler.rushVault = boards?.vault
  handler.close = () => boards?.close()
  return handler
}

if (import.meta.main) {
  const host = process.env.HOST || '127.0.0.1'
  const localRush = !process.env.VITE_RUSH_URL && existsSync(join(here, 'dist', 'fjordrush.html'))
  const server = createApp()
  const stopRush = localRush ? (await import('./rooms.mjs')).attachRush(server) : null
  server.listen(Number(process.env.PORT || 4173), host, () => {
    console.log(`Lommehopp: http://${host}:${server.address().port}/`)
  })
  function stop() {
    stopRush?.()
    server.close()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
