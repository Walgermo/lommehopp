import {
  cameraProjectionMatrix,
  viewportSize,
  clamp,
  dot,
  float,
  length,
  max,
  mix,
  smoothstep,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { particleUV } from './billboards.js'

// Project the visible velocity segment in the active viewport, including
// split-screen and offscreen views. Supply camera-space units per exposure.
export function sprayFootprint(center, depth, velocity, exposure, width, limit, streak) {
  const motion = velocity.xy.add(center.xy.mul(velocity.z).div(depth)).mul(vec2(1, -1)).mul(exposure)
  const span = length(motion).min(limit)
  streak.assign(motion.div(max(0.00001, length(motion))).mul(span.div(width.add(span))))
  const pixels = viewportSize.y.mul(0.5).mul(cameraProjectionMatrix[1].y)
  return pixels.mul(width.add(span)).div(depth)
}

// Resolve a round cross-section along a velocity streak. Keep the apparent
// radius independent of the streak length, including a stationary bubble.
export function spraySection(streak) {
  const corner = particleUV().mul(2).sub(1)
  const extent = length(streak)
  const along = clamp(dot(corner, streak).div(max(0.00001, dot(streak, streak))), -1, 1)
  const p = corner.sub(streak.mul(along)).div(max(0.01, float(1).sub(extent)))
  return { p, r2: dot(p, p), extent }
}

// The drop inverts the horizon. A warm pin reflection on the upper face
// is paired with a longer, softer focus of transmitted light underneath.
// Unresolved beads keep enough sky colour to survive the downsample.
export function waterBead({ p, r2 }, { pool, mist, rim, glint }, resolved) {
  const edge = smoothstep(0.24, 0.77, r2)
  const body = mix(float(0.34), float(1), resolved).mul(edge.oneMinus())
  const spark = p.add(vec2(0.34, 0.41))
  const pin = smoothstep(0.01, 0.125, dot(spark, spark)).oneMinus()
  const focus = p.sub(vec2(0.18, 0.51)).mul(vec2(0.88, 2))
  const light = pin.add(smoothstep(0, 0.21, dot(focus, focus)).oneMinus().mul(resolved).mul(0.54))
  const refracted = mix(pool, mist, smoothstep(-0.3, 0.34, p.y))
  const rgb = mix(rim, refracted, body).add(glint.mul(light))
  return vec4(rgb, body.mul(float(0.52).sub(light.mul(0.44))).oneMinus())
}

// Blend submerged air into the reflected water before laying down the bright
// surface raft. Use the existing wake density and filtered noise so the
// edge fades out with the disturbance, with no scrolling on still water.
export function aeratedWater(water, density, bubbles, foamColor) {
  const fringe = density.mul(density.oneMinus()).mul(1.35)
  const veil = foamColor.mul(vec3(0.19, 0.51, 0.56))
  const flecks = bubbles.sub(0.5)
  const opacity = density.add(fringe.mul(flecks).mul(0.64))
  return mix(mix(water, veil, fringe), foamColor.mul(flecks.mul(0.34).add(1)), opacity)
}
