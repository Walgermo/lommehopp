import { drive as ski } from '../test/campaign-slopes-driver.mjs'
import { drive as navigate } from '../test/campaign-crossings-driver.mjs'
import { drive as sled } from '../test/campaign-rounds-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createApp } from '../server.mjs'
import { once } from 'node:events'
// Exercise the built game on an isolated, empty profile. No save or physics injection.
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const app = createApp({ dbPath: ':memory:' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const origin = 'http://127.0.0.1:' + app.address().port
const url = origin + '/fjellposten.html?renderer=webgl&grafikk=ytelse'
const p = await b.newPage({ viewport: { width: 840, height: 615 }, locale: 'en-US', reducedMotion: 'reduce' })
p.setDefaultTimeout(120000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (p.url().includes('fjellposten.html') && r.url().includes('/api/')) errors.push(r.url())
})
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
})
const shot = (name) =>
  p.screenshot({ path: 'artifacts/fjellposten/' + name + '.jpg', quality: 82, timeout: 30000 })
const click = async (s) => p.locator(s).first().click()
const save = () => p.evaluate(() => JSON.parse(localStorage.getItem('lh-post-v1-guest')))
// All three test controllers are pure functions of the on-screen prompt.
// Inject them before page load, without changing the game or reading its state.
function controls(ski, navigate, sled) {
  if (!location.pathname.endsWith('/fjellposten.html')) return
  const id = new URL(location.href).searchParams.get('stop')
  const drive = ['ridge', 'forest'].includes(id)
    ? ski
    : ['kite', 'channel'].includes(id)
      ? navigate
      : id === 'rounds'
        ? sled
        : null
  const keys = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', action: 'Space' }
  let held = {},
    last = '',
    tick = 0,
    controller,
    run,
    stamp,
    clock = 0,
    sampled
  const queue = []
  function stopInput(cue) {
    const at = (key, value = true, delay = 36) => queue.push({ key, value, time: tick + delay })
    const tap = (key) => {
      at(key)
      at(key, false, 48)
    }
    if (!last) {
      if (id === 'park') at('down')
      if (id === 'cafe') at('right')
      if (id === 'cabin' || id === 'pond') at('up')
    }
    if (cue !== last) {
      if (cue === 'Turn now!') at(window.trail)
      if (cue === 'Release now!') at(id === 'park' ? 'down' : window.trail, false)
      if (cue.startsWith('Release ·')) at('right', false)
      if (cue.includes('Push now!') || cue.includes('Jump now!')) tap('action')
      if (cue.startsWith('Target · chandelier') || cue.startsWith('Release ↑')) at('up', false)
      if (cue.includes('Tap ↓') || (cue.includes('↓ Raise') && !last.includes('↓ Raise'))) tap('down')
      if (cue.includes('Tap ↑') || (cue.includes('↑ Lower') && !last.includes('↑ Lower'))) tap('up')
      if (id === 'fjord') {
        if (cue.includes('Hold →')) at('right')
        if (cue.includes('Hold ←')) at('left')
        if (cue.includes('Release') || (cue.includes('✓') && !cue.includes('Hold'))) {
          at('left', false)
          at('right', false)
        }
      }
    }
    const next = { ...held }
    while (queue.length && queue[0].time <= tick) {
      const { key, value } = queue.shift()
      next[key] = value
    }
    last = cue
    return next
  }
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) =>
    raf((ts) => {
      // 100 ms per frame. The game consumes 12 normal physics ticks per frame.
      if (ts !== stamp) {
        clock += 100
        stamp = ts
      }
      cb(clock)
      const output = document.querySelector('.cue')
      if (!output?.textContent || sampled === clock) return
      sampled = clock
      if (run !== output) {
        run = output
        held = {}
        last = ''
        tick = 0
        queue.length = 0
        controller = drive?.(id, Number(document.querySelector('#trip').dataset.part))
      }
      const next = controller ? controller(tick, output.textContent) : stopInput(output.textContent)
      for (const [key, code] of Object.entries(keys))
        if (!!next[key] !== !!held[key])
          window.dispatchEvent(new KeyboardEvent(next[key] ? 'keydown' : 'keyup', { code }))
      held = next
      tick += 12
    })
}
await p.addInitScript({ content: '(' + controls + ')(' + [ski, navigate, sled].join(',') + ')' })
try {
  await p.goto(url)
  await p.locator('.atlas').waitFor()
  const viewport = p.viewportSize()
  await p.evaluate(() => document.fonts.ready.then(() => true))
  for (const [width, height] of [
    [320, 568], [390, 844], [568, 320], [600, 800], [768, 660], [800, 540], [844, 390], [1024, 640],
  ]) {
    await p.setViewportSize({ width, height })
    const start = await p.locator('.brief .primary').boundingBox()
    assert.ok(start && start.y >= 0 && start.y + start.height <= height, 'Start trip at ' + width)
  }
  await p.setViewportSize(viewport)
  await shot('map')
  const leg = (id) => [id, id, id]
  const route = [
    'summit',
    ...leg('ridge'),
    'fork',
    'rock',
    ...leg('kite'),
    'park',
    ...leg('rounds'),
    'cafe',
    ...leg('forest'),
    'pond',
    ...leg('channel'),
    'fjord',
    'fork',
    'jump',
    'cabin',
  ]
  for (const [i, id] of route.entries()) {
    if (await p.locator('.spread').count()) {
      await click('[data-stop=' + id + ']')
      await click('.primary')
    }
    await p.waitForSelector('[data-phase=ready]')
    assert.equal(new URL(p.url()).searchParams.get('stop'), id)
    assert.equal(await p.locator('[data-do=guide]').getAttribute('aria-pressed'), 'false')
    if (id === 'summit') {
      await p.setViewportSize({ width: 568, height: 320 })
      const release = await p.locator('[data-do=start]').boundingBox()
      const panel = await p.locator('.panel.ready').boundingBox()
      assert.ok(release && panel && release.y >= panel.y && release.y + release.height <= panel.y + panel.height,
        'Release skier fits without scrolling on a short landscape screen')
      await p.setViewportSize(viewport)
      await click('[data-do=sound]')
    }
    await p.evaluate(
      (dir) => {
        window.trail = dir
      },
      route[i + 1] === 'rock' ? 'right' : 'left',
    )
    await click('[data-do=start]')
    await p.waitForSelector('[data-phase=run]')
    if (id === 'summit') {
      await p.keyboard.press('Escape')
      await click('[data-do=resume]')
    }
    await p.waitForTimeout(350)
    await shot('run-' + i + '-' + id)
    await p.waitForSelector('.recap')
    console.log(i, id, await p.locator('.recap p').first().innerText())
    assert.ok(await p.locator('.success').count())
    const state = await save()
    assert.equal(state.guided, false)
    if (state.legs[id]) assert.equal(state.legs[id].length, i - route.indexOf(id) + 1)
    else assert.ok(state.stamps[id])
    if (i === 1) {
      await p.reload()
      await p.waitForSelector('.spread')
      assert.equal(await p.locator('[data-stop=ridge]').getAttribute('aria-pressed'), 'true')
      continue
    }
    await click('.primary')
    await p.waitForSelector('.paper,.spread,[data-phase=ready]')
    if (id === 'fjord') {
      assert.equal(Object.keys(state.first).length, 7)
      await shot('card')
      await click('[data-go=flip]')
      await shot('reverse')
      await click('.message .primary')
      await p.waitForSelector('.spread')
    }
  }
  assert.equal(Object.keys((await save()).stamps).length, 9)
  assert.equal(Object.keys((await save()).first).length, 7)
  await p.locator('.reward').waitFor()
  assert.equal(await p.locator('.paper .stamp').count(), 9)
  await shot('all')
  await click('[data-go=edition]')
  assert.equal(await p.locator('.paper .stamp').count(), 7)
  await p.goto(origin + '/?renderer=webgl&grafikk=ytelse&prewarm=0#modus')
  await p.waitForSelector('#modePicker[open]')
  await click('#pickerBuilder')
  await p.locator('.postPatch').waitFor({ timeout: 20000 })
  await p.waitForTimeout(1600)
  await shot('skistua')
  await click('.postPatch')
  await p.locator('.reward').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS')
} catch (e) {
  console.error(e, errors)
  console.log(await p.locator('body').innerText())
  await shot('failure')
  process.exitCode = 1
} finally {
  await b.close()
  app.close()
}
