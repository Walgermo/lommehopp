import { chromium } from 'playwright'
import { createServer } from 'vite'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
const dir = mkdtempSync(tmpdir() + '/jumper-')
const server = await createServer({
  cacheDir: dir + '/vite',
  server: { host: '127.0.0.1', port: 6194 },
  configFile: false,
})
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('**/sculpt.html', (r) => r.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto(server.resolvedUrls.local[0] + 'sculpt.html')
  const variants =
    process.argv.length > 2 ? process.argv.slice(2) : ['modern', 'vintage', 'alpine', 'classic', 'retro']
  for (const style of variants) {
    const result = await page.evaluate(
      async (kind) => (await import('/tools/sculpt.js')).generate(kind),
      style,
    )
    writeFileSync(dir + '/base.glb', Buffer.from(result))
    execFileSync(
      'blender',
      [
        '-b',
        '--factory-startup',
        '--python-exit-code',
        '1',
        '-P',
        'tools/Hopper.py',
        '--',
        style,
        dir + '/base.glb',
      ],
      { stdio: 'inherit' },
    )
  }
} finally {
  await browser.close()
  await server.close()
  rmSync(dir, { recursive: true })
}
