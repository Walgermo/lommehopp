import { compileSnapshot } from './compile-stats.js'
import { realNow } from './real-clock.js'
import { excludedFromPass } from './pass-exclusion.js'
import { assets } from '../core/assets.js'

/**
 * Shared shader / pipeline warm-up behind each mode's loading state.
 *
 * `compileAsync` only sees what is visible and in front of the camera at
 * start, and skips shadow maps entirely, so the first crash, spray, lamp or
 * replay effect used to compile mid-run. Pipeline keys depend on the render
 * target (format, MSAA), the MRT outputs, the light set and shadow state, so
 * the reliable way to build them is to run the mode's own draw.
 *
 * `prewarm` does that: it calls each `draws` callback (the mode's real draw
 * in a representative state) while every `renderer.render` of a registered
 * scene temporarily shows hidden objects and turns off frustum culling for
 * the camera's layers. Shadow maps re-render in the same draw, so caster
 * pipelines are built too. Lights stay as they are: the light set is part of
 * every material's key, so a draw callback that needs another light set
 * (the night lamp) must set it up itself. Visibility and culling are restored
 * after each render; the caller then draws its real start frame.
 *
 * Objects (and their subtrees) are skipped when `exclude(object)` is true or
 * `object.userData.prewarm === false`, and while a mirror or capture pass holds
 * them out of its own texture (pass-exclusion.js).
 */

const drawable = (o) => o.isMesh || o.isPoints || o.isLine || o.isSprite

function revealFor(root, camera, exclude, changed) {
  const visit = (o) => {
    if (o.isLight || o.isCamera || o.userData?.prewarm === false || excludedFromPass(o) || exclude?.(o)) return
    if (camera && !o.layers.test(camera.layers)) {
      // Children may still be on the camera's layers.
      if (o.visible) for (const child of o.children) visit(child)
      return
    }
    if (!o.visible) {
      // An empty placeholder geometry cannot be drawn; leave it for its owner.
      const g = o.geometry
      if (g && !g.index && !Object.keys(g.attributes ?? {}).length) return
      changed.push(o, 'visible', false)
      o.visible = true
    }
    if (o.frustumCulled && drawable(o)) {
      changed.push(o, 'frustumCulled', true)
      o.frustumCulled = false
    }
    for (const child of o.children) visit(child)
  }
  for (const child of root.children) visit(child)
}

function restore(changed, from = 0) {
  for (let i = changed.length - 3; i >= from; i -= 3) changed[i][changed[i + 1]] = changed[i + 2]
  changed.length = from
}

/** Let the loading label paint between heavy draws. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * WebGL: wait on a fence. The browser queues GL calls to its GPU process, so
 * the main thread is done with the warm-up draws long before they have run
 * (7-8 s on SwiftShader). Until they have, no frame is shown and no input is
 * delivered, so ending the loading state early only shows a dead start button.
 */
async function settleWebGL(gl, timeout) {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!sync) return // Context lost.
  gl.flush()
  const end = realNow() + timeout
  try {
    do await new Promise((resolve) => setTimeout(resolve, 16))
    while (!gl.isContextLost() && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && realNow() < end)
  } finally {
    gl.deleteSync(sync)
  }
}

/**
 * Wait for submitted GPU work: pipeline creation on WebGPU, queued draws on
 * WebGL. Capped so a stalled or lost device cannot hold the loading state.
 * The WebGL cap is only a backstop: the page cannot respond before the queue
 * is empty anyway.
 */
export async function settleGpu(renderer, timeout) {
  const gl = renderer?.backend?.isWebGLBackend && renderer.backend.gl
  if (gl) return settleWebGL(gl, timeout ?? 60000)
  const done = renderer?.backend?.device?.queue?.onSubmittedWorkDone?.()
  if (!done) return
  let timer
  await Promise.race([
    done.catch(() => {}),
    new Promise((resolve) => (timer = setTimeout(resolve, timeout ?? 4000))),
  ]).finally(() => clearTimeout(timer))
}

/**
 * Run `draw` synchronously while every render of `scenes` shows hidden
 * objects without frustum culling. For modes without a loading state (a new
 * Fjordrush course), call it around the first real frame.
 */
export function withReveal(renderer, scenes, draw, exclude) {
  const targets = new Set(scenes)
  const render = renderer.render
  const changed = []
  // Instance property: render passes, shadow maps and mirrors all call
  // renderer.render through it, so every pass of the draw sees the reveal.
  renderer.render = function (scene, camera) {
    if (!targets.has(scene)) return render.apply(this, arguments)
    const mark = changed.length
    revealFor(scene, camera, exclude, changed)
    try {
      return render.apply(this, arguments)
    } finally {
      restore(changed, mark)
    }
  }
  try {
    return draw()
  } finally {
    restore(changed)
    if (renderer.render !== render) delete renderer.render
    if (renderer.render !== render) renderer.render = render
  }
}

/**
 * @param {import('three/webgpu').WebGPURenderer} renderer
 * @param {object} options
 * @param {import('three').Object3D[]} options.scenes Scenes whose hidden objects are revealed while drawing.
 * @param {Array<() => void>} options.draws The mode's real draw in each state to warm.
 * @param {(object: import('three').Object3D) => boolean} [options.exclude]
 * @param {number} [options.budget] Stop warming further states after this many ms of draws. The last
 *   draw always runs: it returns the scene to its start state.
 * @param {number} [options.timeout] Cap on the final GPU wait (ms); see settleGpu.
 * @returns {Promise<{ pipelines: number, programs: number, compute: number, ms: number, draws: number } | null>}
 */
export async function prewarm(renderer, { scenes, draws, exclude, budget = Infinity, timeout }) {
  if (!renderer || !draws?.length) return null
  const before = compileSnapshot()
  const started = realNow()
  // Several loading screens are only a label over the canvas. Keep the
  // warm-up frames (with every hidden effect shown) off the screen.
  const style = renderer.domElement?.style
  const visibility = style?.visibility
  if (style) style.visibility = 'hidden'
  let count = 0
  // Models still streaming in for this scene (a rider mould, the lantern) are part of it.
  await assets.settled('high')
  const drawing = realNow()
  try {
    for (const draw of draws) {
      await pause()
      if (count && realNow() - drawing > budget && draw !== draws.at(-1)) continue
      try {
        withReveal(renderer, scenes, draw, exclude)
        count++
      } catch (error) {
        console.warn('[lommehopp] prewarm draw skipped', error)
      }
    }
  } finally {
    if (style) style.visibility = visibility
  }
  await settleGpu(renderer, timeout)
  const after = compileSnapshot()
  const result = {
    pipelines: after.pipelines - before.pipelines,
    programs: after.programs - before.programs,
    compute: after.compute - before.compute,
    ms: Math.round(realNow() - started),
    draws: count,
  }
  if (typeof window !== 'undefined') window.__LOMMEHOPP_PREWARM__ = result
  return result
}

export const prewarmInternals = { revealFor, restore }
