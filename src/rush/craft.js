import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  uniform,
  varying,
  positionLocal,
  uv,
  instanceColor,
  materialColor,
  materialRoughness,
  materialMetalness,
  materialEmissive,
  vertexColor,
  mix,
  max,
  min,
  abs,
  sin,
  cos,
  length,
  smoothstep,
  fwidth,
  step,
  exp,
  modelViewMatrix,
  cameraProjectionMatrix,
  vec4,
} from 'three/tsl'
import { applyToyReflection } from '../toy-reflection.js'
import { valueNoise } from '../gpu/noise.js'

// Local coordinates travel with the rollers and reels. Filter fine fibres
// before they shrink to less than a pixel in either viewport.
export function latheFinish(mat) {
  const lathe = varying(vec3(), 'lathePos')
  const scaleXY = varying(vec2(), 'latheScale')
  const prevPos = mat.positionNode
  mat.positionNode = Fn(() => {
    const p = prevPos ?? positionLocal
    lathe.assign(positionLocal)
    // gap: instanceMatrix column lengths — approximate unit scale for non-instanced
    scaleXY.assign(vec2(1, 1))
    return p
  })()
  const prevColor = mat.colorNode
  mat.colorNode = Fn(() => {
    const base = prevColor ? vec3(prevColor) : materialColor
    const thread = lathe.y.mul(6).add(lathe.x.mul(0.57))
    const resolve = float(1).sub(smoothstep(0.17, 0.78, fwidth(thread)))
    const col = base.toVar()
    If(scaleXY.x.greaterThan(1.1).and(scaleXY.y.lessThan(0.22)).and(scaleXY.y.greaterThan(0.14)), () => {
      const fibre = sin(float(6.283).mul(thread).add(sin(float(7).mul(lathe.z)).mul(0.57)))
      col.mulAssign(float(1).sub(float(0.26).mul(resolve).mul(fibre).mul(fibre)))
    }).ElseIf(col.r.greaterThan(0.52).and(col.g.greaterThan(0.21)).and(col.b.greaterThan(0.045)), () => {
      const p = vec2(length(lathe.xz.sub(vec2(0.14, 0.05))), lathe.y).mul(scaleXY).toVar()
      p.x.addAssign(float(0.045).mul(valueNoise(lathe.xz.mul(4))))
      const grain = valueNoise(p.mul(vec2(47, 2.4)))
      col.mulAssign(float(0.8).add(float(0.26).mul(grain)).add(float(0.087).mul(sin(p.x.mul(123))).mul(resolve)))
    })
    return col
  })()
}

// The rider already captures the sky. Reuse it on fixed scenery, with the
// world's snow normal rather than the one following each player's skis.
export function metalFinish(mat, sky, grade) {
  const slope = grade == null ? null : new T.Vector3(0, 1, grade).normalize()
  // Private snow normal for the slicer — never mutate the shared world toy-sky.
  applyToyReflection(mat, sky, null, slope ? { snowNormal: uniform(slope) } : undefined)

  const brushing = varying(vec2(), 'brushUV')
  const bare = varying(float(), 'bareMetal')
  const vColor = vertexColor()
  const prevPos = mat.positionNode
  mat.positionNode = Fn(() => {
    const p = prevPos ?? positionLocal
    If(float(slope ? 1 : 0).greaterThan(0.5), () => {
      // Slicer: steel vs wood by vertex colour (not materialColor).
      bare.assign(step(vColor.r, vColor.b))
      brushing.assign(positionLocal.xz)
    }).Else(() => {
      bare.assign(step(0.22, instanceColor.b).mul(step(instanceColor.r, instanceColor.b)))
      brushing.assign(vec2(positionLocal.x.add(positionLocal.y.mul(0.26)), positionLocal.z))
    })
    return p
  })()

  const baseRough = mat.roughnessNode ?? materialRoughness
  const baseMetal = mat.metalnessNode ?? materialMetalness
  mat.roughnessNode = Fn(() => {
    const grain = brushing.mul(vec2(96, 2))
    const visibleGrain = float(1).sub(smoothstep(0.22, 0.95, fwidth(grain.x)))
    const streak = valueNoise(grain).sub(0.5).mul(visibleGrain)
    return mix(baseRough, float(0.32).add(float(0.19).mul(streak)), bare)
  })()
  mat.metalnessNode = Fn(() => mix(baseMetal, float(0.77), bare))()
}

export function cabinGlass(sky) {
  const mat = new T.MeshStandardNodeMaterial({
    color: 0x51617a,
    emissive: 0xff923e,
    emissiveIntensity: 0.47,
    roughness: 0.14,
  })
  applyToyReflection(mat, sky)
  const pane = varying(vec2(), 'glassPane')
  mat.positionNode = Fn(() => {
    pane.assign(uv())
    return positionLocal
  })()
  mat.colorNode = Fn(() => {
    const edge = min(pane, float(1).sub(pane))
    const frost = float(1)
      .sub(smoothstep(0.01, 0.16, min(edge.x, edge.y).add(float(0.075).mul(valueNoise(pane.mul(15)).sub(0.5)))))
      .mul(float(1).sub(smoothstep(0.07, 0.25, fwidth(pane.y))))
    return mix(materialColor, vec3(0.62, 0.75, 0.87), float(0.71).mul(frost))
  })()
  mat.roughnessNode = Fn(() => {
    const edge = min(pane, float(1).sub(pane))
    const frost = float(1).sub(
      smoothstep(0.01, 0.16, min(edge.x, edge.y).add(float(0.075).mul(valueNoise(pane.mul(15)).sub(0.5)))),
    )
    return materialRoughness.add(float(0.58).mul(frost))
  })()
  mat.emissiveNode = Fn(() => {
    const edge = min(pane, float(1).sub(pane))
    const frost = float(1).sub(
      smoothstep(0.01, 0.16, min(edge.x, edge.y).add(float(0.075).mul(valueNoise(pane.mul(15)).sub(0.5)))),
    )
    return materialEmissive.mul(float(1).sub(float(0.72).mul(frost)))
  })()
  return mat
}

// Two translucent wisps share a billboard and a single simulation clock.
export function steam(root, course) {
  const mug = course.obstacles.find((o) => o.type === 'mug')
  if (!mug || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { x, s, h } = mug
  const time = uniform(0)
  const coord = varying(vec2(), 'steamUV')
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  // Billboard in view space around mesh origin.
  mat.vertexNode = Fn(() => {
    coord.assign(uv())
    const centre = modelViewMatrix.mul(vec4(0, 0, 0, 1))
    return cameraProjectionMatrix.mul(centre.add(vec4(positionLocal.xy, 0, 0)))
  })()
  mat.fragmentNode = Fn(() => {
    const y = coord.y
    const phase = float(9).mul(y).sub(time.mul(3))
    const x = coord.x.sub(0.42).sub(float(0.17).mul(y).mul(y))
    const ribbon = x.sub(float(0.067).mul(sin(phase)))
    const veil = x.add(float(0.14).mul(cos(phase.mul(0.7))))
    const mask = exp(float(-48).mul(veil).mul(veil)).add(exp(float(-120).mul(ribbon).mul(ribbon)))
    const fade = smoothstep(0, 0.11, y).mul(float(1).sub(smoothstep(0.16, 1, y)))
    return vec4(1, 0.95, 0.89, float(0.32).mul(fade).mul(mask))
  })()
  const plume = new T.Mesh(new T.PlaneGeometry(2.15, 2.56), mat)
  plume.position.set(x, course.height(x, s) + h + 1.26, -s)
  root.add(plume)
  return (focus, seconds) => {
    plume.visible = Math.abs(focus - s) < 47
    time.value = seconds
  }
}
