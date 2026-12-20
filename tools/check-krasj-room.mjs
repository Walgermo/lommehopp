// Build first, then node tools/check-krasj-room.mjs. No production accounts,
// emails, multiplayer hosts or leaderboard writes are needed.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { testInbox } from './test-inbox.mjs'
import { createApp } from '../server.mjs'
import { attachRush } from '../rooms.mjs'

const inbox = testInbox()
const server = createApp({ dbPath: ':memory:', auth: inbox.auth, dist: process.env.GAME_DIST })
const stop = attachRush(server)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const errors = [],
  pages = [],
  results = new Map()
const out = process.env.RENDER_OUT
const shot = async (p, name) => {
  if (out) await p.screenshot({ path: out + '/' + name + '.png' })
}
async function skier(name, index, room) {
  const touch = index % 2 === 1
  const backend = touch ? 'webgl' : 'webgpu'
  const p = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    hasTouch: touch,
    isMobile: touch,
    locale: touch ? 'en-US' : 'nb-NO',
  })
  pages.push(p)
  p.setDefaultTimeout(22000)
  const key = (index + 1).toString().repeat(64)
  const registration = await p.request.post(base + '/api/profile', {
    headers: { Authorization: 'Bearer ' + key },
    data: { action: 'register', name, ...(await inbox.proof(name + '@example.com')) },
  })
  assert.equal(registration.status(), 200)
  const { profile } = await registration.json()
  await p.addInitScript(
    ({ profile, key }) => {
      Object.assign(localStorage, {
        'lh-player-v1': key,
        'lh-profile-v1': JSON.stringify(profile),
        nick: profile.name,
        sound: 'off',
        music: 'off',
      })
    },
    { profile, key },
  )
  p.on('pageerror', (e) => errors.push([name, e.message]))
  p.on('console', (m) => {
    if (m.type() === 'error' || /validation error|shader error/i.test(m.text()))
      errors.push([name, m.text().slice(0, 160)])
  })
  p.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/(scores|ticket)/.test(r.url()))
      errors.push([name, 'unexpected solo write'])
  })
  p.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.type === 'state' && m.phase === 'results')
        results.set(
          name,
          m.riders.map((r) => [r.name, r.score]),
        )
    }),
  )
  await p.goto(base + '/krasj.html?renderer=' + backend + '&grafikk=ytelse' + (room ? '&room=' + room : ''))
  await p.waitForFunction(() => window.__GAME__?.ready)
  assert.equal(await p.evaluate(() => __GAME__.perf.backend), backend)
  if (!room) {
    await shot(p, 'solo-' + index)
    await p.click('#multiplayer')
  }
  return p
}
const read = (p) => p.evaluate(() => __GAME__.state.multiplayer)
const wait = (p, phase, n) =>
  p.waitForFunction(
    ([phase, n]) => {
      const state = window.__GAME__?.state?.multiplayer
      return state?.phase === phase && state?.players === n
    },
    [phase, n],
    { timeout: 40000 },
  )
try {
  const quick = process.env.QUICK_PLAY === '1'
  const n = Number(process.env.PLAYERS || 4)
  assert.ok([2, 3, 4].includes(n))
  const host = await skier('Siri', 0)
  await host.click(quick ? '#partyQuick' : '#partyCreate')
  await wait(host, 'lobby', 1)
  const { code } = await read(host)
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.ok(await host.isDisabled('#partyStart'))
  for (let i = 1; i < n; i++) {
    const p = await skier(['Siri', 'Erik', 'Mari', 'Even'][i], i, !quick && i === 1 ? code : null)
    if (quick) await p.click('#partyQuick')
    else {
      if (i === 1) assert.equal(await p.inputValue('#partyCode'), code)
      else await p.fill('#partyCode', code.toLowerCase())
      await p.click('#partyJoin')
    }
    await wait(p, 'lobby', i + 1)
  }
  const guest = pages[1]
  await wait(host, 'lobby', n)
  await shot(host, 'lobby')
  await shot(guest, 'lobby-touch')
  assert.match(await guest.innerText('#partyLabel'), /Round 1/i)
  await guest.click('#partyReady')
  await host.waitForFunction(() => document.querySelector('#partyStart').disabled)
  await guest.click('#partyReady')
  const seat = await read(guest)
  await guest.reload()
  await wait(guest, 'lobby', n)
  assert.equal((await read(guest)).id, seat.id)
  console.log(n + ' seats confirmed, ' + (quick ? 'quick play' : 'invite') + ', readiness and reload OK')
  await host.click('#partyStart')
  await wait(host, 'countdown', n)
  await shot(host, 'countdown')
  await Promise.all(pages.map((p) => wait(p, 'race', n)))
  await host.keyboard.down('ArrowRight')
  await host.waitForTimeout(390)
  await host.keyboard.up('ArrowRight')
  await guest.keyboard.down('ArrowLeft')
  await guest.waitForTimeout(220)
  await guest.keyboard.up('ArrowLeft')
  await shot(host, 'race')
  await shot(guest, 'race-touch')
  await host.waitForTimeout(2500)
  await shot(host, 'village')
  await Promise.all(pages.map((p) => wait(p, 'results', n)))
  await Promise.all(pages.map((p) => p.waitForSelector('#partyFull')))
  assert.equal(results.size, n)
  const scores = results.get('Siri')
  assert.equal(scores.length, n)
  for (const value of results.values()) assert.deepEqual(value, scores)
  assert.ok(scores.some(([, points]) => points > 0))
  assert.ok(new Set(scores.map((row) => row[1])).size > 1)
  console.log('Identical final standings', scores)
  await shot(host, 'results')
  await shot(guest, 'results-touch')
  await host.click('#partyFull')
  await host.waitForSelector('#exitReplay')
  await host.click('#replayPause')
  await host.locator('#timeline').focus()
  await host.keyboard.press('End')
  assert.equal(await host.evaluate(() => __GAME__.state.score), scores.find(([name]) => name === 'Siri')[1])
  await host.click('#exitReplay')
  for (const p of pages.slice(1)) await p.click('#partyReady')
  await host.click('#partyStart')
  await Promise.all(pages.map((p) => wait(p, 'countdown', n)))
  assert.equal((await read(host)).round, 2)
  await host.click('#partyExit')
  await host.click('#partyLeave')
  await wait(guest, 'lobby', n - 1)
  await guest.waitForSelector('#partyStart')
  await host.waitForSelector('#drop')
  assert.ok(!new URL(host.url()).searchParams.has('room'))
  assert.deepEqual(errors, [])
  console.log('Replay, rematch, host migration and solo return OK')
} catch (e) {
  for (const [i, p] of pages.entries()) {
    console.log(
      i,
      await read(p).catch(() => null),
      await p
        .locator('#party')
        .innerText({ timeout: 500 })
        .catch(() => ''),
    )
    await shot(p, 'error-' + i).catch(() => {})
  }
  console.log(errors)
  throw e
} finally {
  await browser.close()
  stop()
  server.close()
  server.closeAllConnections()
}
