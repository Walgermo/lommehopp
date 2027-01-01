import { raceTerrain } from '../../finish.js'
import { jumpField } from '../../jump.js'
import { classic, venue } from '../../jump-hills.js'
import { sceneChartSteps } from './scene-chart.js'
import { bakeLightChart, lightChartJob } from './trace.js'
import { detailEnabled } from '../detail-policy.js'

// Built-in courses can be reconstructed in the light worker. Custom terrain
// closures and practice hills still use sliced sampling and transferable arrays.
// Only one request can be in flight. A seek cancels it, so an old chart can
// never replace a newer one, including after a renderer recovery.
export function lightBaker(terrain, options, now) {
  // Workers have no page URL to select a practice hill. Only send the
  // canonical objects, never a course with overrides or a streamed seed.
  const course =
    terrain === raceTerrain ? 'race' : terrain === jumpField && venue.hill === classic ? 'jump' : null
  let worker, previous
  const stats = { completed: 0, failed: 0 }
  let available = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && detailEnabled('wasm')
  function stop() {
    if (worker) {
      worker.onmessage = worker.onerror = null
      worker.terminate()
      worker = null
    }
  }
  function begin(bounds, direction) {
    const fallback = () => lightChartJob(terrain, bounds, direction, options, now)
    if (!available) return fallback()
    const steps = sceneChartSteps(terrain, bounds, previous)
    function remember(chart) {
      const { width, depth, texel, minX, minS, ground } = chart
      previous = { width, depth, texel, minX, minS, ground }
      return chart
    }
    let pending = false,
      deadline,
      light,
      reference
    function fail() {
      stop()
      stats.failed++
      available = false
      reference = fallback()
    }
    function send(chart) {
      try {
        worker ??= new Worker(new URL('./bake-worker.js', import.meta.url), {
          type: 'module',
          name: 'Terrain light',
        })
        worker.onmessage = ({ data }) => {
          if (!data) return fail()
          stats.completed++
          light = data
          pending = false
          worker.onmessage = worker.onerror = null
        }
        worker.onerror = fail
        if (course) worker.postMessage({ course, bounds, options, direction })
        else {
          const { ground, ...fields } = chart
          worker.postMessage({ chart: fields, options, direction }, [fields.stand.buffer, fields.top.buffer])
        }
        pending = true
        deadline = now() + 5000
      } catch {
        fail()
      }
    }
    return {
      cancel() {
        if (pending) stop()
      },
      step(ms) {
        if (light) return light
        if (pending && now() > deadline && !reference) fail()
        if (reference) return reference.step(ms)
        if (pending) return null
        if (course) {
          send()
          return null
        }
        const end = now() + ms
        do {
          const row = steps.next()
          if (row.done) {
            send(remember(row.value))
            break
          }
        } while (now() < end)
        return null
      },
      // A synchronous capture cannot wait on a worker event in this task.
      settle() {
        if (light) return light
        if (!pending && !reference) {
          for (;;) {
            const row = steps.next()
            if (row.done) return bakeLightChart(remember(row.value), direction, options)
          }
        }
        if (pending) stop()
        return (reference ?? fallback()).step(Infinity)
      },
    }
  }
  return {
    begin,
    stats,
    dispose() {
      stop()
      previous = null
    },
  }
}
