#!/usr/bin/env node
// Production pond wave kernels. Run parity before timing; readback stays out of the game.
// Usage: BENCH_OUT=/tmp/waves.json node tools/bench-wave-field.mjs
import { chromium } from 'playwright'
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createServer } from 'vite'

const GROUPS = 12
const STEPS = 36

async function sample({ groups, steps }) {
  const T = await import('/node_modules/three/build/three.webgpu.js')
  const { createWaveFieldCPU, createWaveFieldGPU, pondWaveGrid } = await import('/src/gpu/wave-field.js')
  const { ENTRY, EXIT, HALF_WIDTH } = await import('/src/pond/physics.js')
  const renderer = new T.WebGPURenderer({ canvas: document.querySelector('canvas') })
  await renderer.init()
  const hasGpu = Boolean(renderer.backend?.isWebGPUBackend)
  const adapter = renderer.backend.device?.adapterInfo
  const hostInfo = {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    hardwareConcurrency: navigator.hardwareConcurrency,
    webgpu: Boolean(navigator.gpu),
    adapter: adapter && {
      vendor: adapter.vendor,
      architecture: adapter.architecture,
      device: adapter.device,
      description: adapter.description,
    },
    isFallbackAdapter: adapter?.isFallbackAdapter ?? null,
  }

  // Include odd and even buffer swaps, repeated moving impulses, edge hits,
  // a larger crash plume, an out-of-grid impulse and a complete reset.
  async function parity(cpu, gpu) {
    const { cols, rows } = cpu
    const expected = cpu.map.image.data
    const checks = {}
    async function compare(name) {
      const pixels = await renderer.backend.copyTextureToBuffer(gpu.map, 0, 0, cols, rows, 0)
      if (pixels.length !== expected.length) throw Error('Unexpected wave texture size')
      let maxDelta = 0
      let differingBytes = 0
      for (let i = 0; i < expected.length; i++) {
        const delta = Math.abs(pixels[i] - expected[i])
        if (delta) differingBytes++
        maxDelta = Math.max(maxDelta, delta)
      }
      // CPU intermediates use doubles and GPU uses floats. One byte of rounding
      // near a quantization threshold is fine, a systematic shift is not.
      if (maxDelta > 1 || differingBytes > expected.length * 0.001) {
        throw Error(`Wave mismatch ${cols}×${rows} at ${name}: ${maxDelta} max, ${differingBytes} bytes`)
      }
      checks[name] = { maxDelta, differingBytes }
    }
    await compare('initial')
    for (let step = 1; step <= 120; step++) {
      for (const field of [cpu, gpu]) {
        if (step <= 30) field.disturb(0.5 * Math.sin(step), ENTRY - 0.28 + (step - 1) * 0.32, 0.81, 0.093, 0.42)
        if (step === 2) field.disturb(-HALF_WIDTH, ENTRY + 1, 0.81, 0.1, 0.4)
        if (step === 3) field.disturb(HALF_WIDTH, EXIT, 0.81, 0.1, 0.4)
        if (step === 4) field.disturb(0, EXIT + 10, 1, 0.1, 0.4)
        if (step === 31) field.disturb(0.35, ENTRY + 10, 1.73, 0.12, 0.71)
        field.step()
        field.upload()
      }
      if ([1, 3, 30, 31, 120].includes(step)) await compare('step' + step)
    }
    cpu.reset()
    gpu.reset()
    await compare('reset')
    return checks
  }

  async function median(field, sync) {
    const times = []
    field.reset()
    for (let g = 0; g < groups; g++) {
      field.disturb(0, ENTRY + (EXIT - ENTRY) * 0.35, 0.9, 0.1, 0.4)
      // Exclude the previous batch and the untimed impulse from each sync sample.
      if (sync) await renderer.backend.device.queue.onSubmittedWorkDone()
      const t0 = performance.now()
      for (let s = 0; s < steps; s++) {
        field.step()
        field.upload()
      }
      if (sync) await renderer.backend.device.queue.onSubmittedWorkDone()
      times.push((performance.now() - t0) / steps)
    }
    times.sort((a, b) => a - b)
    return (times[groups / 2 - 1] + times[groups / 2]) / 2
  }

  const qualities = {}
  for (const [tier, name] of ['low', 'medium', 'high'].entries()) {
    const grid = pondWaveGrid(tier)
    const cpu = createWaveFieldCPU(grid)
    const gpu = createWaveFieldGPU(renderer, grid)
    qualities[name] = {
      cols: grid.cols,
      rows: grid.rows,
      cells: grid.cols * grid.rows,
      parity: gpu ? await parity(cpu, gpu) : null,
      cpuMedianMs: await median(cpu, false),
      gpuBatchedMedianMs: gpu ? await median(gpu, false) : null,
      gpuSynchronizedMedianMs: gpu ? await median(gpu, true) : null,
    }
    gpu?.dispose()
    cpu.map.dispose()
  }
  await renderer.dispose()
  return { hostInfo, hasGpu, backend: hasGpu ? 'webgpu' : 'webgl', qualities }
}

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { host: '127.0.0.1', port: 0, hmr: false },
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--enable-unsafe-webgpu'] })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.route('**/probe', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const results = await page.evaluate(sample, { groups: GROUPS, steps: STEPS })
  if (errors.length) throw Error(errors.join('\n'))
  const payload = {
    when: new Date().toISOString(),
    host:
      process.env.BENCH_HOST ||
      results.hostInfo.adapter?.architecture ||
      results.hostInfo.platform ||
      'unknown',
    methodology: {
      groups: GROUPS,
      stepsPerGroup: STEPS,
      note: 'Medians per step including packing. Batched GPU measures submission. Synchronized GPU drains the queue before and after each timed group. Texture parity readbacks precede timing.',
    },
    ...results,
  }
  const outPath = process.env.BENCH_OUT || 'artifacts/waves.json'
  await mkdir(dirname(outPath), { recursive: true })
  await writeFile(outPath, JSON.stringify(payload, null, 2))
  console.log('Wrote', outPath)
  console.log(JSON.stringify(payload, null, 2))
} finally {
  await browser?.close()
  await server.close()
}
