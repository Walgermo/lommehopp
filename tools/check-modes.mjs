// npm run build && node tools/check-modes.mjs
// With GAME_URL set, exercise just the public entry flow. No attempts or scores.
import { chromium, webkit } from 'playwright'
import { createApp } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'

// PUBLIC_BUILD=1 exercises the public build, with Fjordrush gated separately.
const publicBuild = process.env.PUBLIC_BUILD === '1'
const rush = !publicBuild || !!process.env.VITE_RUSH_URL || (process.env.VERCEL_ENV === 'production' && process.env.RUSH_BETA === '1')
let base = process.env.GAME_URL
let app
if (!base) {
  app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  base = 'http://127.0.0.1:' + app.address().port + '/'
}
const browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
function mute() {
  localStorage.sound = 'off'
  localStorage.music = 'off'
}
try {
  for (const [mode, label] of ['Fjellside', 'Hoppbakke', 'Frikjøring'].entries()) {
    const mobile = mode === 2
    const p = await browser.newPage({
      locale: 'nb-NO',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 740 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: mode === 0 ? 'reduce' : 'no-preference',
    })
    await p.addInitScript(mute)
    p.setDefaultTimeout(15000)
    const errors = [],
      assets = new Set()
    p.on('request', (r) => {
      if (r.url().includes('/modus/')) assets.add(r.url())
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.url().includes('/modus/')) {
        if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()])
      }
    })
    if (mobile)
      await p.addInitScript(() => {
        localStorage.light = 'night'
      })
    // Hold the game module until we have inspected the first paint.
    let release
    const gate = new Promise((resolve) => { release = resolve })
    await p.route(/\/(assets\/main-[^/]+|src\/main)\.js(?:\?.*)?$/, async (route) => {
      await gate
      await route.continue()
    }, { times: 1 })
    await p.goto(base, { waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#loading')
    for (const selector of ['#welcome', '#menuButton', '#choose', '#drop', '#sports', '#modePicker'])
      assert.ok(await p.isHidden(selector), selector + ' during loading')
    release()
    await p.waitForSelector('#loading', { state: 'hidden' })
    assert.equal(assets.size, 0)
    if (mode === 0 && !process.env.GAME_URL) {
      // The reduced-motion welcome should settle while input keeps polling.
      await p.waitForTimeout(1100)
      const skipped = await p.evaluate(async () => {
        let last = window.__GAME__.perf.render.calls
        let idle = 0
        for (let i = 0; i < 12; i++) {
          await new Promise((resolve) => requestAnimationFrame(resolve))
          const calls = window.__GAME__.perf.render.calls
          if (calls === last) idle++
          last = calls
        }
        return idle
      })
      assert.ok(skipped >= 6, 'Reduced-motion welcome kept redrawing')
    }
    if (mobile) await p.tap('#welcome')
    else await p.keyboard.press('Enter')
    const cards = p.locator('#modePicker [data-preview]:not([hidden])')
    await cards.first().waitFor()
    assert.equal(await cards.count(), rush ? 8 : 7)
    assert.ok(await cards.last().isEnabled())
    assert.equal(await p.locator('#modePicker [data-leaders]').count(), 0)
    assert.equal(await p.locator('#modePicker .modes :not([hidden]) > small').count(), rush ? 8 : 7)
    await cards.first().focus()
    await p.keyboard.press('ArrowLeft')
    assert.ok(await p.locator('#pickerBuilder').evaluate((card) => card === document.activeElement))
    assert.equal(await p.isVisible('#pickerRush'), rush)
    if (rush) {
      await p.keyboard.press('ArrowLeft')
      assert.ok(await p.locator('#pickerRush').evaluate((card) => card === document.activeElement))
    }
    await p.keyboard.press('ArrowLeft')
    assert.ok(await p.locator('[data-preview=krasj]:focus').count())
    await p.keyboard.press('ArrowLeft')
    assert.ok(await p.locator('[data-preview=vannsklie]:focus').count())
    await p.keyboard.press('ArrowDown')
    const next = !rush ? '#pickerBuilder' : mobile ? '#pickerRush' : '[data-preview=fjellside]'
    assert.ok(await p.locator(next + ':focus').count())
    if (mode === 0) {
      // Audio can be streaming. Check each actual poster instead of waiting for network idle.
      await p.locator('#modePicker button:not([hidden]) video').evaluateAll((clips) =>
        Promise.all(
          clips.map((video) => {
            if (video.hasAttribute('src')) throw Error('Unexpected video request with reduced motion')
            const image = new Image()
            image.src = video.poster
            return image.decode()
          }),
        ),
      )
      assert.equal(assets.size, rush ? 8 : 7)
      assert.ok([...assets].every((url) => url.endsWith('.webp')))
    } else {
      await p.waitForFunction(() =>
        [...document.querySelectorAll('#modePicker button:enabled:not([hidden]) video')].every(
          (v) => v.muted && v.loop && v.currentTime > 0.1 && v.videoWidth > 0,
        ),
      )
    }
    assert.equal(
      await p.locator('.modeFooter a').evaluateAll((links) => links.map((link) => link.href).join(' ')),
      'https://www.linkedin.com/in/walgermo/ https://github.com/Walgermo/lommehopp',
    )
    const checkFooter = () =>
      p.locator('.modeFooter').evaluate((footer) => {
        const picker = footer.closest('dialog')
        const cards = picker.querySelector('.modes')
        const bottom = picker.clientHeight - parseFloat(getComputedStyle(picker).paddingBottom)
        if (
          Math.abs(footer.offsetTop + footer.offsetHeight - bottom) > 1 ||
          footer.offsetTop < cards.offsetTop + cards.offsetHeight
        )
          throw Error('Mode footer must sit below the cards at the bottom of the viewport')
      })
    await checkFooter()
    if (mode !== 1) {
      const openBench = async (selector) => {
        if (mobile) await p.tap(selector)
        else await p.click(selector)
        await p.waitForSelector('#collection #backToGame')
        await p.waitForFunction(() => [...document.querySelectorAll('#modePicker button:not([hidden]) video')].every(v => v.paused))
        await p.click('#collection #backToGame')
        await p.waitForSelector('#collection', { state: 'hidden' })
      }
      await openBench('#pickerBuilder')
      assert.ok(await p.isVisible('#modePicker'))
      if (mobile) await p.waitForFunction(() => [...document.querySelectorAll('#modePicker button:not([hidden]) video')].every(v => !v.paused))
    }
    await cards.first().waitFor()
    await cards.first().focus()
    let loading
    if (mode === 1) {
      await p.keyboard.press('ArrowRight')
      await p.keyboard.press('Escape')
      await p.waitForSelector('#welcome')
      assert.ok(await p.isHidden('#drop'))
      await p.keyboard.press('Space')
      await cards.first().waitFor()
      await cards.nth(1).hover()
      await p.waitForFunction(() => {
        const cards = document.querySelectorAll('[data-preview]')
        return (
          getComputedStyle(cards[0]).filter.includes('saturate') &&
          !getComputedStyle(cards[1]).filter.includes('saturate')
        )
      })
      // Observe the loading UI in the outgoing document. Some browsers queue
      // subsequent Playwright calls until the new page has committed.
      await p.exposeFunction('recordLoading', (text, card) => {
        loading = [text, card]
      })
      await p.evaluate(() => {
        document.querySelector('[data-preview=hoppbakke]').addEventListener('click', () => {
          requestAnimationFrame(() =>
            window.recordLoading(
              document.getElementById('modeStatus').innerText,
              document.querySelector('[aria-busy="true"]')?.dataset.preview,
            ),
          )
        })
      })
      await p.route(
        '**/?hopp',
        async (route) => {
          await p.waitForTimeout(250)
          await route.continue()
        },
        { times: 1 },
      )
    }
    if (mobile) {
      for (const [width, height] of [
        [320, 568],
        [768, 1024],
        [850, 660],
        [460, 320],
        [480, 320],
        [540, 360],
        [550, 360],
        [568, 320],
        [600, 500],
        [844, 390],
        [390, 844],
      ]) {
        await p.setViewportSize({ width, height })
        await checkFooter()
        assert.ok(
          await cards.evaluateAll((items) =>
            items.every((b) => {
              const r = b.getBoundingClientRect()
              return (
                r.x >= 0 &&
                r.right <= innerWidth &&
                r.y >= 0 &&
                r.bottom <= innerHeight &&
                b.scrollWidth <= b.clientWidth
              )
            }),
          ),
          'Cropping at ' + width,
        )
      }
      await cards.nth(mode).tap()
    } else {
      if (mode) await p.keyboard.press('ArrowRight')
      await p.keyboard.press(mode ? 'Enter' : 'Space')
    }
    if (mode) await p.waitForURL(base + (mobile ? '?fri' : '?hopp'))
    await p.waitForSelector('#loading', { state: 'hidden' })
    await p.waitForSelector('#drop')
    if (mode === 1) assert.deepEqual(loading, ['Laster Hoppbakke …', 'hoppbakke'])
    assert.ok(await p.isHidden('#sports'))
    assert.ok(await p.isHidden('#visual'))
    assert.match(await p.innerText('#menuButton'), /meny/i)
    if (mobile) await p.tap('#menuButton')
    else {
      assert.ok(await p.isVisible('#menuButton kbd'))
      await p.keyboard.press('Escape')
    }
    await p.click('#menuBuilder')
    await p.waitForSelector('#collection #backToGame')
    await p.keyboard.press('Escape')
    await p.waitForSelector('#collection', { state: 'hidden' })
    assert.ok(await p.isVisible('#gameMenu'))
    assert.equal((await p.locator('#sports [aria-current]').textContent()).trim(), label)
    await p.locator('#gameMenuTitle img').evaluate((logo) => logo.decode())
    await p.locator('#sports > a').evaluateAll((links) =>
      Promise.all(links.map((link) => {
        const image = new Image()
        image.src = getComputedStyle(link, '::before').backgroundImage.match(/url\("([^"]+)"\)/)[1]
        return image.decode()
      })),
    )
    assert.ok(await p.isHidden('#parkLink .coming'))
    assert.equal(await p.getAttribute('#parkLink', 'href'), '/triksparken.html')
    assert.equal(await p.getAttribute('#krasjLink', 'href'), '/krasj.html')
    assert.equal(await p.getAttribute('#pondLink', 'href'), '/vannsklie.html')
    for (const id of ['leaders', 'visual', 'skySwitch', 'audio', 'guide'])
      assert.ok(await p.isVisible('#gameMenu #' + id), id)
    assert.equal(await p.getAttribute('body', 'data-mode'), 'ready')
    assert.equal(await p.getAttribute('[data-sky=' + (mobile ? 'natt' : 'sol') + ']', 'aria-pressed'), 'true')
    assert.ok((await p.isHidden('#welcome')) && (await p.isHidden('#modePicker')))
    if (mobile) {
      assert.equal(await p.isVisible('#rushLink .coming'), !rush)
      assert.equal(await p.getAttribute('#rushLink', 'href'), rush ? '/fjordrush.html' : null)
      for (const [width, height] of [[320, 568], [390, 844], [640, 320], [740, 375], [1920, 1080], [2560, 1080], [430, 844]]) {
        await p.setViewportSize({ width, height })
        await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        assert.ok(await p.locator('#gameMenu').evaluate((d) =>
          d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight + 1
        ), 'Menu cropping at ' + width)
        const rect = await p.locator('#route').boundingBox()
        assert.ok(rect.x >= -0.5 && rect.x + rect.width <= width + 0.5, 'Route cropping at ' + width)
      }
    }
    const response = p.waitForResponse((r) => r.url().includes('/api/scores?period=day'))
    await p.click('#leaders')
    const scores = await response
    assert.ok(scores.ok())
    const query = new URL(scores.url()).searchParams
    assert.equal(query.get('sport') ?? 'race', ['race', 'jump', 'tur'][mode])
    if (mode === 1) assert.equal(query.get('scoring'), 'points')
    if (mode === 2) assert.match(query.get('seed'), /^\d{6}$/)
    await p.waitForSelector('#boardCourse')
    await p.waitForSelector('#todayStats')
    assert.match(await p.textContent('#krasjCount'), /^\d+$/)
    assert.match(await p.textContent('#pondCount'), /^\d+$/)
    assert.ok((await p.innerText('#boardCourse')).startsWith(label))
    assert.equal(await p.isVisible('[data-board=distance]'), mode === 2)
    assert.equal(await p.isVisible('[data-board=legacy]'), mode === 1)
    assert.equal(await p.isVisible('#mountainScope'), mode === 2)
    if (mode === 2) {
      async function checkScope(action, period, scope, scoring = null) {
        const response = p.waitForResponse(r => r.url().includes('/api/scores?period=' + period))
        await action()
        const res = await response
        assert.ok(res.ok())
        const params = new URL(res.url()).searchParams
        assert.equal(params.get('scope'), scope)
        assert.equal(params.get('seed'), scope ? null : query.get('seed'))
        assert.equal(params.get('scoring'), scoring)
      }
      await checkScope(() => p.click('[data-tab=week]'), 'week', 'all')
      await checkScope(() => p.click('[data-board=distance]'), 'week', 'all', 'distance')
      await checkScope(() => p.selectOption('#mountainScope', 'current'), 'week', null, 'distance')
      await checkScope(() => p.click('[data-board=normal]'), 'week', null)
      await checkScope(() => p.click('[data-tab=all]'), 'all', 'all')
      await checkScope(() => p.click('[data-board=fall]'), 'all', null, 'fall')
      assert.ok(await p.isHidden('#mountainScope'))
      await p.click('[data-board=normal]')
      await checkScope(() => p.click('[data-tab=day]'), 'day', null)
    }
    await p.click('#board .x')
    await p.click('#sports [aria-current]')
    assert.ok(await p.isHidden('#gameMenu'))
    assert.ok(await p.isVisible('#drop'))
    if (mode === 0) {
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      await p.reload()
      await p.click('#welcome')
      await p.waitForFunction(() => document.querySelector('#modePicker button:not([hidden]) video').currentTime > 0)
      await p.click('[data-preview=fjellside]')
      await p.waitForFunction(() => !document.querySelector('#modePicker button:not([hidden]) video[src]'))
      await p.waitForSelector('#drop')
      await p.click('#menuButton')
      await p.click('#sports a[href="/?hopp"]')
      await p.waitForURL('**/?hopp')
      await p.waitForSelector('#drop')
      await p.click('#menuButton')
      await p.click('#sports a[href="/"]')
      await p.waitForURL(base)
      await p.waitForSelector('#drop')
      await p.click('#menuButton')
      await p.click('#pondLink')
      await p.waitForURL(base + 'vannsklie.html')
      await p.waitForSelector('#drop:enabled')
    }
    assert.deepEqual(errors, [])
    console.log(label, 'passed', assets.size, 'preview assets')
    await p.close()
  }
  assert.equal((await fetch(base + 'fjordrush.html')).status, rush ? 200 : 404)
  assert.equal((await fetch(base + 'api/scores?sport=park')).status, 200)
  assert.equal((await fetch(base + 'api/scores?sport=krasj')).status, 200)
  {
    // The park and its leaderboard share a standalone page.
    const park = await browser.newPage({ locale: 'nb-NO', viewport: { width: 390, height: 844 } })
    await park.addInitScript(mute)
    park.setDefaultTimeout(15000)
    await park.goto(base + '#modus')
    await park.waitForSelector('[data-preview=fjellside]:focus')
    await park.keyboard.press('ArrowDown')
    await park.keyboard.press('ArrowRight')
    await park.waitForSelector('[data-preview=triksparken]:focus')
    await park.keyboard.press('Enter')
    await park.waitForURL(base + 'triksparken.html')
    await park.waitForSelector('#drop:enabled')
    await park.click('#brand')
    await park.click('[data-preview=vannsklie]')
    await park.waitForURL(base + 'vannsklie.html')
    await park.waitForSelector('#drop:enabled')
    await park.click('#brand')
    await park.click('[data-preview=krasj]')
    await park.waitForURL(base + 'krasj.html')
    await park.waitForSelector('#drop:enabled')
    await park.click('#brand')
    await park.click('[data-preview=fjellside]')
    await park.click('.brand')
    await park.waitForSelector('#modePicker[open]')
    await park.goto(base + 'triksparken.html#toppliste')
    await park.waitForSelector('#board[open]')
    await park.waitForFunction(() => document.getElementById('message').textContent !== 'Henter resultater …')
    assert.doesNotMatch(await park.innerText('#message'), /Fikk ikke kontakt/)
    if (rush) {
      await park.goto(base + '#modus')
      await park.click('#modeGroup')
      assert.deepEqual(
        await park.locator('[data-preview]:visible').evaluateAll((cards) => cards.map((card) => card.dataset.preview).sort()),
        ['fjordrush', 'krasj'],
      )
      assert.ok(await park.locator('[data-preview][hidden] video').evaluateAll((videos) => videos.every((v) => v.paused)))
      await park.keyboard.press('ArrowLeft')
      assert.equal(await park.locator('[data-preview]:visible').count(), 8)
      await park.click('#modeGroup')
      await park.click('[data-preview=krasj]')
      await park.waitForSelector('#party[open]')
      assert.equal(new URL(park.url()).searchParams.has('multiplayer'), false)
      await park.click('#partyLeave')
      await park.click('#modeShortcut')
      await park.waitForSelector('#pauseChoice[open]')
      await park.keyboard.press('Escape')
      await park.waitForSelector('#pauseChoice', { state: 'hidden' })
      assert.equal(await park.evaluate(() => document.activeElement.id), 'modeShortcut')
      await park.click('#brand')
      await park.click('#pickerRush')
      await park.waitForURL(base + 'fjordrush.html')
      await park.waitForSelector('#home')
    }
    await park.close()
    console.log('Triksparken, leaderboard and return to picker passed')
  }
  // Reproduce an accidental double tap near the centre on a storage-blocked phone.
  const phone = await browser.newPage({
    locale: 'nb-NO',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  phone.setDefaultTimeout(12000)
  const phoneErrors = []
  phone.on('pageerror', (e) => phoneErrors.push(e.message))
  await phone.addInitScript(() => {
    for (const key of ['sessionStorage', 'localStorage']) {
      Object.defineProperty(window, key, {
        get() {
          throw Error('storage disabled')
        },
      })
    }
  })
  await phone.goto(base)
  await phone.waitForSelector('#loading', { state: 'hidden' })
  await phone.touchscreen.tap(195, 422)
  await phone.waitForTimeout(110)
  await phone.touchscreen.tap(195, 422)
  await phone.waitForTimeout(350)
  assert.equal(phone.url(), base)
  assert.equal(await phone.isVisible('#modePicker'), true)
  await phone.tap('#modeSound')
  assert.equal(await phone.getAttribute('#modeSound', 'aria-label'), 'Slå på lyd')
  // Exercise slow script delivery, when the park markup precedes sound setup.
  await phone.route('**/assets/triksparken-*.js', async route => {
    await new Promise(resolve => setTimeout(resolve, 500))
    await route.continue()
  })
  await phone.tap('[data-preview=triksparken]')
  await phone.waitForSelector('#sound')
  assert.equal(await phone.getAttribute('#sound', 'aria-label'), 'Slå på lyd')
  await phone.tap('#brand')
  await phone.waitForSelector('#modePicker')
  assert.equal(await phone.getAttribute('#modeSound', 'aria-label'), 'Slå på lyd')
  await phone.tap('[data-preview=vannsklie]')
  await phone.waitForSelector('#sound')
  assert.equal(await phone.getAttribute('#sound', 'aria-label'), 'Slå på lyd')
  await phone.tap('#brand')
  await phone.waitForSelector('#modePicker')
  assert.equal(await phone.getAttribute('#modeSound', 'aria-label'), 'Slå på lyd')
  await phone.tap('#modeBack')
  await phone.waitForSelector('#welcome')
  await phone.tap('#welcome .primary')
  await phone.tap('[data-preview=hoppbakke]')
  await phone.waitForURL(base + '?hopp')
  await phone.waitForSelector('#loading', { state: 'hidden' })
  await phone.waitForSelector('#drop')
  assert.equal(phone.url(), base + '?hopp')
  assert.equal(await phone.getAttribute('#audio', 'aria-label'), 'Slå på lyd')
  await phone.tap('#jumpHills a[href*="cup=1"]')
  await phone.waitForSelector('#cupLevels')
  await phone.waitForSelector('#drop')
  assert.equal(await phone.getAttribute('#audio', 'aria-label'), 'Slå på lyd')
  assert.equal(new URL(phone.url()).hash, '')
  await phone.click('#menuButton')
  await phone.click('#sports a[href="/?fri"]')
  await phone.waitForURL(base + '?fri')
  await phone.waitForSelector('#drop')
  assert.equal(await phone.getAttribute('#audio', 'aria-label'), 'Slå på lyd')
  await phone.reload()
  await phone.waitForSelector('#welcome')
  // With sound untouched, we must also handle a throwing sessionStorage setter.
  await phone.goto(base)
  await phone.waitForSelector('#loading', { state: 'hidden' })
  await phone.tap('#welcome .primary')
  await phone.tap('[data-preview=fri]')
  await phone.waitForURL(base + '?fri')
  await phone.waitForSelector('#drop')
  assert.ok(await phone.isHidden('#welcome'))
  assert.deepEqual(phoneErrors, [])
  await phone.close()
  console.log('Double tap, back, mute and one-use navigation without storage passed')
} finally {
  await browser.close()
  app?.close()
}
