import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gameClock, gameFetch } from './attempt.mjs'
import { courseBoard, skier } from './course-board.mjs'
import { createApp } from '../server.mjs'
import { courses } from '../courses.mjs'
import {
  TARGETS,
  ORDER,
  tierFor,
  progress,
  nextIn,
  suggestion,
  recordTarget,
  formatTarget,
  describe,
} from '../src/progress.js'
import { disciplines } from '../src/goals.js'

const witnesses = JSON.parse(
  readFileSync(new URL('./fixtures/target-witnesses.json', import.meta.url), 'utf8'),
)
const memory = () => {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) }
}

test('every scored discipline has three ordered, positive targets', () => {
  assert.deepEqual(Object.keys(TARGETS).sort(), Object.keys(disciplines).sort())
  assert.deepEqual([...ORDER].sort(), Object.keys(disciplines).sort())
  for (const [mode, { lower, tiers }] of Object.entries(TARGETS)) {
    assert.equal(tiers.length, 3, mode)
    assert.ok(
      tiers.every((v) => Number.isInteger(v) && v > 0),
      mode,
    )
    for (let i = 1; i < 3; i++) assert.ok(lower ? tiers[i] < tiers[i - 1] : tiers[i] > tiers[i - 1], mode)
  }
})

test('tiers, storage and the next target lead through the modes', () => {
  const store = memory()
  const [bronze, silver, gold] = TARGETS.race.tiers
  assert.equal(tierFor('race', gold), 3)
  assert.equal(tierFor('race', silver + 1), 1)
  assert.equal(tierFor('race', bronze + 1), 0)
  assert.equal(tierFor('race', 0), 0)
  assert.deepEqual(suggestion(store), { mode: 'race', tier: 0, target: bronze })
  let result = recordTarget('race', silver, store)
  assert.deepEqual([result.before, result.after], [0, 2])
  assert.deepEqual(result.next, { mode: 'race', tier: 2, target: gold })
  assert.equal(result.elsewhere.mode, 'jump')
  // A worse run never lowers the stored best.
  result = recordTarget('race', bronze, store)
  assert.deepEqual([result.before, result.after], [2, 2])
  assert.equal(progress(store).race.best, silver)
  // Course versions count for their discipline; unknown modes and bad scores are ignored.
  recordTarget('krasj2', TARGETS.krasj.tiers[0], store)
  assert.equal(progress(store).krasj.tier, 1)
  assert.equal(recordTarget('rush', 5000, store), null)
  assert.equal(recordTarget('pond', NaN, store), null)
  assert.deepEqual(recordTarget('pond', 0, store), {
    mode: 'pond',
    before: 0,
    after: 0,
    next: { mode: 'pond', tier: 0, target: TARGETS.pond.tiers[0] },
    elsewhere: null,
  })
  assert.equal(progress(store).pond.best, null)
  assert.equal(nextIn('pond', store).tier, 0)
  store.setItem('lh-targets-v1', '{broken')
  assert.equal(progress(store).race.best, null)
})

test('targets read naturally in Norwegian', () => {
  assert.equal(formatTarget('race', 61234), '1:01,23')
  assert.equal(formatTarget('jump', 665), '66,5 p')
  assert.equal(describe({ mode: 'race', tier: 1, target: 6600 }), 'Sølv: under 0:06,60')
  assert.match(describe({ mode: 'park', tier: 2, target: 5000 }), /^Gull: 5\s000 p$/)
})

// Gold must be reachable: a scripted log reaches it on the server's own verification path.
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lommehopp-targets-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('scripted logs reach gold through server verification in every mode', async (t) => {
  const dist = temporary(t)
  writeFileSync(join(dist, 'index.html'), readFileSync(new URL('../index.html', import.meta.url)))
  const server = createApp({ dbPath: ':memory:', trustProxy: false, attemptNow: gameClock(), dist })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/scores'
  const verify = async (query, body) => {
    const response = await gameFetch(base + query, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Mål', model: 'modern', ...body }),
    })
    assert.equal(
      response.status,
      200,
      query + ' ' + (response.status === 200 ? '' : await response.clone().text()),
    )
    return (await response.json()).ms
  }
  const race = await verify('', { start: 0, inputs: witnesses.race.log })
  assert.ok(race <= TARGETS.race.tiers[2], 'race ' + race)
  const jump = await verify('?sport=jump&scoring=points', {
    start: witnesses.jump.arg,
    inputs: witnesses.jump.log,
  })
  assert.ok(jump >= TARGETS.jump.tiers[2], 'jump ' + jump)
  const { createDescent, LIMIT } = await import('../src/wild.js')
  const { startFree, stepFree } = await import('../src/freeride.js')
  const m = createDescent(witnesses.tur.arg)
  const r = startFree(0, m)
  let c = 0,
    d = 0
  const log = witnesses.tur.log
  for (let tick = 0; tick < LIMIT && r.status === 'running'; tick++) {
    if (log[c]?.[0] === tick) d = log[c++][1]
    stepFree(r, d, m)
    if (d >= 11) d -= 16
  }
  const tur = await verify('?sport=tur&seed=' + witnesses.tur.arg, { start: 0, inputs: log, ticks: r.tick })
  assert.ok(tur >= TARGETS.tur.tiers[2], 'tur ' + tur)
})

for (const [mode, sport] of [
  ['park', 'park'],
  ['pond', 'pond'],
  ['krasj', 'krasj2'],
]) {
  test(mode + ': a scripted log reaches gold through server verification', async (t) => {
    const { physics, maxTicks } = courses.get(sport)
    const { log } = witnesses[mode]
    const run = physics.createRun()
    let c = 0,
      mask = 0
    while (!run.done && run.tick < maxTicks) {
      if (log[c]?.[0] === run.tick) mask = log[c++][1]
      physics.step(run, mask)
    }
    const { submit } = await courseBoard(t, sport)
    const response = await submit({ ticks: run.tick, inputs: log }, skier)
    assert.equal(response.status, 200)
    const { ms } = await response.json()
    assert.ok(ms >= TARGETS[mode].tiers[2], mode + ' ' + ms)
  })
}
