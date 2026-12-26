import * as T from 'three/webgpu'
import { applyKnock, knock, still } from '../crash-camera.js'
import { thinLensAperture } from '../gpu/miniature.js'
import { METRE } from '../physics.js'
import { compactLens } from '../gpu/compact-lens.js'
import { calderaMap, calderaReady } from '../gpu/caldera.js'
import { snowGrain, snowSparkle } from '../gpu/snow-surface.js'
import {
  Fn,
  attribute,
  float,
  vec2,
  vec3,
  diffuseColor,
  normalView,
  normalMap,
  positionViewDirection,
  dot,
  positionLocal,
  texture,
  uv,
  uniform,
  mix,
  abs as tslAbs,
  max as tslMax,
  mod,
  floor,
  cos as tslCos,
  sin as tslSin,
  smoothstep,
  step,
  select,
  length as tslLength,
  sign,
  exp,
  normalViewGeometry,
  cameraViewMatrix,
  normalize,
  fwidth,
  If,
} from 'three/tsl'
import { createRenderHost } from '../core/render-host.js'
import { snowfall } from '../gi/snowfall.js'
import { courseLighting } from '../gi/course-light.js'
import { compactTierIndex, isCompactView } from '../gpu/view-policy.js'
import { applySolarPenumbra, balanceSunSky } from '../gpu/architectural-light.js'
import { makeAtmospherePass } from '../gpu/atmosphere-pass.js'
import { compression, landingLoad, pisteHistory } from './snow.js'
import { positionReplay } from './replay-camera.js'
import { powder } from './powder.js'
import { spectators } from './spectators.js'
import { MODEL_TREE_FAR, MODEL_TREE_NEAR, modelTreeHeight } from '../diorama-scale.js'
import { horizon, rng } from '../alpine.js'
import { forestKit } from '../forest.js'
import { flutter, PARK_WIND, gustPhase, windDirection } from '../cloth.js'
import { makeSky } from '../sky.js'
import { createJumper } from '../jumper.js'
import { landingFlex, landingMotion, rattle, takeoffFlex } from '../ski-motion.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { storage } from '../storage.js'
import { floodlights, gates, gateOffset, timingLights } from './lighting.js'
import { stands } from './crowd.js'
import { resolveWeatherName, skyPreset, tiers } from '../graphics.js'
import { raceFabric } from '../gpu/race-fabric.js'
import { edgeWear } from '../edge-wear.js'
import { valueNoise, valueNoiseD, fb3 } from '../gpu/noise.js'
import { height, slope, lips, length, HZ } from './physics.js'

const { sin, cos, abs, min, max } = Math
const { smoothstep: ease, lerp } = T.MathUtils
const red = 0xf4271e,
  navy = 0x082954,
  white = 0xfff9ed

// Shape the park as a narrow groomed spine. Only the centre follows the
// collision profile. The outside falls away into a wooded valley.
function snowLevel(x, s) {
  const d = abs(x)
  const base = (height(length) * s) / length
  let crown = height(s)
  // Cut back the lee face below the flight path. Leave the painted lip
  // intact and rejoin the original slope before the landing zone.
  for (const lip of lips) {
    const behind = s - lip
    if (behind > 0.25 && behind < 18) {
      crown -= (crown - base) * 0.58 * ease(behind, 0.25, 1.75) * (1 - ease(behind, 1.75, 18))
    }
  }
  return (
    lerp(crown, base, ease(d, 2.55, 4.4)) +
    ease(d, 2.65, 9) * (0.32 * sin(0.55 * x + 0.34 * s) + 0.21 * cos(0.86 * x - 0.62 * s)) -
    max(0, d - 6) * (0.22 + 0.09 * cos(0.038 * s + 0.05 * x))
  )
}

function pisteMaterial(packed, skier, landings, tier) {
  const mat = new T.MeshPhongNodeMaterial()
  const p = vec2(positionLocal.x, positionLocal.z.negate())
  const d = tslAbs(p.x)
  const s = p.y
  const soft = fb3(p.mul(vec2(0.71, 0.32)))
  const grain = valueNoiseD(p.mul(vec2(10, 6)))
  const crust = grain.x
  const dx = fwidth(p.x)
  // The same grain as the mountain. The groomer and the skis pack it flat.
  const snow = snowGrain(p).toVar()
  const comb = p.x.mul(88).add(crust.mul(0.22))
  const powder = smoothstep(2.25, 3.8, d.add(soft.mul(0.32)))
  const near = smoothstep(0.018, 0.06, dx).oneMinus()
  const fade = (lo, hi, x) => smoothstep(lo, hi, x).oneMinus()

  // Each flight leaves the fresh track open from the lip until measured
  // touchdown. A pending landing is placed beyond the end of the course.
  let track = smoothstep(-0.15, 0.12, skier.x.sub(s)).mul(smoothstep(-0.28, 0.1, s))
  let dent = float(0)
  let slide = float(0)
  for (const [i, hit] of landings.entries()) {
    const z = s.sub(hit.x)
    const flight = smoothstep(-0.08, 0.12, s.sub(lips[i])).mul(fade(-0.17, 0.17, z))
    track = track.mul(flight.oneMinus())
    dent = dent.add(hit.y.mul(fade(0.25, 2.4, tslAbs(z.sub(0.52)))))
    slide = slide.add(
      smoothstep(-0.2, 0.15, z)
        .mul(fade(-1, 0, z.sub(hit.z)))
        .mul(step(0.1, hit.z)),
    )
  }
  const old = packed
    .sample(vec2(s.div(length), 0.5))
    .rgb.mul(smoothstep(-0.1, 0.1, s))
    .mul(fade(length - 0.1, length + 0.1, s))
  const fresh = track.mul(slide.oneMinus())
  track = tslMax(track, old.r)
  dent = tslMax(dent, old.g.mul(1.4))
  slide = tslMax(slide, old.b)

  // The history texture is one-dimensional. Apply its channels only inside
  // the ski bed and its raised edges, even when a skid widens the groove.
  const width = float(0.196)
    .add(old.r.mul(0.032))
    .add(dent.mul(0.092))
    .add(slide.mul(tslSin(s.mul(2.4)).mul(0.07).add(0.27)))
    .add(crust.sub(0.5).mul(0.052))
  const edge = d.sub(width)
  const bank = fade(0.012, dent.mul(0.08).add(0.084), tslAbs(edge.sub(0.036))).mul(track)
  const bed = fade(-0.044, 0.018, edge).mul(track)
  const grooves = fade(0.032, 0.085, tslAbs(d.sub(0.102))).mul(
    slide.mul(fresh.mul(0.7).oneMinus()).oneMinus(),
  )
  const groom = fade(0.011, 0.041, dx).mul(powder.oneMinus()).mul(bed.oneMinus())

  mat.colorNode = Fn(() => {
    const px = tslMax(dx, fwidth(p.y))
    const rotated = vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.x.mul(-0.6).add(p.y.mul(0.8)))
    const grit = valueNoise(rotated.mul(73))
    // Leave headroom for the brightest grains on the sun-facing takeoff.
    const shade = float(0.806)
      .add(soft.mul(0.12))
      .add(crust.mul(0.056))
      .add(
        grit
          .sub(0.5)
          .mul(0.16)
          .mul(fade(0.009, 0.046, px)),
      )
    const col = mix(vec3(0.9, 0.95, 0.985), vec3(0.76, 0.85, 0.96), powder)
      .mul(shade)
      .mul(mix(snow.z, float(1), bed.mul(0.7)))
      .toVar()

    // Count down to each takeoff in course coordinates, including the lip.
    let approach = float(lips[0]).sub(s)
    for (let i = 1; i < lips.length; i++) {
      const midpoint = (lips[i - 1] + lips[i]) / 2
      approach = select(s.lessThan(midpoint), approach, float(lips[i]).sub(s))
    }
    // The cut side and back reveal successive compacted layers. Bend the
    // seams through the same crust as the groomer and filter them at distance.
    const face = smoothstep(0.0, 0.65, approach.negate()).mul(fade(1.0, 2.6, approach.negate()))
    const shoulder = smoothstep(2.55, 3.04, d).mul(fade(3.9, 4.6, d))
    const cut = tslMax(face, shoulder).mul(fade(2.75, 4.65, d)).mul(fade(5, 14, tslAbs(approach)))
    // On a cut wall, plan-view grain stretches into vertical streaks.
    // Sample across the wall and up it in metres. A diagonal coordinate
    // wraps continuously from side to back without a hard projection seam.
    const rise = positionLocal.y
    const wall = vec2(p.x.add(s), rise)
    const wallPx = tslMax(fwidth(wall.x), fwidth(rise)).toVar()
    If(cut.greaterThan(0), () => {
      const folds = valueNoise(wall.mul(vec2(0.78, 1.45)))
      // Break up the existing ~30 cm layers with finer, rotated grain.
      const chips = valueNoise(vec2(wall.x.mul(12).sub(rise.mul(9)), wall.x.mul(9).add(rise.mul(12))))
      const layer = rise.mul(21).add(folds.mul(5)).add(chips.mul(0.72))
      const seam = smoothstep(0.55, 1, tslCos(layer)).mul(fade(0.04, 0.16, wallPx))
      const chipped = chips.sub(0.5).mul(fade(0.018, 0.06, wallPx))
      const iceFace = mix(vec3(0.48, 0.64, 0.83), vec3(0.9, 0.95, 1), folds)
        .mul(float(1).sub(seam.mul(0.19)).add(chipped.mul(0.32)))
      col.mulAssign(mix(vec3(1), iceFace, cut))
    })

    // Darken the sockets under the timing lights, including in diffuse
    // weather. Match both the start and finish as well as the three lips.
    const localGate = select(
      s.lessThan((gates[0] + lips[0]) / 2),
      s.sub(gates[0]),
      select(s.greaterThan((length + lips[lips.length - 1]) / 2), s.sub(length), approach),
    )
    const gateDistance = tslLength(vec2(d.sub(gateOffset), localGate))
    const socket = fade(0.04, 0.44, gateDistance)
    // Pigment collects in the troughs of the comb. Keep the painted lip
    // centred on the takeoff while loose crystals interrupt its edges.
    const tooth = crust.sub(0.5).mul(0.034).add(grit.sub(0.5).mul(0.018)).mul(near)
    // A vertical projection would drag the dye down both cut walls.
    // The groomed deck ends just outside the timing eyes. Break the
    // sidelines at the lip, then resume at the foot of the cut.
    const deck = fade(gateOffset, 2.55, d.add(tooth))
    const back = smoothstep(0, 0.16, approach.negate()).mul(fade(2.6, 3.2, approach.negate()))
    const side = fade(0.061, 0.098, tslAbs(d.sub(2.27)).add(tooth)).mul(back.oneMinus())
    const arrow = fade(0.22, 0.29, tslAbs(mod(approach.sub(d.mul(0.61)).add(0.9), 1.8).sub(0.9)))
      .mul(smoothstep(2.3, 3, approach))
      .mul(fade(9, 10, approach))
      .mul(smoothstep(0.78, 1, d))
      .mul(fade(1.85, 2, d))
    const stripe = fade(0.12, 0.18, tslAbs(approach).add(tooth)).mul(deck)
    col.assign(mix(col, vec3(0.023, 0.23, 0.71), tslMax(side, arrow).mul(crust.mul(0.21).add(0.66))))
    col.assign(mix(col, vec3(0.97, 0.045, 0.014), stripe.mul(crust.mul(0.2).add(0.8))))
    If(tslAbs(s.sub(length)).lessThan(0.8).and(d.lessThan(2.3)), () => {
      const checker = mod(floor(p.x.mul(2.5)).add(floor(s.sub(length).mul(2.5))), 2)
      col.mulAssign(checker.mul(0.75).add(0.25))
    })

    const contact = tslMax(0, tslLength(vec2(p.x.mul(2.2), s.sub(skier.x).mul(0.72))).oneMinus())
    const packedShade = float(0.087)
      .add(old.r.mul(0.045))
      .add(grooves.mul(0.105))
      .add(dent.mul(0.13))
      .add(slide.mul(0.16))
    col.mulAssign(exp(skier.y.mul(-4)).mul(0.55).mul(contact).oneMinus().sub(bed.mul(packedShade)))
    col.addAssign(
      vec3(0.14, 0.17, 0.19)
        .mul(bank)
        .mul(crust.add(0.38).add(dent.mul(0.5))),
    )
    const crystals = smoothstep(0.84, 1, grit).mul(near).mul(groom).mul(crust)
    col.addAssign(crystals.mul(vec3(0.21, 0.23, 0.29)))
    col.mulAssign(socket.mul(socket).mul(0.42).oneMinus())
    return col.mul(
      groom
        .mul(
          tslCos(comb)
            .mul(0.062)
            .add(tslCos(comb.mul(2)).mul(0.019)),
        )
        .add(1),
    )
  })()

  // Tilt the geometric slope along world X in view space. Packed grooves
  // catch the floodlights while loose banks stay soft.
  const flank = groom
    .mul(tslSin(comb))
    .mul(0.22)
    .add(
      sign(p.x)
        .mul(bank)
        .mul(sign(edge.sub(0.036)))
        .mul(0.31),
    )
  // Reuse the analytic derivatives of the crust already used for albedo.
  // Powder catches broken grazing highlights. The packed bed stays smooth.
  const relief = near.mul(powder.mul(0.085).add(0.032)).mul(bed.mul(0.75).oneMinus())
  const ice = snow.xy.mul(powder.mul(0.4).add(0.5)).mul(bed.mul(0.7).oneMinus())
  mat.normalNode = normalize(
    normalViewGeometry
      .add(cameraViewMatrix.element(0).xyz.mul(flank.sub(grain.y.mul(relief)).sub(ice.x)))
      .add(cameraViewMatrix.element(2).xyz.mul(grain.z.mul(relief).mul(0.6).add(ice.y))),
  )
  const polish = powder
    .oneMinus()
    .mul(0.23)
    .add(bed.mul(grooves.mul(0.23).add(0.35).add(dent.mul(0.18))))
    .sub(bank.mul(0.4))
    .saturate()
  mat.shininessNode = polish.mul(65).add(9)
  mat.specularNode = vec3(polish.mul(0.017).add(0.008))
  return snowSparkle(mat, tier, bed.mul(0.75).oneMinus())
}

export function piste(scene, history, effects, tier = 1) {
  const xs = [
    -145, -100, -70, -53, -42, -33, -26, -20, -16, -13, -11, -10, -9, -8, -7, -6, -5, -4, -3.5, -3, -2.75, -2,
    0, 2, 2.75, 3, 3.5, 4, 5, 6, 7, 10, 16, 26, 42, 70, 100, 145,
  ]
  const pos = [],
    idx = []
  function spacing(s) {
    if (s < -35 || s >= length + 35) return 5
    return lips.some((l) => abs(l - s) <= 25) ? 0.25 : 0.5
  }
  for (let s = -150; s <= length + 150; s += spacing(s)) {
    for (const x of xs) {
      const i = pos.length / 3,
        j = i - xs.length
      pos.push(x, snowLevel(x, s), -s)
      if (x !== xs[0] && j > 0) idx.push(j - 1, j, i, j - 1, i, i - 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const packed = new T.DataTexture(history.data, history.data.length / 4, 1)
  packed.minFilter = packed.magFilter = T.LinearFilter
  const track = uniform(new T.Vector2())
  const landings = lips.map(() => uniform(new T.Vector3()))
  const mat = pisteMaterial(texture(packed), track, landings, tier)
  // Scale by the finished albedo so the paint and packed grooves stay
  // readable even inside a pool of amber light.
  effects?.apply(mat, 0.58, diffuseColor.rgb)
  const mesh = new T.Mesh(g, mat)
  mesh.receiveShadow = true
  scene.add(mesh)
  return (r) => {
    if (history.dirty) {
      packed.needsUpdate = true
      history.dirty = false
    }
    track.value.set(r.s, r.air)
    for (let i = 0; i < landings.length; i++) {
      const hit = r.landings[i]
      if (hit) landings[i].value.set(hit.s, landingLoad(hit), hit.skid)
      else landings[i].value.set(length + 100, 0, 0)
    }
  }
}

function flagMap() {
  return raceFabric((ctx) => {
    for (const [color, w] of [
      ['#d71933', 440],
      ['#fff', 80],
      ['#002457', 40],
    ]) {
      ctx.fillStyle = color
      ctx.fillRect(160 - w / 2, 0, w, 320)
      ctx.fillRect(0, 160 - w / 2, 440, w)
    }
  })
}

function park(scene, mobile, evening, boughs, tier, reduced) {
  const random = rng(116)
  const flow = windDirection(PARK_WIND)
  const { fir, leaves, depth, trunk, distantTrunk, wood, time } = forestKit(mobile, {}, undefined, PARK_WIND)
  const close = fir(false, mobile),
    far = fir(false, true)
  const box = new T.BoxGeometry(),
    post = new T.CylinderGeometry(0.5, 0.5, 1, 10)
  const paint = new T.MeshPhongNodeMaterial({ specular: 0x252525, shininess: 36 })
  const steel = new T.MeshPhongNodeMaterial({ specular: 0x333943 })
  const finish = texture(calderaMap('steel'), uv().mul(vec2(1, 1.8)))
  steel.colorNode = vec3(finish.a.sub(0.5).mul(0.94).add(1))
  steel.shininessNode = finish.b.oneMinus().pow2().mul(96).add(9)
  // Only the padded fence is woven. Keep the snow caps, reflectors and
  // floodlights in the box batch with their own smooth response.
  const padding = attribute('padding', 'float')
  const fabric = texture(calderaMap('linen'), uv().mul(vec2(1.6, 0.31)))
  paint.colorNode = vec3(fabric.a.sub(0.5).mul(padding).mul(1.4).add(1))
  paint.normalNode = normalMap(vec3(fabric.rg, 1), vec2(padding.mul(0.42)))
  paint.shininessNode = mix(float(36), fabric.b.oneMinus().mul(42), padding)
  const temp = new T.Object3D(),
    groups = new Map()
  function add(g, color, x, y, s, w, h, d, rx = 0, ry = 0, padded = 0) {
    temp.position.set(x, y, -s)
    temp.scale.set(w, h, d)
    temp.rotation.set(rx, ry, 0)
    temp.updateMatrix()
    const key = g.id + '-' + Math.floor(s / 36)
    if (!groups.has(key)) groups.set(key, { g, items: [] })
    groups.get(key).items.push([temp.matrix.clone(), new T.Color(color), padded])
  }
  for (let i = 0; i < 840; i++) {
    const s = random() * (length + 100) - 50
    const x = i < 630 ? -9 - random() ** 1.5 * 85 : 11 + random() ** 1.5 * 32
    if (abs(x) < 21 && cos(0.144 * s - 0.93) > 0.02) continue
    const distant = x < -26 || x > 0
    const h = modelTreeHeight(random, distant ? MODEL_TREE_FAR : MODEL_TREE_NEAR)
    const y = snowLevel(x, s) - 0.55
    const w = h * (0.63 + random() * 0.28)
    add(distant ? far : close, white, x, y, s, w, h, w, 0, random() * 6)
    add(distant ? distantTrunk : trunk, white, x, y, s, h, h, h)
    // Choose a few near, camera-facing branches once. Keep shed powder
    // deterministic and sparse, even where several ranks of trees overlap.
    if (!mobile && x > -16 && x < 0 && boughs.every((b) => abs(b.s - s) > 14)) {
      boughs.push({ x: x + w * 0.15, y: y + h * 0.51, s, phase: gustPhase(flow, x, s) })
    }
  }
  const cloth = [],
    map = flagMap()
  for (const s of gates) {
    const x = -gateOffset,
      y = height(s)
    add(post, navy, x, y + 1.67, s, 0.062, 3.6, 0.062)
    add(post, red, x, y + 0.48, s, 0.16, 1.25, 0.16)
    add(post, white, x, y + 0.83, s, 0.165, 0.11, 0.165)
    add(post, red, x, y + 3.5, s, 0.105, 0.13, 0.105)
    cloth.push(flutter(scene, x, y + 2.94, s, 1.33, 0.97, { map, wind: PARK_WIND }))
  }
  // Course fencing in short panels, with contrasting end markers.
  for (let s = -12; s <= length + 12; s += 3) {
    if (lips.some((l) => s >= l - 21 && s < l + 24)) continue
    const x = -4.2,
      y = snowLevel(x, s),
      dy = snowLevel(x, s + 3) - y
    const a = Math.atan2(dy, 3),
      span = Math.hypot(dy, 3)
    add(post, navy, x, y + 0.43, s, 0.079, 1.3, 0.079)
    add(post, red, x, y + 1.06, s, 0.089, 0.15, 0.089)
    add(box, s % 12 === 0 ? red : navy, x, y + dy / 2 + 0.53, s + 1.5, 0.072, 0.59, span, a, 0, 1)
    // Wind-cut powder on the padded barrier. Follow the panel slope and
    // keep the cap, tie-downs and reflectors in the existing box batch.
    const cuts = mobile ? 1 : 5
    for (let i = 0; i < cuts; i++) {
      const u = (i + 0.5) / cuts
      const depth = 0.045 + 0.064 * edgeWear(s / 3, i)
      add(
        box, white, x, y + dy * u + 0.81 + depth / 2, s + 3 * u,
        0.104 + depth * 0.54, depth, span / cuts, a,
      )
    }
    if (!mobile) {
      add(box, 0x26394e, x, y + 0.53, s, 0.097, 0.61, 0.085, a)
      add(box, 0xffc159, x + 0.052, y + 0.69, s, 0.02, 0.065, 0.12, a)
    }
    for (let k = 0; k < 3; k++)
      add(
        box,
        white,
        x + 0.045,
        y + dy / 2 + 0.53 + (k - 1) * 0.074,
        s + 1.5 + (k - 1) * 0.25,
        0.02,
        0.39,
        0.1,
        a - 0.49,
      )
  }
  const sources = timingLights(scene, add, post)
  const illuminate = evening && floodlights(scene, snowLevel, add, box, post, mobile, sources)
  // Keep the low spindrift beyond the riding line. The side camera sees
  // a wisp climbing the approach and a deeper veil below each knuckle.
  const mist = [
    [-3.3, -1, 8, 1.4, 0.41, true],
    [-4, length - 4, 14, 2, 0.49, true],
  ]
  for (const [i, s] of lips.entries()) {
    mist.push([-3.2, s - 6, 10, 1.45, 0.48, true], [-3.3, s + 2, 8, 2.25, 0.65, true])
    mist.push([-6, s + 14, 16, 2.6, 0.52, true], [-3.5, stands[i] + 9, 12, 1.2, 0.39, true])
  }
  const crossing = lips[1] + 12
  const effects = courseLighting(scene, {
    wind: PARK_WIND,
    sources,
    mist,
    height: snowLevel,
    reduced,
    mobile,
    tier,
    evening,
    tint: 0xffc57b,
    strength: evening ? 0.7 : 0.5,
    birds: { x: -14, s: crossing, y: height(crossing) + 6, spread: 6, count: 5 },
  })
  effects.apply(paint, 0.48, diffuseColor.rgb)
  effects.apply(steel, 0.48, diffuseColor.rgb)
  for (const { g, items } of groups.values()) {
    const trees = g === close || g === far
    const material = trees ? leaves : g === box ? paint : g === post ? steel : wood
    const mesh = new T.InstancedMesh(g === box ? g.clone() : g, material, items.length)
    if (g === box) {
      const mask = Float32Array.from(items, (item) => item[2])
      mesh.geometry.setAttribute('padding', new T.InstancedBufferAttribute(mask, 1))
    }
    items.forEach(([m, c], i) => {
      mesh.setMatrixAt(i, m)
      if (g === box || g === post) mesh.setColorAt(i, c)
    })
    if (trees) mesh.customDepthMaterial = depth
    mesh.castShadow = mesh.receiveShadow = g !== far && g !== distantTrunk
    scene.add(mesh)
  }
  function wave(t, s) {
    if (illuminate) illuminate(s)
    time.value = t
    for (const update of cloth) update(t)
  }
  return { wave, effects }
}

// Swing both halves of each arm about the same shoulder anchor in the
// skier's local frame. The rig restores its bind pose at the next tick.
function gestures({ parts, joints }) {
  const swing = new T.Quaternion(),
    rotation = new T.Euler(),
    anchor = new T.Vector3(),
    handAxis = new T.Vector3(),
    kneeAxis = new T.Vector3(),
    identity = new T.Quaternion()
  function rotatePart(part) {
    part.position.sub(anchor).applyQuaternion(swing).add(anchor)
    part.quaternion.premultiply(swing)
  }
  return (air, tuck, fall, time, r, still) => {
    // The hands trail the pop, then follow the knees into compression.
    // Use the simulated touchdown time so a backwards seek repeats it.
    const landing = r.landings.at(-1)
    const age = time - (landing?.time ?? 0)
    const rebound =
      !air && landing && age < 1 ? landingLoad(landing) * sin(age * 18) * Math.exp(-6.4 * age) * 0.66 : 0
    // Fold from the hips, then aim each mitten at its own knee. Transform
    // the existing rigid pieces together so their elbow seams stay closed.
    const grab = air * ease(r.grab, 0, 1)
    if (grab) {
      anchor.copy(joints.hipL.position).applyQuaternion(parts.torso.quaternion).add(parts.torso.position)
      swing.setFromEuler(rotation.set(-1.58 * grab, 0, 0))
      rotatePart(parts.torso)
      rotatePart(parts.head)
      for (const side of ['L', 'R']) {
        rotatePart(parts['arm' + side])
        rotatePart(parts['forearm' + side])
      }
    }
    const flick = r.pop && r.flight < 0.38 ? 0.32 * sin((Math.PI * r.flight) / 0.38) : 0
    for (const side of ['L', 'R']) {
      const dir = side === 'L' ? -1 : 1
      const reach = air * (0.96 - 0.68 * tuck) + fall * 1.25
      const sweep = reach * (0.59 + dir * 0.61 + 0.31 * sin(time * 5 + dir))
      anchor
        .copy(joints['shoulder' + side].position)
        .applyQuaternion(parts.torso.quaternion)
        .add(parts.torso.position)
      swing.setFromEuler(rotation.set(sweep, 0, dir * reach))
      const upper = parts['arm' + side]
      const hand = parts['forearm' + side]
      rotatePart(upper)
      rotatePart(hand)
      if (grab) {
        const shin = parts['shin' + side]
        handAxis.copy(joints['wrist' + side].position).applyQuaternion(hand.quaternion).add(hand.position).sub(anchor)
        kneeAxis.copy(joints['knee' + side].position).applyQuaternion(shin.quaternion).add(shin.position).sub(anchor)
        kneeAxis.x += dir * 0.09
        swing.setFromUnitVectors(handAxis.normalize(), kneeAxis.normalize()).slerp(identity, 1 - grab)
        rotatePart(upper)
        rotatePart(hand)
      }
      if (still) continue
      const curl = (1 - grab) * (rebound + flick + air * (0.38 * tuck + dir * 0.19 * r.spinRate))
      if (!curl) continue
      anchor
        .copy(joints['elbow' + side].position)
        .applyQuaternion(upper.quaternion)
        .add(upper.position)
      swing.setFromEuler(rotation.set(curl, 0, 0))
      rotatePart(hand)
    }
  }
}

// Bend only the park rider's copy. The other modes share the original
// Blender meshes. Keep the bindings flat and lift the tail ~half a nose.
function twinTips(ski, evening) {
  if (ski.userData.twinTips) return
  ski.userData.twinTips = true
  ski.traverse((mesh) => {
    if (!mesh.isMesh) return
    const { material } = mesh
    if (material.name === 'Lacquer' && material.map && !material.colorNode) {
      // A side-on park camera sees the print across only a few pixels.
      // Keep anisotropic filtering but favour a finer mip of the ink.
      material.colorNode = texture(material.map).bias(-0.55).rgb.mul(uniform(material.color))
      // Cut bright grazing glare in daylight. In the floodlit park that
      // reflection separates the curved tips from the dark blue valley.
      if (!evening) {
        const facing = tslAbs(dot(normalView, positionViewDirection))
        const varnish = smoothstep(0.08, 0.58, facing).mul(0.78).add(0.22)
        material.emissiveNode = material.emissiveNode.mul(varnish)
      }
    }
    const geometry = (mesh.geometry = mesh.geometry.clone())
    const { position, normal } = geometry.attributes
    const n = new T.Vector3()
    for (let i = 0; i < position.count; i++) {
      const d = position.getZ(i) - 0.76
      if (d <= 0) continue
      position.setY(i, position.getY(i) + 1.18 * d * d)
      n.fromBufferAttribute(normal, i)
      n.z -= 2.36 * d * n.y
      n.normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
    geometry.computeBoundingSphere()
    geometry.computeBoundingBox()
  })
}

export async function makeView(canvas, history = pisteHistory()) {
  const finishes = calderaReady('snow', 'basalt', 'linen', 'steel')
  const mobile = isCompactView({
    coarse: matchMedia('(pointer:coarse)').matches,
    width: innerWidth,
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const params = new URLSearchParams(location.search)
  const tier = compactTierIndex({
    requested: params.get('grafikk'),
    stored: storage.getItem('graphics'),
    mobile,
  })
  canvas.dataset.graphicsTier = tiers[tier]
  // Renderer, timestamps, frame budget, viewport and shadow policy: the shared render host.
  const host = await createRenderHost(canvas, {
    tier,
    mobile,
    antialias: tier === 0,
    powerPreference: 'high-performance',
  })
  const { renderer } = host
  const cam = new T.PerspectiveCamera(43, 1, 0.07, 5700)
  const scene = new T.Scene()
  host.shadows(scene)
  const skyName = resolveWeatherName(params, storage.getItem('light'))
  const evening = skyName === 'natt' || skyName === 'blaatime'
  const preset = skyPreset(skyName)
  const { light, power, ambient, bounce, fill, haze, density } = preset
  scene.fog = new T.FogExp2(haze, Math.max(0.018, density))
  // Rotate the light with the park so the disc, shadows and atmosphere agree.
  const yaw = 1.66
  const { uniforms } = makeSky(renderer, {
    night: skyName === 'natt',
    preset,
    direction: evening ? null : new T.Vector3(0.76, 0.52, -0.36),
    yaw,
  })
  uniforms.quality.value = tier
  const sky = horizon(scene, mobile || tier === 0, uniforms, false, true)
  const lens = compactLens(renderer, tier, sky, 'park')
  sky.rotation.y = yaw
  // Sky dome stays hidden in the depth-bearing scene (Metal LOM-29). Park
  // composites the same depthless capture as vannsklie.
  const atmosphere = makeAtmospherePass()
  uniforms.toySky.capture()
  const sun = new T.DirectionalLight(light, power)
  sun.castShadow = !evening || tier === 2
  sun.shadow.mapSize.setScalar(mobile || tier === 0 ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 90 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.021
  applySolarPenumbra(sun, { tier, occluderDistance: 11 })
  const hemi = new T.HemisphereLight(ambient, bounce, evening ? fill + 0.44 : fill)
  balanceSunSky({ sun, hemi }, { evening })
  scene.add(sun, sun.target, hemi)
  const direction = uniforms.daylight.value
  const boughs = []
  const flakes = snowfall(scene, { snow: preset.snow, mobile, tier, reduced, wind: PARK_WIND })
  const { wave, effects } = park(scene, mobile || tier === 0, evening, boughs, tier, reduced)
  const track = piste(scene, history, effects, tier)
  await finishes
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) {
      lens.dispose()
      effects.dispose()
      flakes?.dispose()
    }
  })
  const cheer = spectators(scene, mobile || tier === 0, snowLevel)
  const spray = powder(scene, mobile || tier === 0, evening, boughs, uniforms.daylight)
  const rider = createJumper(uniforms, { obstacles: [] })
  let outfitChanged = true
  window.addEventListener('wardrobechange', () => {
    outfitChanged = true
  })
  window.addEventListener('storage', () => {
    outfitChanged = true
  })
  const stretch = gestures(rider)
  const pivot = new T.Group()
  rider.root.position.set(0, -0.81, 0.32)
  pivot.add(rider.root)
  scene.add(pivot)
  const contacts = [
    new T.Vector3(0, 0.1, 1.06),
    new T.Vector3(0, 0.005, 0.76),
    new T.Vector3(0, 0.03, -1.26),
    new T.Vector3(0, 0.19, -1.59),
    new T.Vector3(0, 1.53, -0.97),
    new T.Vector3(0, 1.24, -1.19),
  ]
  const offset = new T.Vector3()
  const blow = still()
  const target = new T.Vector3()
  // Scale the drawing buffer by frame rate; stills and replays stay sharp.
  host.viewport(cam)
  // Build effect pipelines behind the loading state (src/gpu/prewarm.js).
  draw.prewarm = (draws) => host.prewarm([scene], draws)
  draw.host = host
  return draw
  function draw(r, time, phase, photo, camera) {
    if (outfitChanged && (phase === 'ready' || (phase === 'run' && !r.tick))) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      twinTips(rider.parts.ski, evening)
      rider.setColor(color)
      effects.rider(rider.root)
      outfitChanged = false
    }
    // The ready screen draws at 25 Hz on purpose: not a GPU measure.
    host.frame(phase, { locked: !!photo || phase === 'replay', idle: phase === 'ready' })
    const { s, y, air, pitch, yaw, crash } = r
    const t = phase === 'ready' ? time : r.tick / HZ
    const touch = (r.tick - r.landedAt) / HZ
    const shock = compression(r)
    const soar = ease(air, 0, 0.96)
    const tumble = ease(crash, 0, 0.23) * ease(touch, 0, 0.08)
    const tuck = min(1, abs(r.flipRate) * 0.85 + abs(r.spinRate) * 0.31)
    // Load the boots in the curvature leading up to each takeoff, then
    // unload at the lip. Preserve full control of the rotation in the air.
    const toLip = lips[r.results.length] - s
    const preload = !air && toLip > 0 ? ease(toLip, 0, 2.2) * (1 - ease(toLip, 4, 10)) : 0
    // Look over one shoulder when running switch. In a fast spin, lead
    // the rotation instead, then pick up the runout as it slows down.
    const turn = lerp(0.56 * (1 - cos(yaw)), 0.51 * r.spinRate, ease(abs(r.spinRate), 0, 1) * soar)
    const landing = !reduced.matches && (air || touch < 0.4 || turn)
      ? landingMotion(air, slope(s) * r.v - r.vy, touch, 1, turn)
      : null
    const load = min(1, shock + 0.65 * preload)
    const stroke = max(soar * r.grab, landing ? min(1, load + landing.knees + 0.25 * tuck * soar) : load)
    let flex = load
    if (landing && air) flex = takeoffFlex(r.flight, r.pop ? 1 : 0.65)
    else if (landing && touch < 0.4) flex = landingFlex(landingLoad(r.landings.at(-1)), touch, load)
    const loose = reduced.matches || air || crash || phase !== 'run' ? 0 : rattle(t, r.v).body
    rider.pose(soar * 0.24 * sin(yaw) + loose, soar * tuck, t, load, stroke, flex, stroke ** 0.75, landing)
    stretch(soar, tuck, tumble + shock * 0.32, t, r, reduced.matches)
    pivot.rotation.set(pitch, yaw, 0.67 * tumble * sin(crash * 7), 'XYZ')
    // Centre the somersault at the hips, with exact ski contact at rest.
    const grade = air
      ? lerp(r.launchTilt, Math.atan(slope(length)), ease(r.flight, 0, 1.25))
      : Math.atan(slope(s))
    uniforms.toySky.snowNormal.value.set(0, cos(grade), sin(grade))
    // Keep the boots over the simulated contact point in either direction.
    const stance = 0.32 * lerp(cos(yaw), 1, soar)
    pivot.position.set(
      0,
      y + 0.81 * cos(grade) + stance * sin(grade),
      -s + 0.81 * sin(grade) - stance * cos(grade),
    )
    // A missed landing can put the helmet or either end of the board
    // below the boots. Roll across those contacts instead of burying them.
    if (air < 1.6) {
      let rise = 0
      for (const p of contacts) {
        offset.copy(p).add(rider.root.position).applyQuaternion(pivot.quaternion).add(pivot.position)
        rise = max(rise, height(-offset.z) - offset.y)
      }
      pivot.position.y += rise
    }
    rider.snowContact(r, r.tick / HZ, snowLevel, shock)
    track(r)
    effects.update(t, s)
    flakes?.update(t)
    wave(reduced.matches ? 0 : t, s)
    cheer(r, touch, reduced.matches)
    spray(r, canvas.height, reduced.matches ? 0 : t)
    if (camera) positionReplay(cam, target, r, camera, shock, reduced.matches)
    else {
      const start = 1 - ease(s, 0, 20)
      const portrait = 1 - ease(cam.aspect, 0.5, 1.25)
      const flying = ease(air, 0, 7)
      const distance = max(4.65 / cam.aspect, lerp(8.35, 10.55, portrait) - start * 2.4 + flying * 0.97)
      const lead = lerp(2.15, 0.56, portrait) * (1 - 0.66 * start - 0.52 * flying)
      const angle = 0.29 + 0.47 * start - 0.07 * flying
      const approach = landing?.camera ?? 0
      target.set(
        0,
        y + 1.17 - 0.57 * flying - 0.14 * start - 0.47 * approach,
        -s - lead - lerp(0.77, 0.14, portrait) * approach,
      )
      cam.position.set(
        distance * cos(angle),
        y + 2.28 - 0.47 * flying - 0.72 * start,
        target.z - distance * sin(angle),
      )
      // A missed landing drops the lens to the snow beside the tumbling skier.
      const fallen = reduced.matches || photo || !crash ? 0 : ease(touch, 0, 0.16) * ease(crash, 0, 0.6)
      if (fallen) {
        const near = 1 - 0.3 * fallen
        cam.position.x *= near
        cam.position.z = target.z + (cam.position.z - target.z) * near
        cam.position.y = max(height(-cam.position.z) + 0.6, cam.position.y - 1.25 * fallen)
        target.y -= 0.35 * fallen
        target.z += lead * 0.6 * fallen
      } else if (!reduced.matches && !crash) cam.position.y += shock * 0.08 * sin(42 * touch)
      if (photo) {
        target.copy(pivot.position)
        const d = max(5.2, 3.55 / cam.aspect) / photo.zoom
        const arc = photo.azimuth + angle
        const range = cos(photo.elevation) * d
        cam.position.set(range * cos(arc), target.y + d * sin(photo.elevation), target.z - range * sin(arc))
        cam.position.y = max(cam.position.y, height(-cam.position.z) + 0.35)
      }
      cam.fov = cam.aspect < 0.8 ? 54 : 43
      cam.updateProjectionMatrix()
      cam.lookAt(target)
      if (fallen) {
        cam.rotateZ(0.09 * fallen)
        applyKnock(cam, knock(blow, 'snow', touch, 0.5 + 0.5 * min(1, shock * 1.5)))
      }
    }
    sky.position.copy(cam.position)
    sky.position.z += 0.33 * s
    sky.userData.seconds.value = t
    sun.target.position.set(0, height(s), -s)
    sun.position.copy(sun.target.position).addScaledVector(direction, 45)
    atmosphere.capture(renderer, scene, cam)
    atmosphere.aimSun(cam, uniforms.solar.value, uniforms.night.value, uniforms.weather.value.x)
    // Seen from the side, the next lip lies only a little deeper than the rider.
    const route = phase === 'run' && !photo && !crash ? 9 : 0
    // The park's metre-scale simulation photographs a 1:12.5 miniature.
    // Preserve the deliberate close-up aperture of the photo and replay cameras.
    let aperture = photo ? 0.024 : 0.019
    if (tier && !photo && !camera && (phase === 'run' || phase === 'ready')) {
      const back = offset.set(0, 0, 1).applyQuaternion(cam.quaternion)
      const focusMm = (back.dot(cam.position) - back.dot(pivot.position)) * METRE * 1000
      aperture = thinLensAperture(cam.fov, focusMm, 4)
    }
    lens.draw(cam, pivot.position, aperture, (frame) => {
      renderer.setRenderTarget(frame)
      atmosphere.blit(renderer, { focus: !!frame })
      const prevAutoClear = renderer.autoClear
      try {
        renderer.autoClear = false
        renderer.render(scene, cam)
      } finally {
        renderer.autoClear = prevAutoClear
      }
    }, route)
  }
}
