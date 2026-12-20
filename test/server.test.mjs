import { gameClock, gameFetch } from './attempt.mjs'
import { createJump, stepJump, EDGE } from '../src/jump.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server.mjs'
import { createRun, step } from '../src/physics.js'

function play(start, inputs = []) {
  const run = createRun(start)
  let index = 0,
    steer = 0
  for (let tick = 0; tick < 7200 && run.status === 'running'; tick++) {
    if (inputs[index]?.[0] === tick) steer = inputs[index++][1]
    step(run, steer)
  }
  return { start, inputs, status: run.status, ms: Math.round(run.ms) }
}

async function launch(t, options = {}) {
  // Exercise challenge metadata even on a clean checkout before the Vite build.
  const dist = options.dist ?? temporary(t)
  if (!options.dist)
    writeFileSync(join(dist, 'index.html'), readFileSync(new URL('../index.html', import.meta.url)))
  const server = createApp({
    dbPath: ':memory:',
    trustProxy: false,
    attemptNow: gameClock(),
    ...options,
    dist,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const close = () => new Promise((resolve) => server.close(resolve))
  t.after(async () => {
    if (server.listening) await close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const api = base + '/api/scores'
  const post = (body) =>
    gameFetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const list = async (period) => {
    const response = await fetch(api + '?period=' + period)
    assert.equal(response.status, 200)
    return (await response.json()).scores
  }
  return { base, api, close, post, list }
}

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lommehopp-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('Serveren beregner tiden fra styredata og beholder beste tid etter omstart', async (t) => {
  const dbPath = join(temporary(t), 'scores.sqlite')
  const { post, list, close } = await launch(t, { dbPath })
  const runs = [
    play(0),
    play(-1, [
      [0, 1],
      [30, 0],
    ]),
  ].sort((a, b) => a.ms - b.ms)
  const [fast, slow] = runs
  assert.ok(runs.every((run) => run.status === 'finished'))
  assert.ok(fast.ms < slow.ms)
  const submit = async (name, run) => {
    const response = await post({ name, start: run.start, inputs: run.inputs, ms: 1, rank: 1 })
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.deepEqual(await submit('Åse', fast), {
    name: 'Åse',
    ms: fast.ms,
    rank: 1,
    podium: 1,
    improved: true,
  })
  assert.equal((await submit(' åse ', slow)).improved, false)
  assert.equal((await submit('Åse', fast)).improved, false)
  assert.equal((await submit('Bob', slow)).rank, 2)
  const expected = [
    { name: 'Åse', ms: fast.ms },
    { name: 'Bob', ms: slow.ms },
  ]
  assert.deepEqual(await list('day'), expected)
  await close()
  const next = await launch(t, { dbPath })
  assert.deepEqual(await next.list('all'), expected)
})

test('Topplistene følger døgnet og mandag i Oslo over sommertidsskiftet', async (t) => {
  let time = Date.parse('2026-03-28T22:59:00Z') // Saturday 23:59 CET
  const { post, list } = await launch(t, { now: () => time })
  const save = async (name) => assert.equal((await post({ name, start: 0, inputs: [] })).status, 200)
  await save('Lørdag')
  time = Date.parse('2026-03-29T21:59:00Z') // Sunday 23:59 CEST
  await save('Søndag')
  assert.deepEqual(
    (await list('day')).map((x) => x.name),
    ['Søndag'],
  )
  assert.equal((await list('week')).length, 2)
  time += 60_000
  assert.deepEqual(await list('day'), [])
  assert.deepEqual(await list('week'), [])
  await save('Mandag')
  assert.equal((await list('week')).length, 1)
  assert.equal((await list('all')).length, 3)
})

test('Ugyldige innspill, krasj og oppdiktede tider avvises', async (t) => {
  const { post, list, api } = await launch(t)
  const good = { name: 'Ada', start: 0, inputs: [] }
  for (const change of [
    { name: '<script>' },
    { name: '  ' },
    { name: 'a'.repeat(17) },
    { start: 9.01 },
    { start: null },
    { inputs: null },
    { inputs: [[10, 2]] },
    {
      inputs: [
        [1, 0],
        [1, 1],
      ],
    },
    { inputs: [[1.2, 1]] },
  ])
    assert.equal((await post({ ...good, ...change })).status, 400)
  assert.equal((await post({ ...good, inputs: [[7199, 1]] })).status, 422)
  assert.equal((await post({ ...good, start: 9, ms: 1 })).status, 422)
  assert.equal((await post({ ...good, extra: 'x'.repeat(132_000) })).status, 413)
  assert.equal((await fetch(api, { method: 'POST', body: '{}' })).status, 415)
  assert.equal((await fetch(api + '?period=constructor')).status, 400)
  assert.deepEqual(await list('all'), [])
})

test('Topp 100 teller også spillere utenfor listen og respekterer forespørselsgrensen', async (t) => {
  let time = Date.parse('2026-03-28T12:00:00Z')
  const { post, api } = await launch(t, { now: () => time })
  for (let i = 1; i <= 20; i++)
    assert.equal((await post({ name: 'Test' + i, start: 0, inputs: [] })).status, 200)
  assert.equal((await post({ name: 'Test21', start: 0, inputs: [] })).status, 429)
  for (let i = 21; i <= 101; i++) {
    if (i % 20 === 1) time += 60_000
    assert.equal((await post({ name: 'Test' + i, start: 0, inputs: [] })).status, 200)
  }
  assert.equal((await post({ name: 'test1', start: 0, inputs: [] })).status, 200)
  for (const period of ['day', 'week', 'all']) {
    const { scores, playersToday } = await (await fetch(api + '?period=' + period)).json()
    assert.equal(playersToday, 101)
    assert.equal(scores.length, 100)
    assert.equal(new Set(scores.map((s) => s.name.toLowerCase())).size, 100)
  }
  time += 86400000
  const next = await (await fetch(api + '?period=all')).json()
  assert.equal(next.playersToday, 0)
  assert.equal(next.scores.length, 100)
})

test('Kun filer fra dist er offentlig tilgjengelige', async (t) => {
  const dist = temporary(t)
  writeFileSync(join(dist, 'index.html'), '<main>Spill</main>')
  const { base } = await launch(t, { dist })
  assert.equal(await (await fetch(base)).text(), '<main>Spill</main>')
  for (const path of ['/server.mjs', '/data/scores.sqlite', '/%2e%2e/server.mjs', '/src/physics.js']) {
    assert.equal((await fetch(base + path)).status, 404)
  }
})

test('Utfordringer krever et bekreftet løp og røper ingen profilopplysninger', async (t) => {
  const dist = temporary(t)
  const db = join(temporary(t), 'scores.sqlite')
  writeFileSync(
    join(dist, 'index.html'),
    '<html><head><title>Spill</title></head><body data-mode="ready"></body></html>',
  )
  const live = await launch(t, { dist, dbPath: db })
  const submit = (start) =>
    fetch(live.base + '/api/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start, inputs: [], name: 'Usynlig', ms: 123 }),
    })
  assert.equal((await submit(5)).status, 422)
  assert.equal((await fetch(live.base + '/duell/123.png')).status, 404)
  const { ms, path } = await (await submit(0)).json()
  assert.equal(ms, play(0).ms)
  assert.equal(path, '/duell/' + ms)
  assert.deepEqual(await live.list('day'), [])
  await live.close()
  const next = await launch(t, { dist, dbPath: db })
  const html = await (await fetch(next.base + path)).text()
  assert.ok(html.includes('property="og:image" content="' + next.base + path + '.png"'))
  assert.ok(!html.includes('Usynlig'))
  assert.ok(html.includes('noindex,follow'))
  assert.ok(!html.includes('application/ld+json'))
  assert.ok(html.includes('data-target="' + ms + '"'))
  const res = await fetch(next.base + path + '.png')
  assert.equal(res.headers.get('content-type'), 'image/png')
  const png = Buffer.from(await res.arrayBuffer())
  assert.equal(png.readUInt32BE(16), 1200)
  assert.equal(png.readUInt32BE(20), 630)
  const en = await (await fetch(next.base + path + '?lang=en')).text()
  assert.ok(en.includes('Can you beat my time'))
  assert.ok(en.includes(next.base + path + '.png?lang=en'))
  const image = await fetch(next.base + path + '.png?lang=en')
  assert.equal(image.headers.get('content-type'), 'image/png')
  const english = Buffer.from(await image.arrayBuffer())
  assert.ok(!english.equals(png))
  assert.ok(png.equals(Buffer.from(await (await fetch(next.base + path + '.png')).arrayBuffer())))
})

function jumpResult(start, takeOff = false) {
  const run = createJump(start)
  const inputs = []
  while (run.status === 'running' && run.tick < 3600) {
    const trigger = takeOff && !inputs.length && run.s >= EDGE - 1.6
    if (trigger) inputs.push([run.tick, 2])
    stepJump(run, trigger ? 2 : 0)
  }
  assert.equal(run.status, 'finished')
  return { start, inputs, cm: run.cm }
}

function submitJump(base, data, api = 'scores') {
  return gameFetch(base + '/api/' + api + '?sport=jump', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

test('Lengste verifiserte hopp vinner hver periode, uavhengig av tidsjakten', async (t) => {
  let now = Date.parse('2026-12-15T20:00:00Z')
  const dbPath = join(temporary(t), 'scores.sqlite')
  const live = await launch(t, { dbPath, now: () => now })
  const [short, long] = [jumpResult(0), jumpResult(0, true)].sort((a, b) => a.cm - b.cm)
  assert.ok(short.cm < long.cm)
  const save = async (name, run) => {
    const response = await submitJump(live.base, {
      name,
      start: run.start,
      inputs: run.inputs,
      ms: 30000,
      cm: 30000,
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.deepEqual(await save('Åse', long), { name: 'Åse', ms: long.cm, rank: 1, podium: 1, improved: true })
  assert.equal((await save('åSE', short)).improved, false)
  assert.equal((await save('Bob', short)).rank, 2)
  assert.deepEqual(await (await fetch(live.api + '?sport=jump')).json(), {
    playersToday: 2,
    scores: [
      { name: 'Åse', ms: long.cm },
      { name: 'Bob', ms: short.cm },
    ],
  })
  assert.deepEqual(await live.list('all'), [])
  assert.equal((await live.post({ name: 'Åse', start: 0, inputs: [] })).status, 200)
  now += 24 * 3600 * 1000
  assert.equal((await save('Bob', long)).improved, true)
  await live.close()
  const next = await launch(t, { dbPath, now: () => now })
  const jumps = async (period) =>
    (await (await fetch(next.api + '?sport=jump&period=' + period)).json()).scores
  const bob = { name: 'Bob', ms: long.cm }
  assert.deepEqual(await jumps('day'), [bob])
  for (const period of ['week', 'all'])
    assert.deepEqual(await jumps(period), [bob, { name: 'Åse', ms: long.cm }])
  assert.deepEqual(await next.list('all'), [{ name: 'Åse', ms: play(0).ms }])
})

test('Hopp har heltallig avsats, høyst én sats og krever godkjent landing', async (t) => {
  const { base, api } = await launch(t)
  const good = { name: 'Ravn', start: 0, inputs: [] }
  for (const change of [
    { start: 0.5 },
    { start: -10 },
    {
      inputs: [
        [0, 2],
        [1, 2],
      ],
    },
    { inputs: [[0, -2]] },
    { inputs: [[3600, 0]] },
  ]) {
    assert.equal((await submitJump(base, { ...good, ...change })).status, 400)
  }
  assert.equal((await fetch(api + '?sport=ukjent')).status, 400)
  assert.equal((await submitJump(base, { ...good, inputs: [[3599, 1]] })).status, 422)
  for (const endpoint of ['scores', 'challenge']) {
    assert.equal((await submitJump(base, { ...good, inputs: [[0, 1]], cm: 10000 }, endpoint)).status, 422)
  }
  assert.deepEqual(await (await fetch(api + '?sport=jump')).json(), { scores: [], playersToday: 0 })
})

test('Lenker og delingskort viser verifisert hopplengde i meter uten å legge inn navn', async (t) => {
  const dist = temporary(t)
  const dbPath = join(temporary(t), 'scores.sqlite')
  writeFileSync(join(dist, 'index.html'), '<html><head><title>Spill</title></head><body></body></html>')
  const live = await launch(t, { dbPath, dist })
  const { start, inputs, cm } = jumpResult(0, true)
  const path = '/hopp/' + cm
  assert.equal((await fetch(live.base + path)).status, 404)
  const challenge = await submitJump(live.base, { start, inputs, ms: 1, name: 'Usynlig' }, 'challenge')
  assert.deepEqual(await challenge.json(), { ms: cm, path })
  await live.close()
  const { base, api } = await launch(t, { dbPath, dist })
  assert.deepEqual(await (await fetch(api + '?sport=jump')).json(), { scores: [], playersToday: 0 })
  assert.equal((await fetch(base + '/duell/' + cm + '?sport=jump')).status, 404)
  const home = await (await fetch(base + '/?hopp')).text()
  assert.ok(home.includes(base + '/hopp.png'))
  assert.equal((await fetch(base + '/hopp.png', { method: 'HEAD' })).headers.get('content-type'), 'image/png')
  const html = await (await fetch(base + path)).text()
  assert.ok(html.includes('data-target="' + cm + '"'))
  assert.ok(html.includes('Hopper du lenger enn ' + (cm / 100).toFixed(2).replace('.', ',') + ' m'))
  assert.ok(html.includes('property="og:image" content="' + base + path + '.png"'))
  assert.ok(!html.includes('Usynlig'))
  assert.ok(html.includes('noindex,follow'))
  assert.ok(!html.includes('application/ld+json'))
  const img = await fetch(base + path + '.png')
  assert.equal(img.headers.get('content-type'), 'image/png')
  const png = Buffer.from(await img.arrayBuffer())
  assert.equal(png.readUInt32BE(16), 1200)
  assert.equal(png.readUInt32BE(20), 630)
})

test('Topplisten spiller av sideveis len og skivinkel samtidig', async (t) => {
  const { post } = await launch(t)
  const run = play(0, [
    [609, 5],
    [649, 0],
  ])
  assert.equal(run.status, 'finished')
  const response = await post({ ...run, name: 'Svev' })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).ms, run.ms)
  assert.notEqual(run.ms, play(0).ms)
  assert.equal((await post({ name: 'Ugyldig', start: 0, inputs: [[1, 6]] })).status, 400)
})

test('Frikjøring kontrolleres på serveren og topplister og delingskort er knyttet til fjellkoden', async (t) => {
  const { base } = await launch(t)
  function post(route, seed, start = 0) {
    return gameFetch(base + '/api/' + route + '?sport=fri&seed=' + seed, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start, name: 'Snø', inputs: [], ms: 55555 }),
    })
  }
  assert.equal((await post('scores', 99)).status, 400)
  assert.equal((await post('scores', 123456, -6)).status, 422)
  const result = await (await post('scores', 123456)).json()
  assert.equal(result.rank, 1)
  assert.equal(result.ms, 887)
  const api = base + '/api/scores?sport=fri&seed='
  for (const period of ['day', 'week', 'all']) {
    assert.equal((await (await fetch(api + '123456&period=' + period)).json()).scores[0].ms, result.ms)
    assert.deepEqual((await (await fetch(api + '123457&period=' + period)).json()).scores, [])
  }
  const card = await (await post('challenge', 123456)).json()
  assert.equal(card.path, '/fri/123456/' + result.ms)
  const html = await (await fetch(base + card.path)).text()
  assert.ok(
    html.includes('data-target="' + result.ms + '"') &&
      html.includes('Ravnhøa') &&
      html.includes(card.path + '.png'),
  )
  assert.equal((await fetch(base + card.path + '.png')).headers.get('content-type'), 'image/png')
  assert.equal((await fetch(base + card.path.replace('123456', '123457'))).status, 404)
})

test('Åpen tur verifiserer sprett, deling og stopptid på egen toppliste', async (t) => {
  const { base } = await launch(t)
  const path = '?sport=tur&seed=123456'
  const { createDescent, LIMIT } = await import('../src/wild.js')
  const { startFree, stepFree } = await import('../src/freeride.js')
  const m = createDescent(123456),
    r = startFree(0, m)
  const inputs = [[200, 16]]
  while (r.tick < 1050 && r.status === 'running') stepFree(r, r.tick === 200 ? 16 : 0, m)
  assert.ok(r.points > 0 && r.hopTick === 201)
  const post = (route, ticks) =>
    gameFetch(base + '/api/' + route + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start: 0, name: 'Test', inputs, ticks, ms: 999999 }),
    })
  assert.equal((await post('scores', LIMIT + 1)).status, 400)
  assert.equal((await post('scores', undefined)).status, 400)
  assert.equal((await (await post('scores', r.tick)).json()).ms, r.points)
  const card = await (await post('challenge', r.tick)).json()
  assert.equal(card.path, '/tur/123456/' + r.points)
  const html = await (await fetch(base + card.path)).text()
  assert.ok(html.includes(card.path + '.png'))
  assert.equal((await fetch(base + card.path + '.png')).status, 200)
  assert.deepEqual((await (await fetch(base + '/api/scores?sport=fri&seed=123456')).json()).scores, [])
})

test('Serveren verifiserer turen etter oppretting og avviser videre kjøring etter skredfall', async (t) => {
  const { base } = await launch(t)
  const post = (until) =>
    fetch(base + '/api/challenge?sport=tur&seed=123456', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        start: 0,
        inputs: [
          [211, 1],
          [until, 0],
        ],
        ticks: 3366,
      }),
    })
  // The same inputs must still replay on the previous version with the original points.
  const { createDescent } = await import('../src/wild.js')
  const { startFree, stepFree } = await import('../src/freeride.js')
  const mountain = createDescent(123456, 3)
  const archive = startFree(0, mountain)
  while (archive.status === 'running' && archive.tick < 3366)
    stepFree(archive, archive.tick >= 211 && archive.tick < 300 ? 1 : 0, mountain)
  assert.equal(archive.points, 967)
  assert.equal((await (await post(300)).json()).ms, 957)
  assert.equal((await post(410)).status, 422)
})

async function ranked(base, query, body, endpoint = 'scores') {
  return gameFetch(base + '/api/' + endpoint + '?' + query, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
test('Et kortere hopp med bedre stil kan vinne. Gamle lengder og nye poeng holdes adskilt', async (t) => {
  const { base, api } = await launch(t)
  const query = 'sport=jump&scoring=points'
  const jump = (name, end) => ({
    name,
    start: 0,
    inputs: [
      [372, 2],
      [383, -1],
      [end, 0],
    ],
    total: 9999,
    style: 600,
  })
  const longer = await (await ranked(base, query, jump('Lang', 408))).json()
  const shorter = await (await ranked(base, query, jump('Stil', 414))).json()
  assert.equal(shorter.rank, 1)
  assert.ok(longer.details.cm > shorter.details.cm)
  assert.equal(shorter.ms, 1022)
  assert.equal(longer.ms, 1019)
  assert.equal((await (await ranked(base, query, jump('Stil', 408))).json()).improved, false)
  for (const period of ['day', 'week', 'all']) {
    const { scores } = await (await fetch(api + '?' + query + '&period=' + period)).json()
    assert.deepEqual(
      scores.map((x) => x.name),
      ['Stil', 'Lang'],
    )
    assert.deepEqual(scores[0].details, shorter.details)
  }
  assert.deepEqual(await (await fetch(api + '?sport=jump')).json(), { scores: [], playersToday: 0 })
  const card = await (await ranked(base, query, jump('Stil', 414), 'challenge')).json()
  assert.equal(card.path, '/hopp/p/1022')
  const page = await (await fetch(base + card.path)).text()
  assert.ok(page.includes('102,2 poeng') && page.includes('data-target="1022"'))
  assert.equal((await fetch(base + card.path + '.png')).headers.get('content-type'), 'image/png')
  assert.equal((await fetch(base + '/hopp/1022')).status, 404)
})
test('Alle grener deler en falliste. Serveren måler hodestups og avviser oppdiktede fall', async (t) => {
  const { base, api } = await launch(t)
  const query = 'sport=race&scoring=fall'
  const crash = (start) => ({
    name: 'Velt',
    start,
    inputs: [],
    headFirst: true,
    total: 999999,
    airCm: 9999,
    heightCm: 9999,
    airBonus: 9999,
  })
  const noBonus = await (await ranked(base, query, crash(-3))).json()
  assert.equal(noBonus.details.headFirst, false)
  assert.equal(noBonus.ms, noBonus.details.base)
  const first = await (await ranked(base, query, crash(4))).json()
  assert.equal(first.details.headFirst, true)
  assert.equal(first.details.heightCm, 14)
  assert.equal(first.details.airCm, 25)
  assert.equal(first.details.airBonus, 27)
  assert.equal(first.ms, 273)
  assert.equal(first.ms, Math.round(first.details.base * 1.5))
  assert.ok(first.details.degrees >= 360 && first.details.speed > 0 && first.details.cm > 0)
  const replay = await (await ranked(base, query, crash(4))).json()
  assert.deepEqual(replay.details, first.details)
  assert.equal(replay.improved, false)
  assert.equal((await ranked(base, query, crash(0))).status, 422)
  const jump = { name: 'Hopp', start: 9, inputs: [[404, 2]] }
  assert.equal((await ranked(base, 'sport=jump&scoring=points', jump)).status, 422)
  assert.equal((await ranked(base, 'sport=jump&scoring=fall', jump)).status, 200)
  const ski = { name: 'Fri', start: 0, inputs: [], ticks: 3071 }
  assert.equal((await ranked(base, 'sport=tur&seed=123456&scoring=fall', ski)).status, 200)
  for (const period of ['day', 'week', 'all']) {
    const { scores } = await (await fetch(api + '?scoring=fall&period=' + period)).json()
    assert.deepEqual(scores.map((r) => r.details.course).sort(), ['Fjellside', 'Frikjøring', 'Hoppbakke'])
    assert.ok(scores.every((row, i) => !i || row.ms <= scores[i - 1].ms))
  }
  assert.deepEqual(await (await fetch(api)).json(), { scores: [], playersToday: 0 })
})

test('Delingsmetadata følger modus og fjerner visningsvalg fra kanoniske lenker', async (t) => {
  const { base } = await launch(t)
  for (const [path, canonical, image] of [
    ['/index.html?natt=1', '/', 'lommehopp.png'],
    ['/?hopp&grafikk=ultra', '/?hopp', 'hopp.png'],
    ['/?fri=123456&natt=1', '/?fri', 'fri.png'],
  ]) {
    const html = await (await fetch(base + path)).text()
    assert.ok(html.includes('<link rel="canonical" href="' + base + canonical + '">'))
    assert.ok(html.includes('property="og:image" content="' + base + '/' + image + '"'))
    assert.ok(html.includes('name="twitter:image" content="' + base + '/' + image + '"'))
    assert.match(html, /name="twitter:image:alt" content="Rød skihopper/)
    assert.match(html, /property="og:image:alt" content="Rød skihopper/)
    assert.equal(html.match(/<title>/g).length, 1)
    assert.ok(html.includes('rel="apple-touch-icon"'))
    assert.ok(!html.includes('noindex'))
  }
  const review = await (await fetch(base + '/?review=control')).text()
  assert.ok(review.includes('noindex,nofollow'))
  assert.ok(!review.includes('review=control'))
})

test('Strømming av musikk støtter nettleserens byteforespørsler og retur til starten', async (t) => {
  const dist = temporary(t)
  writeFileSync(join(dist, 'test.mp3'), '0123456789')
  const { base } = await launch(t, { dist })
  for (const [range, status, content] of [
    ['bytes=0-1', 206, '01'],
    ['bytes=8-', 206, '89'],
    ['bytes=-3', 206, '789'],
    ['bytes=0-99', 206, '0123456789'],
    ['bytes=10-', 416, ''],
    ['', 200, '0123456789'],
  ]) {
    const res = await fetch(base + '/test.mp3', { headers: { range } })
    assert.equal(res.status, status)
    if (status === 206) assert.equal(res.headers.get('accept-ranges'), 'bytes')
    assert.equal(await res.text(), content)
  }
})

test('Frikjøring keeps verified jump length independently of points for each mountain', async (t) => {
  const { base } = await launch(t)
  const query = 'sport=tur&seed=123456'
  const api = base + '/api/scores?' + query
  const post = async (start, ticks) =>
    (await ranked(base, query, { name: 'Snø', start, ticks, inputs: [], jumpCm: 999999 })).json()
  const first = await post(-2, 3094)
  const second = await post(0, 3071)
  assert.ok(first.ms > second.ms && first.improved && !second.improved && second.jumpImproved)
  for (const period of ['day', 'week', 'all']) {
    const list = async (extra) => (await (await fetch(api + '&period=' + period + extra)).json()).scores
    assert.deepEqual(await list(''), [{ name: 'Snø', ms: first.ms }])
    assert.deepEqual(await list('&scoring=distance'), [{ name: 'Snø', ms: 395 }])
  }
  assert.equal(
    (await ranked(base, query + '&scoring=distance', { name: 'Snø', start: 0, inputs: [], ticks: 3071 }))
      .status,
    400,
  )
  assert.deepEqual(
    (await (await fetch(api.replace('123456', '123457') + '&scoring=distance')).json()).scores,
    [],
  )
})

test('Indekserbar HTML beskriver riktig gren uten å laste spillet', async (t) => {
  const { base } = await launch(t)
  const titles = new Set()
  for (const [route, label, help] of [
    ['/', 'gratis norsk skispill', 'målporten'],
    ['/?hopp', 'Hoppbakke', 'Velg startbom'],
    ['/?fri', 'Frikjøring', 'ti minutter'],
  ]) {
    const html = await (await fetch(base + route)).text()
    const title = html.match(/<title>(.+?)<\/title>/)[1]
    titles.add(title)
    assert.ok(title.includes(label))
    assert.ok(html.includes('property="og:url" content="' + base + route + '"'))
    assert.ok(html.includes('href="/spillguide.html"'))
    assert.ok(html.match(/<section id="modeHelp">([\s\S]*?)<\/section>/)[1].includes(help))
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])
    const [, page, game] = schema['@graph']
    assert.equal(page.url, base + route)
    assert.equal(page.name, title)
    assert.ok(html.includes('name="description" content="' + page.description + '"'))
    assert.equal(page.mainEntity['@id'], game['@id'])
    assert.equal(game['@type'], 'VideoGame')
    assert.equal(game.isAccessibleForFree, true)
  }
  assert.equal(titles.size, 3)
  const mountain = await (await fetch(base + '/?fri=123456&natt')).text()
  assert.ok(mountain.includes('property="og:url" content="' + base + '/?fri=123456"'))
  assert.ok(mountain.includes('Ravnhøa'))
})
