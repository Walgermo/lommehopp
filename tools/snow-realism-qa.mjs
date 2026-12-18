/**
 * Visual capture for LOM-28 snow realism.
 * Usage: GAME_URL=http://127.0.0.1:4173 OUT=/path/to/media/snow-realism-qa node tools/snow-realism-qa.mjs
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.GAME_URL || 'http://127.0.0.1:4173'
const out = process.env.OUT || '/cursor/stores/bc-e019eb34-e57b-402a-973d-e7b709c6b199/media/snow-realism-qa'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu'],
})

const errors = []
async function shot(page, name) {
  await page.waitForTimeout(400)
  const path = join(out, name)
  await page.screenshot({ path, type: 'png' })
  console.log('wrote', path)
  return path
}

try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    locale: 'nb-NO',
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript(() => {
    localStorage.nick = 'SnowQA'
    localStorage.grafikk = 'kvalitet'
  })

  // Solo ski / fjellside welcome with snow.
  await page.goto(base + '/?hopp&grafikk=kvalitet', { waitUntil: 'networkidle', timeout: 120000 })
  await page.waitForSelector('#loading', { state: 'hidden', timeout: 90000 })
  await page.waitForTimeout(1500)
  await shot(page, 'ski-welcome-kvalitet.png')

  if (await page.isVisible('#welcome')) {
    await page.click('#welcome')
    await page.waitForTimeout(400)
  }
  if (await page.isVisible('#modePicker')) {
    const fjell = page.locator('[data-preview=fjellside]')
    if (await fjell.count()) await fjell.click()
  }
  await page.waitForTimeout(1200)
  await shot(page, 'ski-menu-kvalitet.png')

  // Open graphics → kvalitet + sol if available.
  if (await page.isVisible('#menuButton')) {
    await page.click('#menuButton')
    if (await page.isVisible('#visual')) {
      await page.click('#visual')
      if (await page.isVisible('[data-tier=kvalitet]')) await page.click('[data-tier=kvalitet]')
      if (await page.isVisible('[data-sky=sol]')) await page.click('[data-sky=sol]')
      else if (await page.isVisible('[data-sky=klart]')) await page.click('[data-sky=klart]')
      if (await page.isVisible('#graphics .dismiss')) await page.click('#graphics .dismiss')
      if (await page.isVisible('#gameMenu .x')) await page.click('#gameMenu .x')
    }
  }
  await page.waitForTimeout(800)
  await shot(page, 'ski-kvalitet-snow.png')

  // Start a short run for piste close-up.
  if (await page.isVisible('#drop')) {
    await page.click('#drop')
    await page.waitForTimeout(2500)
    await shot(page, 'ski-run-piste.png')
    // Photo mode if reachable
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    if (await page.isVisible('#pauseOptions')) await page.click('#pauseOptions')
    if (await page.isVisible('#photoMode')) {
      await page.click('#photoMode')
      await page.waitForTimeout(600)
      await shot(page, 'ski-kvalitet-close.png')
      await page.keyboard.press('Escape')
    } else {
      await page.keyboard.press('f')
      await page.waitForTimeout(600)
      if (await page.isVisible('#photo')) await shot(page, 'ski-kvalitet-close.png')
    }
  }

  // Fjord Rush
  await page.goto(base + '/fjordrush.html?grafikk=kvalitet', { waitUntil: 'networkidle', timeout: 120000 })
  await page.waitForTimeout(2500)
  await shot(page, 'rush-kvalitet-snow.png')
  if (await page.isVisible('text=TRYKK') || (await page.isVisible('#welcome'))) {
    try {
      await page.click('#welcome', { timeout: 2000 })
    } catch {}
  }
  await page.waitForTimeout(1500)
  await shot(page, 'rush-lobby-snow.png')

  console.log(JSON.stringify({ errors: errors.slice(0, 20), out }, null, 2))
} finally {
  await browser.close()
}
