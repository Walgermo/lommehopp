import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec2,
  vec3,
  uniform,
  varying,
  positionLocal,
  positionGeometry,
  referenceAttribute,
  texture,
  uv,
  instanceColor,
  materialColor,
  materialRoughness,
  materialMetalness,
  materialEmissive,
  vertexColor,
  mix,
  min,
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
import { calderaMap } from '../gpu/caldera.js'

// The winding and the end discs share a batch. Identify the shallow,
// wide yarn rings in the vertex pass, before Three multiplies in the dye.
export function latheFinish(mat) {
  const yarn = varying(float(), 'reelYarn')
  const wood = varying(float(), 'reelWood')
  mat.positionNode = Fn(() => {
    const matrix = referenceAttribute('instanceMatrix', 'mat4')
    const radius = length(matrix.element(0).xyz)
    const height = length(matrix.element(1).xyz)
    yarn.assign(step(1.1, radius).mul(step(0.14, height)).mul(step(height, 0.22)))
    // Exclude the painted red, gold and white sleeves from the grain.
    wood.assign(step(0.13, instanceColor.g).mul(step(instanceColor.g, 0.65)).mul(step(0.09, instanceColor.b)))
    return positionLocal
  })()
  const weave = texture(calderaMap('linen'), uv().mul(vec2(6, 0.17)))
  const grain = texture(calderaMap('walnut'), uv().yx)
  mat.colorNode = Fn(() => {
    // UVs travel with the moving reels. One full turn closes the helix.
    const thread = uv().y.mul(3).add(uv().x)
    const resolve = float(1).sub(smoothstep(0.17, 0.78, fwidth(thread)))
    const fibre = weave.a.sub(0.5).add(cos(thread.mul(2 * Math.PI)).mul(resolve).mul(0.14))
    return materialColor.rgb.mul(float(1).add(fibre.mul(yarn)).add(grain.a.sub(0.5).mul(wood)))
  })()
  mat.roughnessNode = mix(mix(materialRoughness, grain.b, wood), weave.b, yarn)
}

// The rider already captures the sky. Reuse it on fixed scenery, with the
// world's snow normal rather than the one following each player's skis.
export function metalFinish(mat, sky, grade) {
  const slope = grade == null ? null : new T.Vector3(0, 1, grade).normalize()
  // Private snow normal for the slicer — never mutate the shared world toy-sky.
  applyToyReflection(mat, sky, null, slope ? { snowNormal: uniform(slope) } : undefined)

  const brushing = varying(vec2(), 'brushUV')
  const bare = varying(float(), 'bareMetal')
  mat.positionNode = Fn(() => {
    if (slope) {
      // Blender slicer has vertex paint and no UVs. Keep the long grain
      // parallel to its cutting direction and off the wooden handle.
      bare.assign(step(vertexColor().r, vertexColor().b))
      brushing.assign(positionGeometry.xz.mul(vec2(0.44, 0.25)))
    } else {
      bare.assign(step(0.22, instanceColor.b).mul(step(instanceColor.r, instanceColor.b)))
      brushing.assign(uv())
    }
    return positionLocal
  })()

  const steel = texture(calderaMap('steel'), brushing)
  const grip = slope ? texture(calderaMap('walnut'), brushing.yx).a.sub(0.5) : float(0)
  mat.colorNode = materialColor.rgb.mul(mix(grip, steel.a.sub(0.5).mul(0.7), bare).add(1))
  mat.roughnessNode = mix(materialRoughness, steel.b.mul(0.7).add(0.055), bare)
  mat.metalnessNode = mix(materialMetalness, float(0.77), bare)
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
