import { contactPatch } from '../gpu/contact-patch.js'
import * as T from 'three/webgpu'
import { attribute, length, smoothstep, uv } from 'three/tsl'
import { keepSightline } from '../forest.js'
import { assets } from '../core/assets.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { glazing } from './glazing.js'
import { detailEnabled } from '../gpu/detail-policy.js'
import { partWear, ageFinish } from '../gpu/part-wear.js'
import { joinery, surfaceUV } from './joinery.js'
import { OBJECTS, crossSlope, slope } from './layout.js'
import { HZ, groundHeight, groundSlope } from './physics.js'
import { OWN_FOCUS, transparentFocus } from '../gpu/transparent-focus.js'

const { abs, atan, atan2, cos, sin, min, max, exp, PI } = Math
const ease = (t) => t >= 1 ? 1 : t * t * (3 - 2 * t)

// The first real part in each list carries the first scored transfer of momentum.
// GLTF export order can change independently of the scoring code.
const priority = {
  barrel: ['cask'], table: ['top', 'cup0', 'cup1'], snowman: ['head'], cart: ['frame'],
  log: ['front', 'back'], sled: ['runners'], glass: ['left'], rack: ['pair0', 'pair1', 'pair2'],
  tower: ['4', '3', '2'], fish: ['box'], support: ['beam'], bell: ['hammer', 'plaque'],
}
function rank(kind, part) {
  const index = priority[kind]?.indexOf(part) ?? -1
  return index < 0 ? 10 : index
}

// The stacks at Grand use the crate's collider and scoring. Reuse the
// trolley's three strapped cases, each free to tumble on its own.
const model = o => o.zone === 'hotel' && o.kind === 'crate' ? 'luggage' : o.kind

// Blender's timber parts share a mesh with painted emblems, iron hoops
// and table linen. Match the wood pigments from tools/krasj.py, only on
// timber assemblies (the cakes and cocoa share some of those colours).
const timber = new Set([0xae5725, 0x6c3324, 0xe7a95e, 0x8b4721, 0xb06635, 0xc58049, 0xffcf84])
function fitGrain(kind, g) {
  const color = g.attributes.color
  const weights = new Float32Array(color.count)
  if (/^(barrel|chair|crate|log|rack|sign|sled|support|table|tower)$/.test(kind) && !g.name.startsWith('cup')) {
    const pigment = new T.Color()
    const wear = detailEnabled('wear') && partWear(g)
    for (let i = 0; i < color.count; i++) {
      const hex = pigment.fromBufferAttribute(color, i).getHex()
      const wood = timber.has(hex)
      const enamel = hex === 0xf7392b && kind === 'crate'
      const steel = hex === 0x91abc6 && kind === 'barrel'
      if (wood) weights[i] = 1
      if (enamel && detailEnabled('decals')) weights[i] = 0.52
      if (wear && (wood || steel || enamel)) {
        const exposed = Math.max(0, g.attributes.normal.getY(i))
        ageFinish(color, i, wear[i], wood ? 'wood' : steel ? 'steel' : 'enamel', exposed)
        if (wood) weights[i] -= Math.max(0, wear[i]) * 0.19
      }
    }
  }
  surfaceUV(g, weights, g.name === 'cask' || kind === 'sled' || kind === 'support' || g.name === 'post')
}

// The Blender kit uses one named mesh for each detachable part. Join the
// intact assemblies once. An untouched row of tables costs a single draw.
export async function props(scene, options) {
  const { scene: kit } = await assets.model('/krasj.glb', { priority: 'high' })
  return assembleProps(scene, options, kit)
}

export function assembleProps(scene, { mobile, tier, reduced, light, silhouette, sky, evening }, kit) {
  const material = new T.MeshPhongNodeMaterial({
    vertexColors: true, shininess: 36, specular: 0x27252b,
  })
  // Keep flying surfaces off the skier's silhouette, including in close
  // replay angles. The fragments still cast their full moving shadows.
  const debris = material.clone()
  const tile = detailEnabled('decals') ? 'scuffed' : 'walnut'
  joinery(material, tier > 0, null, tile)
  joinery(debris, tier > 0, null, tile)
  if (silhouette) debris.depthNode = silhouette.depthNode
  // Screen-door coverage keeps the opaque depth pass and the full shadow.
  // The direct tier lacks the lens resolve that integrates this pattern.
  if (tier > 0) keepSightline(material, attribute('propCoverage', 'float'))
  const pane = new T.MeshPhongNodeMaterial({
    vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false,
    side: T.DoubleSide, shininess: 88, specular: 0xadbcc4,
  })
  // Shop windows take their own distance for the focus, weighted by opacity.
  transparentFocus(pane, OWN_FOCUS)
  light?.tint(material, 1.04)
  light?.tint(debris, 1.26)
  if (sky && !mobile && tier > 0) {
    // Preserve visibility head-on. Across the shopfront the same sky
    // reflection takes over that the fragments carry away on impact.
    const { reflection, fresnel, flash } = glazing(sky, evening, light)
    const gleam = reflection.mul(fresnel.mul(0.58).add(0.12)).add(flash.mul(0.29))
    pane.emissiveNode = light ? gleam.add(light.glow.mul(1.14)) : gleam
    pane.opacityNode = fresnel.mul(0.34).add(0.31)
  } else if (light) pane.emissiveNode = light.glow.mul(1.24)
  pane.forceSinglePass = true
  const batches = []
  function batch(kind, geometry, mat = material) {
    const count = kind ? OBJECTS.filter(o => model(o) === kind).length : OBJECTS.length
    const mesh = new T.InstancedMesh(geometry, mat, count)
    mesh.name = 'krasj-' + kind
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = mat === material || mat === debris
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    batches.push(mesh)
    return mesh
  }

  // A little diffuse occlusion around the foot makes the lighter shapes
  // read as grounded when the directional light is hidden by a roof.
  const shade = new T.MeshBasicNodeMaterial({ color: 0x192035, transparent: true, depthWrite: false })
  shade.opacityNode = smoothstep(0.11, 0.5, length(uv().sub(0.5))).oneMinus().mul(0.34)
  const shadows = batch(null, new T.PlaneGeometry().rotateX(-Math.PI / 2), shade)
  shadows.name = 'krasj-grounding'
  const models = new Map()
  // Clone before fitting and centering either the trolley or the stack.
  const luggage = kit.children.filter(({ name }) => name.startsWith('cart_case'))
    .map(({ name, geometry }) => ({ name: name.replace('cart_', 'luggage_'), geometry: geometry.clone() }))
  // The navy frame used to merge visually with the underside of the
  // ski in a tumble. Anodised blue stays distinct in moonlight too.
  const trim = new T.Color(0x3787a6)
  for (const first of OBJECTS) {
    const { w, h, d } = first
    const kind = model(first)
    if (models.has(kind)) continue
    const bounds = new T.Box3()
    const parts = []
    let glazing
    for (const { name, geometry } of kind === 'luggage' ? luggage : kit.children) {
      if (!name.startsWith(kind + '_')) continue
      geometry.computeBoundingBox()
      bounds.union(geometry.boundingBox)
      if (name === 'glass_pane') glazing = geometry
      else {
        if (kind === 'glass') {
          const color = geometry.attributes.color
          for (let i = 0; i < color.count; i++) {
            if (color.getZ(i) > color.getX(i) * 2)
              color.setXYZ(i, trim.r, trim.g, trim.b)
          }
        }
        geometry.name = name.slice(kind.length + 1)
        parts.push(geometry)
      }
    }
    parts.sort((a, b) => rank(kind, a.name) - rank(kind, b.name))
    const center = bounds.getCenter(new T.Vector3())
    const size = bounds.getSize(new T.Vector3())
    for (const g of glazing ? [...parts, glazing] : parts) {
      g.translate(-center.x, -bounds.min.y, -center.z)
      g.scale(w / size.x, h / size.y, d / size.z)
      if (g !== glazing) fitGrain(kind, g)
    }
    const body = batch(kind, mergeGeometries(parts))
    if (tier > 0) {
      const coverage = new T.InstancedBufferAttribute(new Float32Array(body.instanceMatrix.count).fill(1), 1)
      body.geometry.setAttribute('propCoverage', coverage.setUsage(T.DynamicDrawUsage))
    }
    const pieces = parts.map((g, i) => {
      const origin = g.boundingBox.getCenter(new T.Vector3())
      const half = g.boundingBox.getSize(new T.Vector3()).multiplyScalar(0.5)
      const mesh = batch(kind, g.center(), debris)
      mesh.name += '-fragment-' + i
      return { mesh, origin, half, part: g.name }
    })
    models.set(kind, { body, pieces, glass: glazing && batch(kind, glazing, pane) })
  }

  // Resolve launch origins once. All fragments are sampled from impact
  // time so replay seeks need no history.
  const matrix = new T.Matrix4()
  const quaternion = new T.Quaternion()
  const euler = new T.Euler()
  const position = new T.Vector3()
  const unit = new T.Vector3(1, 1, 1)
  const imprint = new T.Matrix4()
  const placed = OBJECTS.map(o => {
    const upright = o.kind === 'support' || o.kind === 'glass' || o.kind === 'bell'
    const grade = atan(slope(o.s, o.x))
    const tilt = atan(crossSlope(o.s, o.x) * cos(grade))
    const pitch = upright ? 0 : grade
    const bank = upright ? 0 : tilt
    quaternion.setFromEuler(euler.set(pitch, 0, bank))
    const transform = new T.Matrix4().compose(position.set(o.x, o.base - 0.034, -o.s), quaternion, unit.setScalar(1))
    const shadow = new T.Matrix4()
    if (detailEnabled('contacts')) {
      contactPatch(shadow, o.x, o.base, -o.s, -crossSlope(o.s, o.x), 1, groundSlope(o.s, o.x),
        o.w * 1.55, o.d * 1.55, 0.036)
    } else {
      quaternion.setFromEuler(euler.set(grade, 0, tilt))
      shadow.compose(position.set(o.x, o.base + 0.036, -o.s), quaternion, unit.set(o.w * 1.55, 1, o.d * 1.55))
    }
    const { body, glass, pieces } = models.get(model(o))
    const fragments = pieces.map(({ mesh, origin, half, part }, index) => {
      const seed = o.id * 71.2 + index * 59.3
      const start = origin.clone().applyMatrix4(transform)
      const side = abs(origin.x) > 0.12 ? Math.sign(origin.x) : (index + o.id) % 2 ? -1 : 1
      const slow = !!glass || half.y > 2
      const launch = slow ? 3 : 6 + 2 * sin(seed * 1.3)
      const scatter = side * (slow ? 7.3 : 6.6 + 2.5 * cos(seed))
      const clearance = start.y - groundHeight(-start.z, start.x)
      const forward = slow ? 0.22 : 0.49 + 0.17 * sin(seed)
      const spin = (slow ? 0.55 : 1) * (9 + 5 * cos(seed * 2.7))
      const rolling = o.kind === 'log' || part === 'cask'
      const sliding = part === 'runners' || (o.kind === 'cart' && part === 'frame')
      const tipping = (o.kind === 'table' && part === 'frame') || (o.kind === 'chair' && part === 'base')
      return { mesh, start, half, clearance, launch, scatter, forward, spin, side, rolling, sliding, tipping, part }
    })
    return { o, pitch, bank, transform, shadow, body, glass, fragments }
  })

  const broken = new Array(placed.length)
  const far = mobile || !tier ? 92 : 131
  return (r, time, cam) => {
    for (const batch of batches) batch.count = 0
    broken.fill(null)
    for (const event of r.events) if (event.tick <= r.tick) broken[event.id] = event
    const camera = cam.position
    const ds = -camera.z - r.s
    const dx = camera.x - r.x
    const invD = 1 / max(0.001, ds * ds + dx * dx)
    for (const { o, pitch, bank, transform, shadow, body, glass, fragments } of placed) {
      if (o.s > r.s + far) break
      if (o.s < r.s - 39) continue
      const hit = broken[o.id]
      if (!hit) {
        if (o.s < min(r.s, -camera.z) - 3) continue
        const t = ((o.x - r.x) * dx + (o.s - r.s) * ds) * invD
        let opacity = 1
        if (t > 0 && t < 1.25) {
          // Signed clearance from the padded sightline. Keep the existing
          // pane and frame cut together at the window boundary.
          const gap = max(
            abs(o.x - r.x - t * dx) - o.w * 0.5 - 0.51,
            abs(o.s - r.s - t * ds) - o.d * 0.5 - 0.52,
            r.y + 0.45 + (camera.y - r.y - 0.45) * t - o.base - o.h,
          )
          if (glass || !tier) {
            if (gap < 0) continue
          } else {
            // On a crash orbit the lens can skim a hat even if the ray
            // to the rider clears it. Allow one unit below the eye for
            // the downward view. Ease back to solid at both ends of t.
            const lens = max(
              abs(o.x - camera.x) - o.w * 0.5,
              abs(o.s + camera.z) - o.d * 0.5,
              camera.y - o.base - o.h - 1,
            )
            const fade = min((gap + 0.25) / 0.75, lens / 2.15)
            opacity = Math.fround(ease(max(0, fade, 1 - 5 * t, 5 * (t - 1.05))))
          }
        }
        const coverage = body.geometry.attributes.propCoverage
        if (coverage && coverage.getX(body.count) !== opacity) {
          coverage.setX(body.count, opacity)
          coverage.needsUpdate = true
        }
        body.setMatrixAt(body.count++, transform)
        if (glass) glass.setMatrixAt(glass.count++, transform)
        else shadows.setMatrixAt(shadows.count++, shadow)
        continue
      }
      const age = max(0, time - hit.tick / HZ)
      const energy = (reduced.matches ? 0.53 : 1) *
        (hit.charged ? 1.2 : hit.reaction === 'graze' ? 0.73 : hit.secondary ? 0.86 : 1)
      const deflect = hit.vx * 0.27 - hit.side * (hit.reaction === 'graze' ? 5 : 1.5)
      for (let i = 0; i < fragments.length; i++) {
        const { mesh, start, half, clearance, launch, scatter, forward, spin, side, rolling, sliding, tipping, part } = fragments[i]
        if (o.kind === 'bell' && part === 'frame') {
          if (o.s >= min(r.s, -camera.z) - 3) mesh.setMatrixAt(mesh.count++, matrix.copy(transform).setPosition(start))
          continue
        }
        const link = hit.launches[i]
        // Each link records a destination and arrival tick. The same
        // mesh carries on past the point of impact.
        const duration = link ? (link.tick - hit.tick) / HZ : 0
        const target = link && OBJECTS[link.id]
        const grounded = rolling || sliding
        const up = launch * energy * (grounded ? 0.12 : tipping ? 0.32 : 1)
        const rise = max(0, clearance - half.y)
        const speed = target ? (target.s + start.z) / duration
          : min(hit.v * (grounded ? 0.71 : forward), 17) * energy
        const vx = target ? (target.x - start.x) / duration
          : (scatter * (grounded ? 0.42 : 1) + deflect) * energy
        const flight = duration || (up + Math.sqrt(up * up + 40 * rise)) / 20
        const since = max(0, age - flight)
        const drag = target ? 7 : rolling ? 1.9 : sliding ? 1.4 : 5
        const drift = min(age, flight) + (1 - exp(-drag * since)) / drag
        let x = start.x + vx * drift
        let s = -start.z + speed * drift
        let y
        if (o.kind === 'bell' && !target && part !== 'plaque') {
          // Swing the bronze casting from its top pin. The hammer lags
          // the crown and overshoots as the bell rings.
          const hammer = part === 'hammer'
          const angle = (hammer ? 1.42 : 1.1) * energy * sin(age * (hammer ? 7.5 : 8)) * exp(-1.8 * age)
          const radius = o.base + o.h * 0.86 - start.y
          x = start.x + hit.side * sin(angle) * radius
          y = start.y + (1 - cos(angle)) * radius
          s = -start.z
          matrix.makeRotationZ(angle * hit.side)
        } else {
          if (s < min(r.s, -camera.z) - 3) continue
          const turn = spin * drift * energy
          if (grounded) {
            const grade = atan(slope(s, x))
            const tilt = atan(crossSlope(s, x) * cos(grade))
            const fall = part === 'cask' ? ease(age / 0.19) * side * PI / 2 : 0
            const roll = rolling ? speed * drift / max(0.1, half.z) : 0
            const yaw = sliding ? atan2(-vx, speed) * ease(age / 0.15) : 0
            euler.set(grade - roll, yaw, tilt + fall)
          } else if (tipping) {
            // Keep the trestles low and kick out the struck side first.
            euler.set(pitch - ease(age / 0.32) * 1.48, 0, bank + hit.side * ease(age / 0.24) * 0.76)
          } else {
            euler.set(pitch - turn, side * turn * 0.46, bank - side * turn * 0.66)
          }
          matrix.makeRotationFromEuler(euler)
          const m = matrix.elements
          const floor = rolling
            ? half.z + (half.y - half.z) * (1 - ease(age / 0.19))
            : sliding ? half.y
              : (abs(m[1]) * half.x + abs(m[5]) * half.y + abs(m[9]) * half.z) * 0.75
          const t = min(1, age / flight)
          const startGap = clearance - floor
          const bounce = max(0, ((grounded ? 0.3 : up * 0.39) - 10 * since) * since)
          const lift = target ? 10 * age * (duration - age) * (grounded ? 0.04 : 1)
            : age * (up - 10 * age) + rise * t
          const ground = groundHeight(s, x)
          const gap = since ? bounce : startGap * (1 - t) + lift
          y = ground + floor + gap
          // Carry the contact shadow with the largest tumbling piece.
          // Its source freed exactly one slot in the existing shadow batch.
          if (!i && !glass && gap < 0.6 && !mobile && tier > 0) {
            const fade = 1 - ease(max(0, gap) / 0.6)
            const spanX = abs(m[0]) * half.x + abs(m[4]) * half.y + abs(m[8]) * half.z
            const spanZ = abs(m[2]) * half.x + abs(m[6]) * half.y + abs(m[10]) * half.z
            if (detailEnabled('contacts')) {
              contactPatch(
                imprint,
                x,
                ground,
                -s,
                -crossSlope(s, x),
                1,
                groundSlope(s, x),
                3 * spanX * fade,
                3 * spanZ * fade,
                0.036,
              )
            } else {
              const grade = atan(slope(s, x))
              quaternion.setFromEuler(euler.set(grade, 0, atan(crossSlope(s, x) * cos(grade))))
              imprint.compose(
                position.set(x, ground + 0.036, -s),
                quaternion,
                unit.set(3 * spanX * fade, 1, 3 * spanZ * fade),
              )
            }
            shadows.setMatrixAt(shadows.count++, imprint)
          }
        }
        matrix.setPosition(x, y, -s)
        mesh.setMatrixAt(mesh.count++, matrix)
      }
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
}
