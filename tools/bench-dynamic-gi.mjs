#!/usr/bin/env node
// CPU micro-benchmark for LOM-16 dynamic GI aim() + temporal patches.
// No GPU / fullscreen — safe under lighting-upgrade GPU serialization.
//
// Usage:
//   node tools/bench-dynamic-gi.mjs
//   BENCH_OUT=docs/dynamic-gi-bench.json BENCH_HOST='cloud-agent' node tools/bench-dynamic-gi.mjs

import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import * as T from 'three/webgpu'
import { makeDynamicGi } from '../src/gpu/dynamic-gi.js'

const ITERS = Number(process.env.BENCH_ITERS || 400)
const WARM = Number(process.env.BENCH_WARM || 40)
const outPath = process.env.BENCH_OUT || 'docs/dynamic-gi-bench.json'

function percentile(sorted, p) {
  if (!sorted.length) return NaN
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[i]
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((a, b) => a + b, 0)
  return {
    n: sorted.length,
    median: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    mean: sum / sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
  }
}

const lamp = new T.SpotLight(0xfff3db, 100, 55, 0.585, 0.74, 2)
lamp.position.set(0.4, 1.85, 0.2)
lamp.target.position.set(0.1, 0, -6)
lamp.target.updateMatrixWorld()

// Gentle piste slope so rays hit within the lamp cone.
const terrain = {
  height: (x, s) => -0.08 * s + 0.02 * Math.sin(x * 0.4),
  slope: (x, s) => [0.02 * 0.4 * Math.cos(x * 0.4), -0.08],
}

const gi = makeDynamicGi(lamp, terrain, { temporal: 0.28 })
const samples = []
let bounceNear = 0
let bounceFar = 0

for (let i = 0; i < WARM + ITERS; i++) {
  // Nudge the lamp like a moving headlamp / character.
  const t = i * 0.017
  lamp.position.set(0.4 + 0.15 * Math.sin(t), 1.85, 0.2 + 0.08 * Math.cos(t * 0.7))
  lamp.target.position.set(0.1 * Math.sin(t * 0.5), 0, -6 - 0.4 * Math.sin(t * 0.3))
  lamp.target.updateMatrixWorld()
  gi.resetStats()
  const t0 = performance.now()
  gi.aim()
  const dt = performance.now() - t0
  if (i >= WARM) samples.push(dt)
  bounceNear = gi.sampleBounceCpu(0.1, terrain.height(0.1, 5) + 0.04, -5)
  bounceFar = gi.sampleBounceCpu(18, 0.2, -30)
}

const report = {
  when: new Date().toISOString(),
  host: process.env.BENCH_HOST || 'cloud-agent',
  suite: 'dynamic-gi-aim-cpu',
  notes:
    'CPU-only aim()+EMA over 5 snow patches. No WebGPU draw. Safe without GPU-BENCH CLAIM. Moving lamp mimics flashlight / character motion.',
  iters: ITERS,
  warm: WARM,
  temporal: gi.stats.temporal,
  activePatchesLast: gi.stats.activePatches,
  bounceNear,
  bounceFar,
  aimMs: summarize(samples),
}

await mkdir(dirname(outPath), { recursive: true })
await writeFile(outPath, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
console.log('wrote', outPath)
