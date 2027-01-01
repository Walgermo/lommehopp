import { uploadPrefix } from '../../gpu/particle-batch.js'
import { fitContact } from '../../gpu/contact-patch.js'
import { detailEnabled } from '../../gpu/detail-policy.js'
import { partWear, ageFinish } from '../../gpu/part-wear.js'
import { expanded, metal, portable } from './profile.js'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  ivec2,
  length,
  mat3,
  mat4,
  normalLocal,
  normalView,
  positionViewDirection,
  positionLocal,
  normalMap,
  smoothstep,
  storage,
  texture,
  textureLoad,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import { assets } from '../../core/assets.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { calderaMap } from '../../gpu/caldera.js'
import { tableFinish } from './prop-surface.js'
import { OBJECTS } from './layout.js'
import { HZ } from './physics.js'
import { OWN_FOCUS, transparentFocus } from '../../gpu/transparent-focus.js'

const kits = [
  ...(expanded ? ['julestue'] : []),
  'feast',
  'presents',
  'jul',
  'setting',
  'food',
  'coffee',
  'pottery',
  'music',
  'games',
  'kitchen',
  'winter',
  'hearth',
  'finale',
  'lounge',
  'pantry',
  'decor',
]
const { abs, min, max, sin, cos, sqrt, exp, PI } = Math
const ease = (t) => (t >= 1 ? 1 : t * t * (3 - 2 * t))

// Roughness, metallic fraction and grain strength (+ timber, - textile).
// Keep the artist's PBR values on named glTF materials unless a kit shares
// a single vertex-paint material across physically different components.
function finish(kind, part, mat) {
  if (/runner|cushion|pillow|throw|scarf|mitten|blanket|linen/.test(part)) return [0.91, 0, -1]
  if (/chain|clapper|filigree|pendulum|hoop|rod|gooseneck|valve|utensil|^pan\d/.test(part))
    return [0.33, 0.83, 0]
  if (kind === 'television') {
    if (/shelf|door/.test(part)) return [0.42, 0, 0.9]
    return [0.22, 0.58, 0]
  }
  if (kind === 'floorlamp') return part === 'glow' ? [0.8, 0, -1] : [0.31, 0.73, 0]
  if (kind === 'sofa' || kind === 'ottoman')
    return /frame|foot|leg|base/.test(part) ? [0.51, 0, 0.86] : [0.89, 0, -1]
  if (kind === 'plant') return /pot|saucer/.test(part) ? [0.24, 0, 0] : [0.57, 0, 0]
  if (part.startsWith('slab')) return [0.32, 0, 0]
  if (kind === 'cookstove') return [0.43, 0.56, 0]
  if (kind === 'chandelier' || kind === 'bell') return [0.28, 0.79, 0]
  if (kind === 'juletre') return part.startsWith('bauble') || part === 'star' ? [0.21, 0.67, 0] : [0.68, 0, 0]
  if (kind === 'snowman') return [0.88, 0, 0]
  if (kind === 'basket') return [0.77, 0, 0.42]
  if (kind === 'fiddle') return [0.27, 0, 0.47]
  if (kind === 'accordion') return [part.startsWith('folds') ? 0.79 : 0.28, 0.08, 0]
  if (kind === 'clock' && part === 'dial') return [0.17, 0.03, 0]
  if (kind === 'trophy') return part === 'plinth' ? [0.46, 0, 0.45] : [0.22, 0.89, 0]
  if (/^apple|^bowl|^jar/.test(part)) return [0.3, 0, 0]
  if (kind === 'sink' && part === 'basin') return [0.31, 0.82, 0]
  if (kind === 'bookcase' && /book|stack|candle|fjord/.test(part)) return [0.7, 0, 0]
  if (
    /banquet|bench|chair|barrel|rocker|cabinet|logpile|coffeetable|sideboard|island|sink|bookcase|clock/.test(
      kind,
    ) ||
    mat.name === 'Bjoerk'
  )
    return [0.54, 0, 0.95]
  if (kind === 'sled' || kind === 'skis') return [0.37, 0.06, 0.34]
  return mat.name ? [mat.roughness, mat.metalness, 0] : [0.59, 0, 0]
}

// A Blender object can have several primitives with different materials.
// Bake their node transforms and linear base colours but retain one pivot.
function readKit(scene, models) {
  scene.updateMatrixWorld(true)
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    let node = mesh
    while (node && !node.name.includes('__')) node = node.parent
    if (!node) return
    const [kind, part] = node.name.split('__')
    if (!models.has(kind)) models.set(kind, new Map())
    const parts = models.get(kind)
    if (!parts.has(part)) parts.set(part, [])
    const raw = mesh.geometry
    const g = new T.BufferGeometry()
    const { position, normal, color } = raw.attributes
    g.setAttribute('position', position.clone())
    if (normal) g.setAttribute('normal', normal.clone())
    g.setIndex(raw.index ?? Array.from({ length: position.count }, (_, i) => i))
    if (!normal) g.computeVertexNormals()
    g.applyMatrix4(mesh.matrixWorld)
    const paint = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
    const surface = new T.BufferAttribute(new Float32Array(position.count * 4), 4)
    const [roughness, metalness, grain, crust = 0] =
      tableFinish(kind, part, mesh.material.name) ?? finish(kind, part, mesh.material)
    const gNormal = g.attributes.normal
    const base = mesh.material.color
    const pastry = mesh.material.name === 'baked' && crust > 0
    const roast = kind === 'ribbe' && part.startsWith('cut')
    const gilded = part.startsWith('rim') || mesh.material.name === 'glaze' || kind === 'kule'
    const lamp = part.startsWith('glow')
    const flame = part.startsWith('flame') || part.startsWith('bough')
    for (let i = 0; i < position.count; i++) {
      const r = base.r * (color?.getX(i) ?? 1)
      const g = base.g * (color?.getY(i) ?? 1)
      const b = base.b * (color?.getZ(i) ?? 1)
      paint.setXYZ(i, r, g, b)
      const lit = lamp || (flame && r >= 0.99 && g >= 0.7 && b >= 0.06)
      // The upholstered seat and its pine frame share one detachable mesh.
      if (kind === 'chair' && g < b && r > 4 * g) surface.setXYZW(i, 0.89, 0, -1, 0)
      // The gilt borders and scallops are painted into the ceramic mesh.
      else if (gilded && g > 0.17 && g < r * 0.86 && b < g * 0.57) surface.setXYZW(i, 0.21, 0.83, 0, 0)
      // Icing has less relief than the porous dough. On roast, keep the
      // blistering on top, leaving the cut faces and fat smoother.
      else if (pastry && b > 0.55 * r && g > 0.17) surface.setXYZW(i, 0.34, 0, 0, -0.18)
      else {
        const browning = roast ? 0.31 + 0.69 * max(0, gNormal.getY(i)) : crust
        // Negative emission holds the edible surface's pore strength.
        surface.setXYZW(i, roughness, lit ? 0 : metalness, grain, lit ? 1 : -browning)
      }
    }
    if (detailEnabled('wear') && (grain > 0 || kind === 'knife' || kind === 'fork')) {
      const wear = partWear(g)
      for (let i = 0; i < wear.length; i++) {
        if (surface.getW(i) !== 0 || surface.getZ(i) < 0 || (surface.getY(i) !== Math.fround(metalness) && grain > 0))
          continue
        ageFinish(paint, i, wear[i], grain > 0 ? 'wood' : 'steel', 0)
        surface.setX(i, Math.max(0.12, surface.getX(i) - 0.12 * wear[i]))
      }
    }
    g.setAttribute('color', paint)
    g.setAttribute('surface', surface)
    parts.get(part).push(g)
  })
}

// Project in metres along each piece's long axis before it moves. Wrapping
// around the sides keeps the grain continuous over a board's bevels.
function grainUV(g, half, index, kind) {
  const { position, surface, color, normal } = g.attributes
  const coords = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  const axis = half.x > max(half.y, half.z) ? 0 : half.y > half.z ? 1 : 2
  const fine = /^(kransekake|pepperkakehus|satsuma)$/.test(kind)
  const brushed = kind === 'knife' || kind === 'fork'
  for (let i = 0; i < position.count; i++) {
    const scale =
      surface.getW(i) < 0
        ? 1 / (fine ? 0.058 : 0.12)
        : surface.getZ(i) < 0
          ? 1 / 0.256
          : surface.getZ(i) > 0
            ? 1 / 1.89
            : 1 / 0.18
    const a = position.getComponent(i, axis)
    const b = position.getComponent(i, (axis + 1) % 3)
    const c = position.getComponent(i, (axis + 2) % 3)
    // Keep the brushing parallel to the forging. The metal scratch
    // map is stretched lengthwise on each handle and blade.
    // On a sawn end, project across both short axes. The longitudinal
    // projection would collapse into a diagonal stripe across the cut.
    const end = surface.getZ(i) > 0 && abs(normal.getComponent(i, axis)) > 0.98
    const along = end ? b : brushed ? a / 7 : a + (b - c) * 0.045
    const across = end ? c : b + c
    coords.setXY(i, along * scale + index * 0.131, across * scale + index * 0.293)
    // Slightly burnished edges expose the lighter grain under the stain.
    if (surface.getZ(i) > 0) {
      const face = max(abs(normal.getX(i)), abs(normal.getY(i)), abs(normal.getZ(i)))
      const wear = min(1, (1 - face) * 3) * surface.getZ(i)
      surface.setX(i, surface.getX(i) - wear * 0.13)
      color.setXYZ(
        i,
        color.getX(i) + wear * 0.051,
        color.getY(i) + wear * 0.031,
        color.getZ(i) + wear * 0.015,
      )
    }
  }
  g.setAttribute('uv', coords)
}

// Distant silhouettes share one vertex per small spatial cell. Keep one
// original point with its authored paint and normal, and discard collapsed
// faces. Never share a vertex across detachable parts.
function simplifyPart(g, half) {
  const full = g.index.array
  if (full.length < (portable ? 72 : 240)) return full
  const positions = g.attributes.position.array
  const vertices = new Map()
  const ids = new Uint32Array(positions.length / 3)
  // Distant, densely tessellated pieces are below a few pixels per
  // cell. Keep slender handles and stems on the finer grid.
  // A fixed five-centimetre cell collapses an entire cookie into one
  // point, forcing the full-resolution mesh back into every far batch.
  const cell = full.length > 2000 ? 0.052 : full.length > 600 ? 0.04 : 0.028
  const edge = 1 / (portable ? min(cell, max(0.001, half.length() * 0.45)) : cell)
  for (let i = 0, j = 0; i < positions.length; i += 3, j++) {
    const x = Math.round(positions[i] * edge)
    const y = Math.round(positions[i + 1] * edge)
    const z = Math.round(positions[i + 2] * edge)
    const key = x + 1024 * y + 1048576 * z
    if (!vertices.has(key)) vertices.set(key, j)
    ids[j] = vertices.get(key)
  }
  // Coincident seam vertices can retain different colours and normals.
  function corner(i) {
    const p = i * 3
    const q = ids[i] * 3
    return positions[p] === positions[q] &&
      positions[p + 1] === positions[q + 1] &&
      positions[p + 2] === positions[q + 2]
      ? i
      : ids[i]
  }
  const far = []
  for (let i = 0; i < full.length; i += 3) {
    const a = ids[full[i]],
      b = ids[full[i + 1]],
      c = ids[full[i + 2]]
    if (a !== b && b !== c && a !== c) far.push(corner(full[i]), corner(full[i + 1]), corner(full[i + 2]))
  }
  return far.length > 9 ? far : full
}

// Share the full vertex buffer between both detail levels.
function distantIndices(geometries, merged) {
  const near = merged.index.array
  const indices = new near.constructor(near.length * 2)
  indices.set(near)
  let count = near.length
  let offset = 0
  for (const { g, half } of geometries) {
    for (const index of simplifyPart(g, half)) indices[count++] = offset + index
    offset += g.attributes.position.count
  }
  return new T.BufferAttribute(indices.slice(0, count), 1)
}

function fit(parts, object) {
  const bounds = new T.Box3()
  const geometries = []
  for (const [name, primitives] of parts) {
    const g = primitives.length === 1 ? primitives[0] : mergeGeometries(primitives)
    g.computeBoundingBox()
    bounds.union(g.boundingBox)
    geometries.push({ name, g })
  }
  const center = bounds.getCenter(new T.Vector3())
  const size = bounds.getSize(new T.Vector3())
  for (const p of geometries) {
    const g = p.g
    g.translate(-center.x, -bounds.min.y, -center.z)
    g.scale(object.w / size.x, object.h / size.y, object.d / size.z)
    p.origin = g.boundingBox.getCenter(new T.Vector3())
    p.half = g.boundingBox.getSize(new T.Vector3()).multiplyScalar(0.5)
    p.liquid = p.name === 'saft' || p.name === 'sjy'
    p.chain = p.name.startsWith('chain')
    g.translate(-p.origin.x, -p.origin.y, -p.origin.z)
  }
  // Launch the most substantial piece along the scoring projectile's path.
  geometries.sort(
    (a, b) =>
      Number(a.liquid) - Number(b.liquid) ||
      Number(a.chain || a.name.startsWith('runner')) - Number(b.chain || b.name.startsWith('runner')) ||
      b.half.x * b.half.y * b.half.z - a.half.x * a.half.y * a.half.z,
  )
  const merged = mergeGeometries(
    geometries.map(({ g }, i) => {
      grainUV(g, geometries[i].half, i, object.kind)
      g.setAttribute(
        'partIndex',
        new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(i), 1),
      )
      return g
    }),
  )
  const geometry = new T.InstancedBufferGeometry()
  // The drink and the bowl share a transform palette, but only the bowl
  // transmits light. The distant grid would weld its thin walls.
  let crystal
  if (object.kind === 'julglass') {
    const liquid = [],
      shell = []
    for (const i of merged.index.array) {
      const part = geometries[merged.attributes.partIndex.getX(i)]
      const indices = part.name === 'saft' ? liquid : shell
      indices.push(i)
    }
    geometry.setIndex(liquid)
    crystal = new T.InstancedBufferGeometry().setIndex(shell)
    crystal.attributes = merged.attributes
  } else geometry.index = metal ? merged.index : distantIndices(geometries, merged)
  geometry.attributes = merged.attributes
  return {
    geometry,
    crystal,
    near: crystal ? geometry.index.count : merged.index.count,
    parts: geometries.map(({ origin, half, chain, liquid, name }) => ({
      plank: name.startsWith('board'),
      frame: /^(trestle|baluster|stretcher)/.test(name),
      runner: name.startsWith('runner'),
      liquid,
      origin,
      half,
      chain,
    })),
  }
}

async function surfaceMaps(low) {
  const wood = calderaMap('walnut')
  const linen = calderaMap('linen')
  if (low) return { wood, linen }
  const brass = calderaMap('brass')
  const glaze = calderaMap('celadon')
  const rind = await assets.texture('/hytta/textures/svor.png')
  rind.wrapS = rind.wrapT = T.RepeatWrapping
  rind.anisotropy = 4
  return { wood, linen, brass, glaze, rind }
}

// Each instance selects its first matrix. The vertex selects a part within it.
function paint(matrices, silhouette, { wood, linen, brass, glaze, rind }) {
  const material = new T.MeshStandardNodeMaterial()
  material.positionNode = Fn(() => {
    const row = attribute('firstPart', 'float').add(attribute('partIndex', 'float')).toInt()
    let transform
    if (matrices.isStorageBufferAttribute) {
      transform = storage(matrices, 'mat4', matrices.count).toReadOnly().element(row).toVar()
    } else {
      // WebGL uses a tiled palette to stay below mobile texture height limits.
      const base = ivec2(row.mod(32).mul(4), row.div(32))
      transform = mat4(
        textureLoad(matrices, base),
        textureLoad(matrices, base.add(ivec2(1, 0))),
        textureLoad(matrices, base.add(ivec2(2, 0))),
        textureLoad(matrices, base.add(ivec2(3, 0))),
      ).toVar()
    }
    const right = transform.element(0)
    const up = transform.element(1)
    // Reuse the spare affine row to bend a loose panel and all its
    // stitched overlays together. Keep the normal tangent to the fold.
    const point = positionLocal.toVar()
    If(right.w.greaterThan(0), () => {
      const wave = point.z.mul(10).add(point.x.mul(4)).sub(up.w)
      const slope = wave.cos().mul(right.w).mul(normalLocal.y)
      point.y.addAssign(wave.sin().mul(right.w))
      normalLocal.subAssign(vec3(4, 0, 10).mul(slope))
    })
    normalLocal.assign(mat3(transform).mul(normalLocal))
    return transform.mul(point).xyz
  })()
  const surface = attribute('surface', 'vec4')
  const pigment = attribute('color', 'vec3')
  const timber = surface.z.max(0)
  const cloth = surface.z.negate().max(0)
  // Keep the painted rosemaling and gilt edges. The packed maps only
  // modulate the pigment and turn highlights as the pieces tumble.
  const metalness = surface.y.max(0)
  material.metalnessNode = metalness
  const walnut = texture(wood, uv().mul(3))
  // 74 yarns across 128 mm, in the same coordinates as the loose folds.
  const thread = texture(linen, uv().mul(2))
  const grain = walnut.a.sub(0.5).mul(timber)
  const nap = thread.a.sub(0.5).mul(cloth)
  material.colorNode = pigment.mul(grain.mul(1.3).add(nap.mul(1.35)).add(1))
  let roughness = surface.x
    .add(walnut.b.sub(0.355).mul(timber).mul(0.78))
    .add(thread.b.sub(0.78).mul(cloth).mul(0.64))
  if (rind) {
    // Negative metallic values select the fine crazing on the china,
    // leaving glass, fruit and painted wood free of hairline cracks.
    const china = surface.y.negate().max(0)
    const scratch = texture(brass)
    const crackle = texture(glaze)
    const food = surface.w.negate().max(0)
    const crust = texture(rind)
    const toast = crust.b.sub(0.5).mul(food)
    material.colorNode = material.colorNode
      .mul(crackle.a.sub(0.5).mul(china).mul(0.61).add(1))
      .mul(scratch.a.sub(0.5).mul(metalness).add(1))
      .mul(toast.mul(vec3(1.17, 1.5, 1.7)).add(1))
    roughness = roughness
      .sub(toast.mul(0.4))
      .sub(food.mul(0.07))
      .add(scratch.b.sub(0.31).mul(metalness))
      .add(crackle.b.sub(0.14).mul(china))
    const relief = walnut.rg
      .sub(0.5)
      .mul(timber.mul(1.28))
      .add(thread.rg.sub(0.5).mul(cloth.mul(0.86)))
      .add(scratch.rg.sub(0.5).mul(metalness))
      .add(crackle.rg.sub(0.5).mul(china.mul(1.68)))
      .add(crust.rg.sub(0.5).mul(food))
    material.normalNode = normalMap(vec3(relief.add(0.5), 1), vec2(1))
  }
  material.roughnessNode = roughness.clamp(0.1, 0.97)
  material.emissiveNode = pigment.mul(surface.w.max(0)).mul(vec3(2.9, 2.2, 1.3))
  if (silhouette) material.depthNode = silhouette.depthNode
  return material
}

function glassware(opaque, low) {
  const glass = new T.MeshPhysicalNodeMaterial({
    color: 0xf3fbff,
    roughness: 0.065,
    ior: 1.51,
    transparent: true,
    depthWrite: false,
    envMapIntensity: 1.6,
  })
  transparentFocus(glass, OWN_FOCUS)
  glass.positionNode = opaque.positionNode
  glass.depthNode = opaque.depthNode
  if (metal) {
    // A clear dielectric has virtually no diffuse return. Its reflection
    // already carries the BRDF Fresnel factor. Blending that by opacity
    // again erased the pinpoints on the bowls. Tint only the scattering
    // term, and attenuate the transmitted background through both walls.
    glass.color.setRGB(0.009, 0.017, 0.021)
    glass.blending = T.CustomBlending
    glass.blendSrc = T.OneFactor
    glass.blendDst = T.OneMinusSrcAlphaFactor
    const grazing = normalView.dot(positionViewDirection).abs().oneMinus().saturate()
    const transmission = grazing.pow(5).oneMinus().mul(0.958)
    glass.opacityNode = transmission.mul(transmission).oneMinus()
  } else if (low) {
    // A few thin glasses would force a full-frame HDR copy with mipmaps.
    // Use grazing opacity and the room probe for the reflective rim.
    const grazing = normalView.dot(positionViewDirection).abs().oneMinus()
    glass.opacityNode = grazing.saturate().pow(3).mul(0.84).add(0.065)
  } else {
    glass.transmission = 1
    glass.thickness = 0.012
  }
  return glass
}

function fragment(o, { origin, half, chain, liquid, runner }, i) {
  const start = origin.clone().applyAxisAngle(new T.Vector3(0, 1, 0), o.angle)
  const seed = o.id * 77.3 + i * 9.82
  const side = abs(start.x) > 0.08 ? Math.sign(start.x) : (i + o.id) % 2 ? 1 : -1
  const size = half.length()
  const rest = new T.Quaternion().setFromEuler(
    new T.Euler(
      half.z < min(half.y, half.x) ? PI / 2 : 0,
      o.angle + seed,
      half.x < min(half.y, half.z) ? (side * PI) / 2 : 0,
      'YXZ',
    ),
  )
  return {
    liquid,
    runner,
    start: start.add(new T.Vector3(o.x, o.y, -o.s)),
    half,
    size,
    chain,
    rest,
    spin: (11 + 5 * cos(seed)) / (1 + size),
    scatter: side * (4.8 + 2.8 * sin(seed * 1.17)),
    lift: (3.6 + 2.2 * cos(seed * 1.4)) / (1 + size),
    carry: 0.55 + 0.34 * sin(seed),
    axis: new T.Vector3(-0.86, sin(seed * 2.1), -side * (0.85 + 0.5 * cos(seed))).normalize(),
  }
}

function reflect(value, low, high) {
  if (value > high) return high - 0.43 * (value - high)
  if (value < low) return low + 0.43 * (low - value)
  return value
}

function submit(batch, first, distance, protect) {
  // Metal keeps full geometry for both lists. Only instances that could
  // cross the skier need the more expensive fragment-depth shader.
  const distant = batch.far && (metal ? !protect : distance > batch.detail)
  if (!distant) batch.protect ||= protect
  const g = distant ? batch.far.geometry : batch.geometry
  const slots = g.attributes.firstPart
  const index = g.instanceCount++
  if (slots.getX(index) !== first) {
    slots.setX(index, first)
    g.userData.changedSlots = true
  }
  if (distant) batch.farClosest = min(batch.farClosest, distance)
  else batch.closest = min(batch.closest, distance)
}

// A strike on top sends a wave down each setting. Leave the loaded side
// boards in place until the last item above them receives its own hit.
// Piece zero follows the scored projectile and always launches immediately.
const besideRunner = (x) => abs(x) > 0.42
const skipsOffTop = (o, hit) =>
  o.kind === 'banquet' && hit.source < 0 && hit.contactY >= o.y + o.h

export function plankAge(tick, table, hit, settings, hits) {
  let start = hit.tick
  // A truncated or incomplete film must never pin a board indefinitely.
  const limit = hit.tick + HZ / 4
  if (settings && skipsOffTop(table, hit)) {
    for (const id of settings) {
      if (!hits[id]) return max(0, (tick - limit) / HZ)
      start = max(start, hits[id].tick)
    }
  }
  return (tick - min(start, limit)) / HZ
}

export async function props(ctx) {
  const { scene, camera, reduced, mobile, tier, silhouette } = ctx
  const models = new Map()
  const low = mobile || !tier
  const [maps] = await Promise.all([
    surfaceMaps(low),
    ...kits.map(async (kit) => {
      const asset = await assets.model('/hytta/' + kit + '.glb', { priority: 'high' })
      readKit(asset.scene, models)
    }),
  ])

  const batches = new Map()
  let count = 0
  const placed = OBJECTS.filter((o) => o.kind !== 'window' && o.kind !== 'fyrverkeri').map((o) => {
    if (!batches.has(o.kind)) {
      if (!models.has(o.kind)) throw new Error('Missing Hytta model ' + o.kind)
      batches.set(o.kind, { ...fit(models.get(o.kind), o), o, capacity: 0 })
    }
    const batch = batches.get(o.kind)
    batch.capacity++
    const pieces = batch.parts.map((p, i) => fragment(o, p, i))
    if (o.kind === 'banquet') {
      const settings = OBJECTS.filter(child => child.support === o.id && besideRunner(child.x))
      // Leave the remaining trestle and rails under both rows of settings.
      const loaded = settings.map(child => child.id)
      for (let i = 1; i < pieces.length; i++) {
        const piece = pieces[i]
        if (batch.parts[i].frame) piece.settings = loaded
        if (!batch.parts[i].plank) continue
        // The table runs along Z. Include the whole rotated footprint.
        piece.settings = settings.filter(child => {
          const width = abs(cos(child.angle)) * child.w + abs(sin(child.angle)) * child.d
          return abs(child.x - piece.start.x) < piece.half.x + width / 2
        }).map(child => child.id)
      }
    }
    const first = count
    count += pieces.length
    const bounds = new T.Sphere(new T.Vector3(o.x, o.y + o.h / 2, -o.s), Math.hypot(o.w, o.h, o.d) * 0.5)
    const upright = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), o.angle)
    const shadowY = o.y + (o.support < 0 ? 0.018 : 0.006)
    const contacts = [
      new T.Matrix4().compose(
        new T.Vector3(o.x, shadowY, -o.s),
        upright,
        new T.Vector3(o.w * 1.86, 1, o.d * 1.86),
      ),
    ]
    // Oblique, soft penumbra beneath the china. Shadow maps cannot
    // resolve the small gap below the lip of a plate across the hall.
    if (o.kind === 'ribbe' || o.kind === 'julplate' || o.kind === 'saus') {
      contacts.push(
        new T.Matrix4().compose(
          new T.Vector3(o.x + 0.09 * o.w, shadowY, -o.s + 0.04 * o.d),
          upright,
          new T.Vector3(o.w * 1.56, 1, o.d * 1.54),
        ),
      )
    }
    // Individual legs and runners darken their actual contact patches.
    if (o.support < 0) {
      for (const { start, half } of pieces) {
        if (start.y - half.y > o.y + 0.025 || half.x * half.z > o.w * o.d * 0.16) continue
        contacts.push(
          new T.Matrix4().compose(
            new T.Vector3(start.x, shadowY, start.z),
            upright,
            new T.Vector3(half.x * 3.3 + 0.2, 1, half.z * 3.3 + 0.2),
          ),
        )
      }
    }
    if (o.support >= 0 && detailEnabled('contacts')) {
      for (let i = contacts.length - 1; i >= 0; i--)
        if (!fitContact(contacts[i], OBJECTS[o.support])) contacts.splice(i, 1)
    }
    return { o, batch, first, pieces, bounds, upright, contacts }
  })
  const rows = Math.ceil(count / 32)
  // Keep intact transforms resident. Append only visible broken groups in
  // placement order, so a replay seek never depends on last frame's slots.
  const buffered = ctx.renderer.backend.isWebGPUBackend
  const transforms = new Float32Array(buffered ? count * 2 * 16 : rows * 128 * 4)
  const matrices = buffered
    ? new T.StorageBufferAttribute(transforms, 16)
    : new T.DataTexture(transforms, 128, rows, T.RGBAFormat, T.FloatType)
  const material = paint(matrices, silhouette, maps)
  let hardware
  for (const b of batches.values()) {
    const { geometry, o } = b
    const first = new T.InstancedBufferAttribute(new Float32Array(b.capacity), 1)
    // Three's common renderer uploads DynamicDrawUsage on every pass,
    // even when the version is unchanged. submit() tracks actual slot
    // changes so use the default versioned upload for near and far.
    geometry.setAttribute('firstPart', first)
    b.mesh = new T.Mesh(geometry, material)
    b.mesh.name = 'hytta-' + o.kind
    b.mesh.frustumCulled = false
    b.mesh.receiveShadow = true
    b.large = max(o.w, o.h, o.d) >= 0.8
    b.detail = b.large ? (low ? 7 : 11) : low ? 5 : 8.5
    if (o.kind === 'ribbe' || o.kind === 'julplate') b.detail = low ? 4.5 : 7
    if (portable && !b.large) b.detail = min(b.detail, 1.15 + max(o.w, o.d, o.h) * 6)
    if (metal) b.detail = Infinity
    b.fullDetail = b.detail
    scene.add(b.mesh)
    // One nearby saucer should not promote every dish across the room.
    // Split only expensive repeated models, sharing both vertex and index buffers.
    if (b.crystal) {
      b.fullDetail = b.detail = Infinity
      b.shell = new T.Mesh(b.crystal, glassware(material, low))
      b.shell.name = 'hytta-crystal'
      b.shell.frustumCulled = false
      scene.add(b.shell)
    } else if (b.capacity > 1 && b.near * b.capacity > 60000) {
      const far = new T.InstancedBufferGeometry()
      far.index = geometry.index
      far.attributes = { ...geometry.attributes, firstPart: first.clone() }
      if (!metal) far.setDrawRange(b.near, geometry.index.count - b.near)
      b.far = new T.Mesh(far, material)
      b.far.name = b.mesh.name + '-far'
      b.far.frustumCulled = false
      b.far.receiveShadow = true
      scene.add(b.far)
    }
  }

  const shade = new T.MeshBasicNodeMaterial({
    color: 0x150c0b,
    transparent: true,
    depthWrite: false,
  })
  const strength = new T.InstancedBufferAttribute(new Float32Array(placed.length + count), 1)
  const patch = new T.PlaneGeometry().rotateX(-PI / 2)
  patch.setAttribute('contactStrength', strength)
  shade.opacityNode = smoothstep(0.09, 0.5, length(uv().sub(0.5)))
    .oneMinus()
    .mul(attribute('contactStrength', 'float'))
  const shadows = new T.InstancedMesh(patch, shade, strength.count)
  shadows.name = 'hytta-contact'
  shadows.frustumCulled = false
  scene.add(shadows)

  const hits = new Array(OBJECTS.length)
  const frustum = new T.Frustum()
  const matrix = new T.Matrix4()
  const rotation = new T.Quaternion()
  const swingAxis = new T.Vector3()
  const fragmentBounds = new T.Sphere()
  const ray = new T.Vector3()
  const probe = new T.Vector3()
  const stride = new T.Vector3()
  const box = new T.Box3()
  const scale = new T.Vector3()
  // A rotating tabletop can pass over the entire macro lens. Test the
  // sightline in fragment space so long thin boards can still fly past.
  // Shrink only the obstructing parts, preserving their ballistic paths.
  function fragmentScale({ half, size }, since) {
    rotation.invert()
    probe.subVectors(camera.position, fragmentBounds.center).applyQuaternion(rotation)
    // Leave room for the actual contact, extending the test under the toy
    // as a piece comes to rest. Small crumbs can pass closer than planks.
    const end = T.MathUtils.lerp(size > 0.18 ? (expanded ? 0.98 : 0.8) : 0.2, 1, ease(since / 0.52))
    const steps = max(1, Math.ceil((ray.length() * end) / 0.06))
    stride
      .copy(ray)
      .applyQuaternion(rotation)
      .multiplyScalar(end / steps)
    box.min.copy(half).negate()
    box.max.copy(half)
    let gap = box.distanceToPoint(probe)
    for (let i = 0; i < steps && gap > 0.025; i++) gap = min(gap, box.distanceToPoint(probe.add(stride)))
    return ease(max(0, gap - (expanded ? 0.085 : 0.025)) / min(0.17, 0.035 + size * 0.4))
  }
  const energy = reduced ? 0.58 : 1
  for (const { pieces, first, upright } of placed) {
    matrix.makeRotationFromQuaternion(upright)
    pieces.forEach(({ start }, i) => matrix.setPosition(start).toArray(transforms, (first + i) * 16))
  }
  const intact = buffered ? null : transforms.slice()
  let previousTick = 0
  let previousRun
  matrices.needsUpdate = true

  return (run, time, phase) => {
    // Clone only after bindCabinProbe has installed the room reflection.
    // The two variants share every shading node except fragment depth.
    if (metal && !hardware && phase !== 'probe') {
      hardware = material.clone()
      hardware.depthNode = null
    }
    let moving = 0
    if (intact && (previousRun !== run || run.tick < previousTick)) {
      transforms.set(intact)
      matrices.needsUpdate = true
    }
    previousRun = run
    previousTick = run.tick
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    hits.fill(null)
    for (const hit of run.events) if (hit.tick <= run.tick) hits[hit.id] = hit
    for (const b of batches.values()) {
      if (portable) b.detail = b.fullDetail * ctx.budget.current.detail
      b.protect = false
      b.geometry.instanceCount = 0
      if (b.far) b.far.geometry.instanceCount = 0
      b.closest = b.farClosest = Infinity
    }
    shadows.count = 0
    ray.subVectors(ctx.rider.position, camera.position)
    const reach = ray.length() + 0.2

    // Once the camera cuts above the roof, no indoor part can be in shot.
    if (portable && run.chimneyAt && camera.position.y > 9) {
      for (const b of batches.values()) {
        b.mesh.visible = false
        if (b.far) b.far.visible = false
        if (b.shell) b.shell.visible = false
      }
      shadows.visible = false
      return
    }
    const forceDepth = !hardware || phase === 'probe'
    for (const { o, batch, first, pieces, upright, bounds, contacts } of placed) {
      let protect = forceDepth
      const hit = hits[o.id]
      const outside = o.s < 18
      const floor = outside ? o.y : 0
      if (!hit) {
        if (!frustum.intersectsSphere(bounds)) continue
        const range = bounds.center.distanceTo(camera.position)
        // Skip subpixel decorations and their contact quads together.
        if (portable && bounds.radius < range * 0.0015) continue
        const held = o.support >= 0 && (!hits[o.support] ||
          (besideRunner(o.x) && skipsOffTop(OBJECTS[o.support], hits[o.support]) &&
            run.tick - hits[o.support].tick <= HZ / 4))
        if (o.y === floor || held) {
          for (let i = 0; i < contacts.length; i++) {
            strength.setX(shadows.count, i ? 0.65 : contacts.length > 1 ? 0.47 : 0.68)
            shadows.setMatrixAt(shadows.count++, contacts[i])
          }
        }
        submit(batch, first, range - bounds.radius, protect || silhouette.intersects(bounds))
        continue
      }
      const slot = buffered ? count + moving : first
      const elapsed = (run.tick - hit.tick) / HZ
      let distance = Infinity
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i]
        const { start, half } = p
        const at = (slot + i) * 16
        const age = p.settings ? plankAge(run.tick, o, hit, p.settings, hits) : elapsed
        if (p.liquid) {
          // pour() in particles.js takes over the drink and gravy on
          // impact. Withdraw the resting fill from the shared batch.
          matrix.makeTranslation(0, -100, 0).toArray(transforms, at)
          continue
        }
        if (p.chain) {
          protect = true
          // The hook stays in the rafter as the unloaded chain swings.
          const swing = 0.27 * energy * sin(age * sqrt(13 / half.y)) * exp(-0.8 * age)
          swingAxis.set(hit.v, 0, hit.vx).normalize()
          if (swingAxis.lengthSq() === 0) swingAxis.set(1, 0, 0)
          rotation.setFromAxisAngle(swingAxis, swing).multiply(upright)
          matrix.makeRotationFromQuaternion(rotation)
          const m = matrix.elements
          matrix
            .setPosition(start.x - half.y * m[4], start.y + half.y * (1 - m[5]), start.z - half.y * m[6])
            .toArray(transforms, at)
          if (frustum.intersectsSphere(bounds))
            distance = min(distance, bounds.center.distanceTo(camera.position))
          continue
        }
        // Follow the scored projectile. When it expires,
        // carry its last position and velocity into the same floor bounces.
        const main = i === 0 && run.debris[o.id]
        const t = main ? (run.tick - main.tick) / HZ : age
        const offset = main ? 1 - ease((age - t) / 0.14) : 0
        const y0 = main ? main.y + (start.y - hit.y) * offset : start.y
        const vy = main ? main.vy : (hit.vy * 0.52 + p.lift) * energy
        const clearance = floor + min(half.x, half.y, half.z)
        const speed = sqrt(vy * vy + 26 * max(0, y0 - clearance))
        const flight = (vy + speed) / 13
        const since = max(0, t - flight)
        const drift = min(t, flight) + (1 - exp(-4.2 * since)) / 4.2
        const vx = main ? main.vx : hit.vx * p.carry + p.scatter * energy
        const v = main ? main.v : hit.v * p.carry
        const x0 = main ? main.x + (start.x - hit.x) * offset : start.x
        const s0 = main ? main.s - (start.z + hit.s) * offset : -start.z
        const turn = (age - since) * p.spin * energy
        rotation.setFromAxisAngle(p.axis, turn).multiply(upright)
        if (since > 0) rotation.slerp(p.rest, ease(since / 0.52))
        matrix.makeRotationFromQuaternion(rotation)
        const m = matrix.elements
        const rx = abs(m[0]) * half.x + abs(m[4]) * half.y + abs(m[8]) * half.z
        const ry = abs(m[1]) * half.x + abs(m[5]) * half.y + abs(m[9]) * half.z
        const rz = abs(m[2]) * half.x + abs(m[6]) * half.y + abs(m[10]) * half.z
        const x = reflect(x0 + vx * drift, -10 + rx, 10 - rx)
        const s = outside ? reflect(s0 + v * drift, rz, 18 - rz) : reflect(s0 + v * drift, 18 + rz, 50 - rz)
        const bounce = speed * (o.material === 'food' ? 0.19 : 0.38)
        const second = since - bounce / 6.5
        const rise =
          second < 0 ? since * (bounce - 6.5 * since) : max(0, second * (0.36 * bounce - 6.5 * second))
        const y =
          since > 0 ? floor + ry + rise : max(floor + ry, reflect(y0 + t * (vy - 6.5 * t), floor, 7 - ry))
        fragmentBounds.center.set(x, y, -s)
        fragmentBounds.radius = p.size
        const eyeDistance = fragmentBounds.center.distanceTo(camera.position)
        let factor = eyeDistance < reach + p.size ? fragmentScale(p, since) : 1
        // Blend into the moving cutaway as each board pulls free.
        if (factor < 1 && p.settings?.length && skipsOffTop(o, hit)) factor = 1 - (1 - factor) * ease(age / 0.04)
        if (factor === 0) {
          matrix.makeTranslation(0, -100, 0).toArray(transforms, at)
          continue
        }
        if (factor < 1) matrix.scale(scale.setScalar(factor))
        matrix.setPosition(x, y, -s).toArray(transforms, at)
        if (p.runner && !reduced) {
          // Flutter with the launch, flattening before the cloth touches down.
          transforms[at + 3] = 0.037 * ease(age / 0.12) * ease(max(0, flight - age) / 0.21)
          transforms[at + 7] = age * 16 + p.scatter
        }
        // The shader bends the fabric beyond the rigid fragment bounds.
        protect ||= p.runner || silhouette.intersects(fragmentBounds)
        if (!frustum.intersectsSphere(fragmentBounds)) continue
        distance = min(distance, eyeDistance)
        let gap = y - ry - floor
        const support = o.support >= 0 && !hits[o.support] && detailEnabled('contacts') && OBJECTS[o.support]
        let onTop = false
        if (support && y - ry >= o.y - 0.01 && y - ry - o.y < 1.2) {
          const height = max(0, y - ry - o.y)
          const spread = height * 0.72 + 0.046
          matrix.makeScale(rx * 3.2 + spread, 1, rz * 3.2 + spread).setPosition(x, o.y + 0.006, -s)
          onTop = fitContact(matrix, support)
          if (onTop) gap = height
        }
        if (gap < 1.2) {
          const spread = gap * 0.72 + 0.046
          strength.setX(shadows.count, (factor * 0.54 * (1 - gap / 1.2)) / (1 + gap * 5))
          if (!onTop)
            matrix.makeScale(rx * 3.2 + spread, 1, rz * 3.2 + spread).setPosition(x, floor + 0.018, -s)
          shadows.setMatrixAt(shadows.count++, matrix)
        }
      }
      if (distance < Infinity) {
        submit(batch, slot, distance, protect)
        moving += pieces.length
      }
    }
    for (const batch of batches.values()) {
      const { geometry, mesh, closest, near, large, far, farClosest, detail, shell, protect } = batch
      // Preserve shadow coverage across both lists when partitioning by depth.
      const range = metal ? min(closest, farClosest) : closest
      const cast = !low && (large ? range < 22 : tier === 2 && range < 9)
      if (far) {
        if (hardware) far.material = hardware
        // Only objects near the moving directional shadow coverage
        // need a second submission into the depth map.
        far.castShadow = metal ? cast : !low && large && farClosest < 19
        far.visible = far.geometry.instanceCount > 0
        if (far.visible && far.geometry.userData.changedSlots) {
          far.geometry.attributes.firstPart.needsUpdate = true
          far.geometry.userData.changedSlots = false
        }
      }
      mesh.visible = geometry.instanceCount > 0
      if (shell) {
        shell.visible = mesh.visible && phase !== 'probe'
        shell.geometry.instanceCount = geometry.instanceCount
      }
      if (!mesh.visible) continue
      mesh.material = protect ? material : hardware
      mesh.castShadow = cast
      if (geometry.userData.changedSlots) {
        geometry.attributes.firstPart.needsUpdate = true
        geometry.userData.changedSlots = false
      }
      if (closest > detail) geometry.setDrawRange(near, geometry.index.count - near)
      else geometry.setDrawRange(0, near)
    }
    if (buffered) uploadPrefix(matrices, moving, count)
    else if (hits.some(Boolean)) matrices.needsUpdate = true
    shadows.visible = shadows.count > 0
    if (shadows.visible) {
      uploadPrefix(strength, shadows.count)
      uploadPrefix(shadows.instanceMatrix, shadows.count)
    }
  }
}
