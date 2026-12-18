#!/usr/bin/env node
// Micro-benchmark for pond wave steps: CPU (incl. packing) vs WebGPU compute.
// Mirrors the methodology in GitHub issue #1 (stationary impulse, fixed steps).
//
// Usage: node tools/bench-wave-field.mjs
// Requires Chrome with WebGPU (Playwright channel=chrome).

import { chromium } from 'playwright'
import { writeFile, mkdir } from 'node:fs/promises'
import { createServer } from 'vite'

const QUALITIES = [
  { name: 'low', resolution: 3 },
  { name: 'medium', resolution: 4 },
  { name: 'high', resolution: 5 },
]
const GROUPS = 12
const STEPS = 36

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { host: '127.0.0.1', port: 0, hmr: false },
})
await server.listen()
const origin = server.resolvedUrls.local[0]

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu'],
})
const page = await browser.newPage()
await page.goto(origin + 'index.html')

const hostInfo = await page.evaluate(async () => {
  const adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : null
  const info = adapter?.info
    ? {
        vendor: adapter.info.vendor,
        architecture: adapter.info.architecture,
        device: adapter.info.device,
        description: adapter.info.description,
      }
    : null
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    hardwareConcurrency: navigator.hardwareConcurrency,
    webgpu: Boolean(navigator.gpu),
    adapter: info,
    isFallbackAdapter: adapter?.isFallbackAdapter ?? null,
  }
})

const results = await page.evaluate(
  async ({ qualities, groups, steps }) => {
    const T = await import('/node_modules/three/build/three.webgpu.js')
    const { createWaveFieldGPU } = await import('/src/gpu/wave-field.js')
    const { ENTRY, EXIT, HALF_WIDTH } = await import('/src/pond/physics.js')

    const width = 2 * (HALF_WIDTH + 0.16)
    const length = EXIT - ENTRY

    function cpuField(resolution) {
      const cols = Math.round(width * resolution) + 1
      const rows = length * resolution + 1
      const size = cols * rows
      let h = new Float32Array(size)
      let previous = new Float32Array(size)
      const foam = new Float32Array(size)
      const bytes = new Uint8Array(4 * size)
      const dt = 1 / 60
      const k = (6 * dt * resolution) ** 2
      const dx = (cols - 1) / width
      function disturb(x, s, radius, force, froth) {
        const u = (x + width / 2) * dx
        const v = (s - ENTRY) * resolution
        const r = radius * resolution
        const x0 = Math.max(1, Math.floor(u - r))
        const x1 = Math.min(cols - 2, Math.ceil(u + r))
        const y0 = Math.max(1, Math.floor(v - r))
        const y1 = Math.min(rows - 2, Math.ceil(v + r))
        for (let y = y0; y <= y1; y++) {
          for (let i = x0; i <= x1; i++) {
            const q = ((i - u) ** 2 + (y - v) ** 2) / (r * r)
            if (q >= 1) continue
            const j = y * cols + i
            previous[j] += force * (1 - 4 * q) * (1 - q) ** 2
            foam[j] = Math.min(1.3, foam[j] + froth * (1 - q) ** 2)
          }
        }
      }
      function step() {
        for (let y = 1; y < rows - 1; y++) {
          const end = (y + 1) * cols - 1
          for (let i = y * cols + 1; i < end; i++) {
            const z = h[i]
            const bend = h[i - 1] + h[i + 1] + h[i - cols] + h[i + cols] - 4 * z
            previous[i] = z + (z - previous[i]) * 0.958 + k * bend
            foam[i] = Math.max(foam[i] * 0.982, Math.min(1, (z - 0.023) * 11))
          }
        }
        const old = previous
        previous = h
        h = old
      }
      function upload() {
        for (let i = cols; i < size - cols; i++) {
          bytes[4 * i] = Math.min(255, Math.max(0, 128.5 + h[i] * 320))
          bytes[4 * i + 1] = Math.min(255, Math.max(0, 128.5 + (h[i + 1] - h[i - 1]) * 85 * dx))
          bytes[4 * i + 2] = Math.min(255, Math.max(0, 128.5 + (h[i - cols] - h[i + cols]) * 85 * resolution))
          bytes[4 * i + 3] = Math.min(255, foam[i] * 220)
        }
      }
      return { cols, rows, size, disturb, step, upload }
    }

    function median(xs) {
      const s = [...xs].sort((a, b) => a - b)
      return s[Math.floor(s.length / 2)]
    }

    const canvas = document.createElement('canvas')
    const renderer = new T.WebGPURenderer({ canvas, forceWebGL: false })
    await renderer.init()
    const hasGpu = Boolean(renderer.backend?.isWebGPUBackend)

    const out = { hasGpu, backend: hasGpu ? 'webgpu' : 'webgl', qualities: {} }

    for (const q of qualities) {
      const cpu = cpuField(q.resolution)
      const cpuTimes = []
      for (let g = 0; g < groups; g++) {
        cpu.disturb(0, ENTRY + length * 0.35, 0.9, 0.1, 0.4)
        const t0 = performance.now()
        for (let s = 0; s < steps; s++) {
          cpu.step()
          cpu.upload()
        }
        cpuTimes.push((performance.now() - t0) / steps)
      }

      let gpuTimes = null
      let gpuSyncTimes = null
      if (hasGpu) {
        const gpu = createWaveFieldGPU(renderer, {
          cols: cpu.cols,
          rows: cpu.rows,
          resolution: q.resolution,
          width,
          entry: ENTRY,
        })
        if (gpu) {
          await gpu.reset()
          gpuTimes = []
          gpuSyncTimes = []
          for (let g = 0; g < groups; g++) {
            await gpu.disturb(0, ENTRY + length * 0.35, 0.9, 0.1, 0.4)
            const t0 = performance.now()
            for (let s = 0; s < steps; s++) {
              await gpu.step()
              await gpu.upload()
            }
            gpuTimes.push((performance.now() - t0) / steps)
            // Synchronized: wait for GPU queue drain via an empty submit fence.
            const t1 = performance.now()
            for (let s = 0; s < steps; s++) {
              await gpu.step()
              await gpu.upload()
            }
            if (renderer.backend?.device?.queue) {
              await renderer.backend.device.queue.onSubmittedWorkDone()
            }
            gpuSyncTimes.push((performance.now() - t1) / steps)
          }
          gpu.dispose()
        }
      }

      out.qualities[q.name] = {
        cells: cpu.size,
        cpuMedianMs: median(cpuTimes),
        gpuBatchedMedianMs: gpuTimes ? median(gpuTimes) : null,
        gpuSynchronizedMedianMs: gpuSyncTimes ? median(gpuSyncTimes) : null,
      }
    }

    renderer.dispose()
    return out
  },
  { qualities: QUALITIES, groups: GROUPS, steps: STEPS },
)

await browser.close()
await server.close()

await mkdir('docs', { recursive: true })
const payload = {
  when: new Date().toISOString(),
  host: process.env.BENCH_HOST || hostInfo.adapter?.architecture || hostInfo.platform || 'unknown',
  hostInfo,
  methodology: {
    groups: GROUPS,
    stepsPerGroup: STEPS,
    note: 'Medians across groups. CPU includes packing. GPU batched is compute+pack without explicit queue sync between groups; synchronized drains the queue after each group.',
  },
  ...results,
}
const outPath = process.env.BENCH_OUT || 'docs/webgpu-wave-bench.json'
await writeFile(outPath, JSON.stringify(payload, null, 2))
console.log('Wrote', outPath)
console.log(JSON.stringify(payload, null, 2))
