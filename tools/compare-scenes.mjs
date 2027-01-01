// node tools/compare-scenes.mjs artifacts/bench-scenes [...]
import { readFileSync, readdirSync } from 'node:fs'
import { basename } from 'node:path'
function median(arr) {
  const a = arr.sort((a, b) => a - b),
    mid = Math.floor(a.length / 2)
  return (a[mid] + a[a.length - 1 - mid]) / 2
}
for (const folder of process.argv.slice(2)) {
  console.log(
    basename(folder),
    'FPS, mean ms | median run p50/p95/p99/slowest1%/CPU95 ms | intervals >16.77ms | draws/triangles | upload B/frame',
  )
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
    const rows = JSON.parse(readFileSync(folder + '/' + file))
    const builds = Object.groupBy(rows, (r) => r.name)
    const stats = Object.entries(builds).map(([name, samples]) => {
      if (samples.some((s) => !s.ok)) return name + ' INVALID'
      const med = (fn) => Number(median(samples.map((s) => fn(s.result))).toFixed(2))
      const values = ['p50', 'p95', 'p99'].map((k) => med((r) => r.intervalMs[k]))
      values.push(
        med((r) => r.slowestPercentMs),
        med((r) => r.cpuMs.p95),
      )
      const total = (fn) => samples.reduce((s, r) => s + fn(r.result), 0)
      // Pool frame counts and elapsed time. Averaging FPS directly would
      // overweight faster trials. Percentiles remain medians of runs.
      const frames = total((r) => r.frames)
      const ms = total((r) => r.frames * r.intervalMs.mean) / frames
      const bytes = samples.every((s) => s.uploads)
        ? samples.flatMap((s) => Object.values(s.uploads)).reduce((sum, w) => sum + w.bytes, 0)
        : null
      return (
        name +
        ' ' +
        (1000 / ms).toFixed(1) + ' fps, ' + ms.toFixed(2) + ' ms | ' +
        values.join('/') +
        ' | ' +
        total((r) => r.over60Hz) +
        '/' +
        total((r) => r.frames) +
        ' | ' +
        med((r) => r.drawCalls.p50) +
        '/' +
        med((r) => r.triangles.p50) +
        (bytes == null ? '' : ' | ' + Math.round(bytes / frames))
      )
    })
    console.log(file.slice(0, -5), ...stats)
  }
}
