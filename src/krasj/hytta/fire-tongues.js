import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  exp,
  float,
  floor,
  mix,
  mod,
  normalize,
  positionGeometry,
  pow,
  smoothstep,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { rng } from '../../alpine.js'
import { assets } from '../../core/assets.js'
import { FIRE_ATLAS, fireTongues, tongueCount } from './fire-atlas.js'
import { transparentFocus } from '../../gpu/transparent-focus.js'

const { width: W, height: H, columns: C, frames: F, substeps: S, fps } = FIRE_ATLAS
const ROWS = F / C

function atlasMap() {
  const map = new T.Texture()
  assets.texture('/hytta/fire.png').then(
    (loaded) => {
      map.image = loaded.image
      map.needsUpdate = true
    },
    () => {},
  )
  // Velocities live in G and B. Keep the bytes linear and stop mipmaps
  // from blending neighbouring frames across the cell borders.
  map.colorSpace = T.NoColorSpace
  map.generateMipmaps = false
  map.minFilter = map.magFilter = T.LinearFilter
  map.wrapS = map.wrapT = T.ClampToEdgeWrapping
  return map
}

// Planck radiance at three visible wavelengths (µm), normalised to the red
// channel at 1600 K. After glsl-studies thermal/06 by Gökay Aydoğan
// (MIT, https://github.com/gokayfem/glsl-studies).
const lambda = vec3(0.645, 0.538, 0.46)
const planck = (kelvin) =>
  pow(float(0.645).div(lambda), vec3(5))
    .mul(Math.exp(14387.77 / (0.645 * 1600)) - 1)
    .div(exp(float(14387.77).div(lambda.mul(kelvin))).sub(1))

// Tongues of flame drawn from a baked heat and velocity atlas. The method
// follows the description in LazyLuigi/campfire docs/effects.md; no code or
// data is taken from that repository, which has no licence. Between two
// stored frames each sample is traced backwards through the earlier frame
// and forwards through the later one, so filaments slide instead of
// cross-fading. Each tongue is a plane that turns about its base to face
// the camera. The bases sit at different depths among the logs.
export function fireTongues3D({ scene, mobile, tier, firelight }, seconds, gust, origin, noise) {
  const list = fireTongues(tongueCount(tier, mobile))
  const random = rng(611)
  const base = [],
    shape = []
  for (const [x, y, z, w, h] of list) {
    base.push(x, y, z, random())
    shape.push(w * 1.25, h * 1.12, 0.82 + random() * 0.36, random() < 0.5 ? 1 : 0)
  }
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1).translate(0, 0.5, 0))
  geometry.setAttribute('tongueBase', new T.InstancedBufferAttribute(new Float32Array(base), 4))
  geometry.setAttribute('tongueShape', new T.InstancedBufferAttribute(new Float32Array(shape), 4))
  geometry.instanceCount = list.length

  const map = atlasMap()
  const tongueBase = attribute('tongueBase', 'vec4')
  const tongueShape = attribute('tongueShape', 'vec4')
  const local = varying(vec2(), 'tongueUV')
  const clock = varying(float(), 'tongueClock')
  const mirror = varying(float(), 'tongueMirror')
  const strength = varying(float(), 'tongueStrength')
  const seed = varying(float(), 'tongueSeed')
  const pace = varying(float(), 'tonguePace')

  const material = new T.NodeMaterial()
  material.transparent = true
  material.blending = T.AdditiveBlending
  material.depthWrite = false
  material.fog = false
  // Stay crisp over the defocused hearth (composited after depth of field).
  transparentFocus(material)
  material.vertexNode = Fn(() => {
    const anchor = tongueBase.xyz.add(vec3(origin.x, origin.y, origin.z))
    // The draft lobes of the point light also stretch the matching side.
    const draft = mix(firelight.x, firelight.y, smoothstep(-0.55, 0.55, tongueBase.x))
    const lift = draft.sub(1).mul(0.35).add(1).add(gust.mul(0.45))
    const toCamera = cameraPosition.sub(anchor)
    const right = normalize(vec3(toCamera.z, 0, toCamera.x.negate()))
    const q = positionGeometry
    const world = anchor
      .add(right.mul(q.x.mul(tongueShape.x)))
      .add(vec3(0, q.y.mul(tongueShape.y).mul(lift), 0))
    const view = cameraViewMatrix.mul(vec4(world, 1))
    local.assign(vec2(q.x.add(0.5), q.y))
    clock.assign(seconds.mul(fps).mul(tongueShape.z).add(tongueBase.w.mul(F)))
    mirror.assign(tongueShape.w)
    seed.assign(tongueBase.w.mul(23))
    pace.assign(tongueShape.z)
    // Fade tongues that brush the lens when the skier dives into the grate.
    const near = smoothstep(0.25, 1.1, view.z.negate())
    strength.assign(near.mul(draft.sub(1).mul(0.6).add(1)).mul(gust.mul(0.8).add(1)))
    return cameraProjectionMatrix.mul(view)
  })()

  const half = vec2(0.5 / W, 0.5 / H)
  const cellSize = vec2(1 / C, 1 / ROWS)
  const field = (frame, p) => {
    const index = mod(frame, F)
    const cell = vec2(mod(index, C), floor(index.div(C)))
    return texture(map, cell.add(clamp(p, half, half.oneMinus())).mul(cellSize))
  }
  // Texels per substep to UV per stored frame. The trace runs in atlas
  // space, so a mirrored tongue needs no change of sign here.
  const motion = (sample) =>
    sample.gb
      .mul(255)
      .sub(128)
      .div(16)
      .mul(vec2(S / W, S / H))

  material.fragmentNode = Fn(() => {
    const p = vec2(mix(local.x, local.x.oneMinus(), mirror), local.y)
    const frame = floor(clock)
    const f = clock.sub(frame)
    const a = motion(field(frame, p))
    const b = motion(field(frame.add(1), p))
    const h0 = field(frame, p.sub(a.mul(f))).r
    const h1 = field(frame.add(1), p.add(b.mul(f.oneMinus()))).r
    const smooth = mix(h0.mul(h0), h1.mul(h1), f)
    // The atlas is only 64 texels wide, so close to the grate it reads as a
    // soft haze. Rising value noise erodes the upper body into sharp licks
    // while the base stays solid on the logs.
    const rise = seconds.mul(pace)
    const erosion = noise(vec3(p.x.mul(5), p.y.mul(3.5).sub(rise.mul(2.4)), seed)).add(
      noise(vec3(p.x.mul(12), p.y.mul(8).sub(rise.mul(4.6)), seed.add(11))).mul(0.5),
    )
    const heat = smooth.sub(erosion.mul(local.y.mul(0.9).add(0.1)))
    const border = smoothstep(0, 0.12, local.x)
      .mul(smoothstep(1, 0.88, local.x))
      .mul(smoothstep(1, 0.82, local.y))
    // Map heat to a gas temperature and let Planck's law pick the colour,
    // from a dim red fringe through orange to a yellow core.
    const color = planck(mix(1450, 2050, heat.max(0).sqrt())).mul(0.32)
    const glow = smoothstep(0.05, 0.24, heat).mul(border).mul(strength)
    return vec4(color.mul(glow).mul(0.95), 1)
  })()

  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Hytta · flammetunger'
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  scene.add(mesh)
  return mesh
}
