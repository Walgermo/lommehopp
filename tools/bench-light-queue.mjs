// Compare the two input paths to the same Rust/Wasm lighting worker. A
// shallow course copy forces sliced sampling, as for custom terrain.
// Keep this separate from rendering measurements.
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
})
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('**/empty.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>Lighting queue</title>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'empty.html')
  const result = await page.evaluate(async () => {
    const { lightBaker } = await import('/src/gpu/traced-light/bake-queue.js')
    const { chartWindow } = await import('/src/gpu/traced-light/scene-chart.js')
    const { raceTerrain } = await import('/src/finish.js')
    const { jumpField } = await import('/src/jump.js')
    const now = () => performance.now()
    const direction = [-0.6, 0.48, 0.64]
    const options = { rays: 12, stride: 4 }
    const rows = []
    for (const [name, terrain] of Object.entries({ race: raceTerrain, jump: jumpField })) {
      const bakers = [lightBaker({ ...terrain }, options, now), lightBaker(terrain, options, now)]
      for (let i = 0; i < 8; i++) {
        const bounds = chartWindow(0, (name === 'race' ? 224 : 0) + 32 * i)
        let reference
        for (const index of i % 2 ? [1, 0] : [0, 1]) {
          const baker = bakers[index]
          const start = now()
          const job = baker.begin(bounds, direction)
          // Sum the synchronous slices. Timer waits are wall time only.
          let light,
            main = now() - start,
            longest = 0
          while (!light) {
            const t = now()
            light = job.step(1)
            const ms = now() - t
            main += ms
            longest = Math.max(longest, ms)
            if (baker.stats.failed || now() - start > 10000) throw Error('Worker failure')
            if (!light) await new Promise((resolve) => setTimeout(resolve, 0))
          }
          rows.push({ name, i, path: index ? 'worker' : 'sliced', main, longest, elapsed: now() - start })
          if (baker.stats.completed !== i + 1) throw Error('Missing worker result')
          if (
            reference &&
            (reference.data.length !== light.data.length ||
              reference.low !== light.low ||
              reference.span !== light.span ||
              reference.data.some((v, k) => v !== light.data[k]))
          )
            throw Error('Lighting mismatch')
          reference = light
        }
      }
      for (const baker of bakers) baker.dispose()
    }
    return rows
  })
  console.log(JSON.stringify(result, null, 2))
} finally {
  await browser.close()
  await server.close()
}
