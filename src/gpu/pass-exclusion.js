/**
 * Objects a render pass must never draw, whatever else changes visibility.
 *
 * Water samples its planar mirror and its opaque capture, so drawing the water
 * into either one reads and writes the same texture. WebGPU rejects the whole
 * pass for that and WebGL reports a feedback loop. `visible = false` alone is
 * not enough: the warm-up behind the loading label (src/gpu/prewarm.js) shows
 * hidden objects to build their pipelines. It leaves the ones held here alone.
 */
const held = new Set()

/** Whether a pass being drawn right now excludes `object`. */
export function excludedFromPass(object) {
  return held.has(object)
}

/**
 * Hide `objects` for one pass. Empty entries are ignored. Objects that were
 * already hidden are held too, and stay hidden afterwards.
 *
 * @param {Iterable<import('three').Object3D | null | undefined>} objects
 * @returns {() => void} restores visibility; call it in `finally`
 */
export function excludeFromPass(objects) {
  const taken = []
  for (const object of objects) {
    if (!object || held.has(object)) continue
    held.add(object)
    taken.push(object, object.visible)
    object.visible = false
  }
  return () => {
    for (let i = 0; i < taken.length; i += 2) {
      held.delete(taken[i])
      taken[i].visible = taken[i + 1]
    }
    taken.length = 0
  }
}
