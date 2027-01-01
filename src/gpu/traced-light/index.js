/**
 * Traced light for a course: far sun shadows, sky visibility and snow
 * bounce, traced against the course's height chart and kept between frames.
 *
 * `makeTracedLight` owns the moving chart window. It traces a window around
 * the rider a few milliseconds a frame, swaps the finished chart in, and
 * starts the next one when the rider has moved on or the sun has turned.
 * Nothing is traced per pixel or per frame.
 *
 * The shader hooks are installed at once, on a blank chart with weight 0,
 * so every lit shader compiles in its final form at load. The first traced
 * chart only changes a texture and a few uniforms.
 */
import { realNow } from '../real-clock.js'
import { addRenderContext } from '../render-context.js'
import { chartWindow, sameWindow, windowSize } from './scene-chart.js'
import { lightBaker } from './bake-queue.js'
import { toChartDir } from './trace.js'
import { blankLightChart, keptLightContext, lightChartTexture } from './nodes.js'

/** Reflectance of the snow that bounces sunlight (fresh to settled snow: 0.8 to 0.9). */
export const SNOW_ALBEDO = 0.85

/** The sun has turned enough to trace again (cosine of ~1.5 degrees). */
const SUN_TURN = 0.99966

/**
 * @param {import('three/webgpu').Renderer} renderer
 * @param {{ height: Function, obstacles?: any[] }} terrain
 * @param {object} options
 * @param {import('three/webgpu').DirectionalLight} options.sun key light
 * @param {object} options.settings `renderFeatures(tier).tracedLight`
 * @param {ReturnType<typeof import('../../gi/stadium-light.js').stadiumLight>} [options.snow]
 * @param {number} [options.shadowFar] view distance where the sun's shadow maps end
 * @param {() => number} [options.now] game clock (ms), for the fade
 * @param {() => number} [options.workNow] real clock (ms), for the trace budget
 */
export function makeTracedLight(
  renderer,
  terrain,
  { sun, settings, snow, shadowFar = 30, now = () => performance.now(), workNow = realNow },
) {
  const { texel, rays, stride, width, length } = settings
  const baker = lightBaker(terrain, { rays, stride }, workNow)
  const chart = lightChartTexture(blankLightChart(windowSize(settings), texel))
  chart.weight.value = 0
  chart.shadowFar.value.set(shadowFar * 0.8, shadowFar)
  let remove = addRenderContext(renderer, (value) =>
    keptLightContext(value, chart, { sun, parts: settings.parts, snow }),
  )
  let job = null,
    jobKey = null,
    shown = null,
    fade = 0,
    clock = now(),
    spent = 0
  let requested, requestedDir
  const stats = { worker: baker.stats, bakes: 0, bakeMs: 0, lastBakeMs: 0, pending: false }

  function start(bounds, dir) {
    job?.cancel?.()
    job = baker.begin(bounds, dir)
    jobKey = { bounds, dir }
    spent = 0
    stats.pending = true
  }

  function land(light) {
    chart.update(light)
    shown = jobKey
    job = jobKey = null
    stats.bakes++
    stats.bakeMs += spent
    stats.lastBakeMs = spent
    stats.pending = false
  }

  return {
    stats,
    chart,
    /** True once a traced chart is on screen. */
    get traced() {
      return Boolean(shown)
    },
    /**
     * Once a frame. `focus` is the rider in world space, `direction` the
     * unit vector to the key light in world space.
     */
    update(focus, direction) {
      const time = now()
      const seconds = Math.min(0.1, Math.max(0, (time - clock) / 1000))
      clock = time
      const dir = toChartDir([direction.x, direction.y, direction.z])
      // The window being traced, else the one on screen, holds until the rider has left it behind.
      const bounds = chartWindow(focus.x, -focus.z, { texel, width, length }, (jobKey ?? shown)?.bounds)
      const turned = (key) => key.dir[0] * dir[0] + key.dir[1] * dir[1] + key.dir[2] * dir[2] < SUN_TURN
      const stale = (key) => !key || !sameWindow(key.bounds, bounds) || turned(key)
      // A light under the horizon lights nothing: fade out and trace nothing.
      const up = dir[1] > 0.01
      // A 32-unit snap can arrive faster than a bake during a fast run.
      // Finish overlapping forward work. Cancel immediately on a cut,
      // a turn of the sun or when the rider leaves the valid coverage.
      requested = up ? bounds : null
      requestedDir = dir
      const covered =
        job &&
        !turned(jobKey) &&
        Math.abs(focus.x - jobKey.bounds.cx) < width * 0.36 &&
        -focus.z >= jobKey.bounds.cs - 16 &&
        -focus.z < jobKey.bounds.maxS - 64
      if (job && !covered && !stale(shown)) {
        job.cancel?.()
        job = jobKey = null
        stats.pending = false
      }
      if (up && stale(shown) && (!job || (stale(jobKey) && !covered))) start(bounds, dir)
      if (job) {
        const t = workNow()
        // Before the first chart there is nothing to protect on screen yet
        // (loading, ready screen), so spend more of the frame.
        const light = job.step(shown ? settings.budgetMs : settings.firstBudgetMs)
        spent += workNow() - t
        if (light) land(light)
      }
      // Ease in when the first chart lands, and out when the light sets.
      const target = up && shown ? 1 : 0
      fade += Math.sign(target - fade) * Math.min(Math.abs(target - fade), seconds * 2)
      chart.weight.value = fade
      snow?.update(direction)
      chart.bounceLight.value.copy(sun.color).multiplyScalar(sun.intensity * SNOW_ALBEDO)
    },
    /**
     * Finish the trace in progress now and show it at full weight. For
     * placed scenes (captures, tests, photo mode), where a picture must not
     * depend on how many frames came before it.
     */
    settle() {
      if (requested && (jobKey ?? shown) && !sameWindow((jobKey ?? shown).bounds, requested))
        start(requested, requestedDir)
      if (job) {
        const t = workNow()
        const light = job.settle ? job.settle() : job.step(Infinity)
        spent += workNow() - t
        land(light)
      }
      if (shown) chart.weight.value = fade = 1
    },
    /** The cascades were re-planned (tier change): move the hand-over distance. */
    setShadowFar(far) {
      shadowFar = far
      chart.shadowFar.value.set(far * 0.8, far)
    },
    dispose() {
      baker.dispose()
      remove?.()
      remove = job = null
      snow?.dispose()
      chart.dispose()
    },
  }
}
