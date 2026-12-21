// Visual regression suite: npm run test:visual [-- --update] [--only fjellside,pond] [--repeat 3]
// Renders the scenes in test/visual/scenes.mjs deterministically from the build in dist/
// (or $GAME_DIST) on headless Chrome with SwiftShader (WebGL backend) and compares them
// with test/visual/baselines/*.png. On a mismatch it writes the actual image, a diff image
// and report.html/report.md to artifacts/visual/ and exits 1.
//   --update      rewrite the baselines from this run (after an intended visual change)
//   --repeat N    render everything N times and report the largest run-to-run difference
//   --only a,b    only pages whose mode contains one of the words
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createApp } from '../server.mjs'
import { pages } from '../test/visual/scenes.mjs'
import { compare, defaults, diffImage } from './visual-diff.mjs'

const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? '') : undefined)
const update = args.includes('--update')
const repeat = Number(option('--repeat') ?? 1)
const only = option('--only')?.split(',')
const out = option('--out') ?? 'artifacts/visual'
const baselines = 'test/visual/baselines'
// 2026-02-08 09:18 in Oslo, one of the four fixed skies in src/sky.json.
const T0 = Date.parse('2026-02-08T09:18:00+01:00')
// Baselines keep 5 bits per channel: ~half the PNG size, at most ±4 levels of error.
const BITS = 5

const quantize = (png) => {
  const q = 8 - BITS,
    copy = new PNG({ width: png.width, height: png.height })
  for (let i = 0; i < png.data.length; i++)
    copy.data[i] = (i & 3) === 3 ? 255 : Math.min(255, ((png.data[i] >> q) << q) + (1 << (q - 1)))
  return copy
}
const encode = (png) => PNG.sync.write(png, { colorType: 2, deflateLevel: 9 })

await mkdir(out, { recursive: true })
await mkdir(baselines, { recursive: true })
const dist = process.env.GAME_DIST || 'dist'
if (!existsSync(join(dist, 'index.html'))) throw new Error(`No build in ${dist}/: run npm run build first`)
const app = createApp({ dbPath: ':memory:', dist })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--mute-audio',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-rasterization',
  ],
})

// Scenes on a page render in sequence and may inherit state (tracks, spray) from the
// previous one, so --only picks whole pages: a baseline never depends on the filter.
const selected = pages.filter((p) => !only || only.some((o) => p.mode.includes(o)))

/** Renders every selected scene once; returns Map name → decoded PNG. */
async function render(round) {
  const shots = new Map()
  for (const page of selected) {
    const started = Date.now()
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 0.5,
      locale: 'nb-NO',
      timezoneId: 'Europe/Oslo',
      reducedMotion: 'reduce',
    })
    // Clicks and screenshots wait on SwiftShader frames; a hosted runner needs far more than 30 s.
    // `timeout` on a page in scenes.mjs raises it for modes that redraw slowly (Vannsklie's water).
    context.setDefaultTimeout(page.timeout ?? 180e3)
    const tab = await context.newPage()
    const errors = []
    tab.on('pageerror', (e) => errors.push(e.message))
    try {
      await tab.clock.install({ time: T0 })
      await tab.addInitScript(() => {
        Object.assign(localStorage, { sound: 'off', music: 'off', nick: 'Test', light: 'sol' })
        let state = 34
        Math.random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
      })
      await tab.goto(
        base + page.path + 'debug=1&vaer=sol&grafikk=kvalitet&renderer=webgl' + (page.hash ?? ''),
      )
      await tab.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 180e3 })
      for (const selector of page.enter ?? []) {
        await tab.waitForSelector(selector, { state: 'visible', timeout: 30e3 }).catch(() => null)
        if (await tab.isVisible(selector)) await tab.click(selector)
      }
      if (page.wait) await tab.waitForFunction(page.wait, null, { timeout: 120e3 })
      // Everything from here on sees the same clock, whatever the load took.
      await tab.clock.pauseAt(T0 + 10 * 60e3)
      for (const scene of page.scenes) {
        if (scene) {
          await tab.evaluate(
            ({ scene, hold }) => {
              if (hold) __GAME__.setPaused(true)
              return __GAME__.setScene(scene)
            },
            { scene, hold: page.hold },
          )
        }
        if (page.settle) await tab.clock.runFor(page.settle)
        const name = page.mode + '-' + (scene ?? 'page')
        shots.set(name, PNG.sync.read(await tab.screenshot({ type: 'png' })))
      }
      if (errors.length) console.warn(page.mode, 'page errors:', errors.slice(0, 3).join(' | '))
    } catch (error) {
      console.error(page.mode, 'failed:', error.message.split('\n')[0])
      for (const scene of page.scenes) shots.set(page.mode + '-' + (scene ?? 'page'), null)
    } finally {
      await context.close()
    }
    console.log(
      `round ${round + 1}: ${page.mode} ${page.scenes.length} scene(s) in ${((Date.now() - started) / 1000).toFixed(1)} s`,
    )
  }
  return shots
}

const tolerance = (name) => ({
  ...defaults,
  ...selected.find((p) => name.startsWith(p.mode + '-'))?.tolerance,
})
const rounds = []
for (let i = 0; i < repeat; i++) rounds.push(await render(i))
await browser.close()
app.close()

const shots = rounds[0]
const rows = []
let failed = 0
for (const [name, actual] of shots) {
  const row = { name, file: name + '.png' }
  rows.push(row)
  if (!actual) {
    row.status = 'error'
    failed++
    continue
  }
  if (repeat > 1) {
    // Run-to-run spread, the evidence for the tolerances.
    row.spread = rounds.slice(1).reduce(
      (worst, round) => {
        const other = round.get(name)
        if (!other) return { share: 1, block: 255, max: 255 }
        const c = compare(actual, other, tolerance(name))
        return {
          share: Math.max(worst.share, c.share),
          block: Math.max(worst.block, c.block),
          max: Math.max(worst.max, c.max),
        }
      },
      { share: 0, block: 0, max: 0 },
    )
  }
  const stored = join(baselines, row.file)
  if (update) {
    await writeFile(stored, encode(quantize(actual)))
    row.status = 'updated'
    continue
  }
  if (!existsSync(stored)) {
    row.status = 'missing baseline'
    failed++
    await writeFile(join(out, name + '.actual.png'), encode(actual))
    continue
  }
  const expected = PNG.sync.read(await readFile(stored))
  // Quantize like the stored baseline, so an unchanged frame compares as exactly equal.
  const frame = quantize(actual)
  // Masked rectangles ([x, y, width, height] in frame pixels) take the baseline's pixels:
  // content the fake clock cannot hold still (a playing video), named in scenes.mjs.
  for (const [x, y, w, h] of selected.find((p) => name.startsWith(p.mode + '-'))?.mask?.[name] ?? [])
    for (let row = y; row < Math.min(y + h, frame.height); row++) {
      const from = (row * frame.width + x) * 4
      expected.data.copy(frame.data, from, from, from + Math.min(w, frame.width - x) * 4)
    }
  const result = compare(expected, frame, tolerance(name))
  Object.assign(row, {
    status: result.ok ? 'pass' : 'fail',
    reason: result.reason,
    share: result.share,
    block: result.block,
    max: result.max,
  })
  if (!result.ok) {
    failed++
    await writeFile(join(out, name + '.actual.png'), encode(actual))
    await writeFile(join(out, name + '.expected.png'), encode(expected))
    if (result.delta)
      await writeFile(join(out, name + '.diff.png'), PNG.sync.write(diffImage(expected, result.delta)))
  }
}

const pct = (v) => (v === undefined ? '' : (v * 100).toFixed(3) + '%')
const num = (v) => (v === undefined ? '' : v.toFixed(1))
const md = [
  `# Visual regression report`,
  ``,
  `${rows.length} scenes, ${failed} failing${update ? ' (baselines updated)' : ''}. Tolerance: pixel>${defaults.pixel} on ≤${defaults.share * 100}% of pixels and ≤${defaults.block} mean in any ${defaults.window}px block.`,
  ``,
  `| scene | result | pixels over | worst block | max | ${repeat > 1 ? `spread over ${repeat} runs (share / block / max) |` : ''}`,
  `| --- | --- | ---: | ---: | ---: |${repeat > 1 ? ' --- |' : ''}`,
  ...rows.map(
    (r) =>
      `| ${r.name} | ${r.status}${r.reason ? ': ' + r.reason : ''} | ${pct(r.share)} | ${num(r.block)} | ${r.max ?? ''} |` +
      (r.spread ? ` ${pct(r.spread.share)} / ${num(r.spread.block)} / ${r.spread.max} |` : ''),
  ),
].join('\n')
const html = `<!doctype html><meta charset="utf-8"><title>Visual regression</title>
<style>body{font:14px system-ui;margin:24px;background:#111;color:#eee}img{width:320px;margin:2px}td,th{padding:4px 8px;text-align:left}.fail{color:#f66}.pass{color:#6c6}</style>
<h1>Visual regression: ${failed} of ${rows.length} failing</h1>
<table><tr><th>scene<th>result<th>pixels over<th>worst block<th>max</tr>
${rows.map((r) => `<tr class="${r.status}"><td>${r.name}<td>${r.status} ${r.reason ?? ''}<td>${pct(r.share)}<td>${num(r.block)}<td>${r.max ?? ''}</tr>`).join('\n')}
</table>
${rows
  .filter((r) => r.status === 'fail')
  .map(
    (r) =>
      `<h2>${r.name}</h2><p>${r.reason}</p><img src="${r.name}.expected.png" title="expected"><img src="${r.name}.actual.png" title="actual"><img src="${r.name}.diff.png" title="diff">`,
  )
  .join('\n')}`
await writeFile(join(out, 'report.md'), md + '\n')
await writeFile(join(out, 'report.html'), html)
await writeFile(join(out, 'report.json'), JSON.stringify(rows, null, 1))
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n')
console.log(md)
if (failed && !update)
  console.log(`\nSee ${out}/report.html. If the change is intended: npm run test:visual -- --update`)
process.exitCode = failed && !update ? 1 : 0
