import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 5179 } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('**/empty.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>Worker benchmark</title>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'empty.html')
  console.log(
    await page.evaluate(async () => {
      const hill = await import('/src/physics.js')
      const { buildSceneChart, chartWindow } = await import('/src/gpu/traced-light/scene-chart.js')
      const { bakeLightChart } = await import('/src/gpu/traced-light/trace.js')
      const chart = buildSceneChart(hill, chartWindow(0, 80, {}))
      const direction = [-0.6, 0.48, 0.64],
        options = { rays: 16, stride: 4 }
      let worker
      const run = () =>
        new Promise((resolve, reject) => {
          worker ??= new Worker('/src/gpu/traced-light/bake-worker.js', { type: 'module' })
          worker.onerror = (e) => reject(Error(e.message))
          worker.onmessage = (e) => resolve(e.data)
          const send = { ...chart, ground: undefined, stand: chart.stand.slice(), top: chart.top.slice() }
          worker.postMessage({ chart: send, direction, options }, [send.stand.buffer, send.top.buffer])
        })
      const samples = []
      for (let i = 0; i < 8; i++) {
        const start = performance.now()
        const reference = bakeLightChart(chart, direction, options)
        const mid = performance.now()
        const light = await run()
        samples.push({ js: Math.round(mid - start), roundTrip: Math.round(performance.now() - mid) })
        if (!light || reference.data.some((v, k) => v !== light.data[k])) throw Error('Lighting mismatch')
      }
      worker.terminate()
      return { size: [chart.width, chart.depth], samples }
    }),
  )
} finally {
  await browser.close()
  await server.close()
}
