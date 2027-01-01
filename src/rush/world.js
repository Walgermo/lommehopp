import * as T from 'three/webgpu'
import { releaseSkyDomes } from '../gpu/atmosphere-pass.js'
import {
  Fn,
  Discard,
  If,
  vec4,
  property,
  uniform,
  texture,
  fract,
  sin,
  cos,
  fwidth,
  mod,
  select,
  float,
  vec2,
  vec3,
  varying,
  positionLocal,
  normalWorld,
  normalMap,
  vertexColor,
  diffuseColor,
  cameraPosition,
  mix,
  max,
  min,
  abs,
  clamp,
  smoothstep,
  dFdx,
  dFdy,
  length,
  normalize,
  pow,
  dot,
  exp,
} from 'three/tsl'
import { horizon } from '../alpine.js'
import { makeSky } from '../sky.js'
import { createPicnic } from './picnic.js'
import { createClementines } from './clementines.js'
import { duration, pyramid, rollFruit, settleTicks } from './spill.js'
import { seatChalets } from './chalets.js'
import { populate } from './world-props.js'
import { snowBed, closeSnow, fruitTracks } from './snow-bed.js'
import { fb, fb3, valueNoise, valueNoiseD } from '../gpu/noise.js'
import { applySolarPenumbra, balanceSunSky } from '../gpu/architectural-light.js'
import { snowWindGradient, snowClumps, snowGlitter, snowBankLight } from '../gpu/snow-surface.js'
import { terrainNormalView } from '../gpu/terrain-normal.js'
import { calderaMap } from '../gpu/caldera.js'
import { skyReflectionUV } from '../toy-reflection.js'
import { ETA_AIR, ETA_ICE, fresnelDielectric, specularGGX } from '../gpu/optics.js'
import { snowfall } from '../gi/snowfall.js'
import { raceForecast } from './forecast.js'
import { gallerySky } from './gallery-sky.js'
import { SnowLightingModel, useLightingModel } from '../gpu/surface-lighting.js'
import { courseLighting } from '../gi/course-light.js'

const light = new T.Vector3(-0.84, 0.48, -0.62).normalize()
const ICE_F0 = ((ETA_ICE - ETA_AIR) / (ETA_ICE + ETA_AIR)) ** 2

function mountainLight(root, course, mobile, tier, reduced) {
  const sources = [], blockers = [], mist = []
  for (const g of course.glades) {
    // Each trio of adjacent bulbs contributes one pool. The strings have
    // their own animated halos, so only bake their spill onto wood and ice.
    for (let s = g.entry; s <= g.exit; s += 8) {
      for (const side of [-1, 1]) {
        for (const u of [0.25, 0.75]) {
          sources.push([g.x + side * u * g.halfWidth, s, g.covered ? 0.32 : 0.19, 1.1])
        }
        const post = g.x + side * g.halfWidth
        if (g.covered) blockers.push([post, s, 0.63, 0.63])
      }
    }
    mist.push(
      [g.x + g.side * 7, g.entry - 9, 11, 1.35, 0.65],
      [g.x - g.side * 6, g.exit + 5, 9, 1.15, 0.53],
    )
  }
  // Only the chalets flanking the racing line have windows close enough
  // to light the trail. Follow the seeded bend, including mirrored hills.
  for (const obstacle of course.obstacles) {
    const { type, x, s, r } = obstacle
    if (type !== 'cabin' || Math.abs(x - course.line(s)) > 17) continue
    const inward = Math.sign(course.line(s) - x)
    const pane = x + inward * (r + 0.125)
    const y = course.roof(obstacle, s + r) - 1.4
    blockers.push([x, s, r * 2, r * 2])
    for (const side of [-1, 1]) sources.push([pane, s + side * 0.42 * r, 1.18, 1.95, y])
  }
  // Vapour follows the ragged edge of the ice, leaving the centre dock
  // clear. The fjord bed is under water, so use the free surface here.
  for (const x of [-45, -18, 21, 54]) mist.push([x, course.iceEdge(x) + 4, 23, 2.2, 0.82])
  return courseLighting(root, {
    sources, blockers, mist, mobile, tier, reduced,
    height: (x, s) => s > course.length ? 0 : course.height(x, s),
    birds: { x: -3.5, s: course.iceEdge(-15) + 5, y: 3.2, spread: 10, count: 7 },
    tint: 0xffb460,
  })
}

// Both strips and the moving subdivision sample paint in the same world coordinates.
function paintCourse(albedo, p, mark, marked, glades, crust, grit, footprint, glaze, cover) {
  const s = p.y.negate()
  const fade = float(0.66).add(crust.mul(0.24)).add(grit.mul(0.1))
  const dye = (colour, mask) => {
    albedo.assign(mix(albedo, colour, mask))
    glaze.mulAssign(mask.oneMinus())
  }

  If(abs(s).lessThan(3).and(abs(p.x).lessThan(22)), () => {
    const lane = abs(fract(p.x.mul(0.5).add(0.5)).sub(0.5)).mul(2)
    const stripe = float(1).sub(smoothstep(0.065, 0.11, abs(s.sub(1.6))))
    const dash = float(1).sub(smoothstep(0.035, 0.065, abs(s.sub(1.24))))
    const slot = smoothstep(0.92, 0.97, lane).mul(smoothstep(-1.4, -1.1, s)).mul(float(1).sub(smoothstep(0.8, 0.9, s)))
    dye(vec3(0.04, 0.18, 0.48), max(slot, dash).mul(crust.mul(0.25).add(0.43)))
    dye(vec3(0.94, 0.06, 0.018), stripe.mul(crust.mul(0.25).add(0.62)))
  })

  // Cyan guides lead from the main line into each sheltered shortcut.
  const fork = select(s.lessThan(400), glades[0], glades[1])
  const station = s.sub(fork.w)
  const wear = crust.sub(0.5).mul(0.12).add(grit.sub(0.5).mul(0.13))
  If(s.greaterThan(fork.y).and(station.lessThan(24)), () => {
    const bend = smoothstep(fork.y, fork.w.sub(8), s)
    const across = abs(p.x.sub(mix(fork.x, fork.z, bend)))
    const dash = abs(mod(station.add(across.mul(0.7)).add(wear).add(4), 8).sub(4))
    const arrow = float(1).sub(smoothstep(0.39, 0.62, dash)).mul(float(1).sub(smoothstep(1.5, 1.8, across)))
    const edge = float(1).sub(smoothstep(0.08, 0.27, abs(across.sub(3.85).add(wear))))
    const mask = max(arrow, edge.mul(bend).mul(0.72)).mul(smoothstep(0.02, 0.24, bend))
    dye(vec3(0.001, 0.43, 0.46), mask.mul(crust.mul(0.3).add(0.67)))
  })

  // Mark the speed gates in yellow and warn of moving obstacles in red.
  // marked fades to zero outside the padded band, safely beyond the dye.
  If(marked.greaterThan(0.9999).and(abs(s.sub(mark.y)).lessThan(16)), () => {
    const x = abs(p.x.sub(mark.x))
    const y = s.sub(mark.y).add(wear)
    const w = mark.z
    If(mark.w.lessThan(1.5), () => {
      If(x.lessThan(w).and(y.lessThan(0.4)).and(y.greaterThan(-13)), () => {
        const line = abs(mod(y.add(x.mul(0.65)).add(2), 4).sub(2))
        const arrow = float(1).sub(smoothstep(0.58, 0.72, line)).mul(float(1).sub(smoothstep(w.sub(0.9), w.sub(0.6), x)))
        const edge = smoothstep(w.sub(0.24), w.sub(0.15), x)
        dye(vec3(1, 0.49, 0.004), max(arrow, edge.mul(0.45)).mul(fade))
      })
    }).Else(() => {
      If(x.lessThan(w.add(3.6)), () => {
        const d = select(mark.w.lessThan(2.5), abs(length(vec2(x, y)).sub(w)), abs(y))
        dye(vec3(0.88, 0.044, 0.008), float(1).sub(smoothstep(0.1, 0.18, d)).mul(fade))
      })
    })
  })

  // Boards visible beneath the covered shortcut's ice.
  const across = abs(p.x.sub(glades[1].z))
  const along = s.sub(glades[1].w)
  If(cover.greaterThan(0), () => {
    const seam = float(1).sub(smoothstep(0.015, footprint.add(0.052), abs(fract(along.mul(0.5).add(0.5)).sub(0.5))))
    const grain = valueNoise(p.mul(vec2(0.61, 13)))
    const plank = vec3(0.39, 0.212, 0.109).mul(grain.mul(0.23).add(crust.mul(0.23)).add(0.71).sub(seam.mul(0.64)))
    dye(plank, cover.mul(smoothstep(3, 4, across).mul(0.29).add(0.5)))
  })
}

// The tiller leaves shallow ribs on packed snow. World coordinates keep
// the comb continuous where the moving track mesh meets the fixed slope.
// Fade before the grooves get narrower than two pixels, even on oblique turns.
const COMB_FREQUENCY = 5
const COMB_SLOPE = 0.21
// For sinusoidal relief, peak-to-trough height = peak slope / (π f).
// 0.0134 course units, or 1.07 mm at the 80 mm miniature scale.
const COMB_HEIGHT = COMB_SLOPE / (Math.PI * COMB_FREQUENCY)
const corduroy = Fn(([p, surface]) => {
  const across = p.x.add(sin(p.y.mul(0.052)).mul(0.46))
  const comb = across.mul(COMB_FREQUENCY)
  const packed = smoothstep(0.06, 0.66, max(surface.r, max(surface.g, surface.b))).oneMinus()
  const edge = smoothstep(18, 26, abs(across)).oneMinus()
  const visible = smoothstep(0.18, 0.48, fwidth(comb)).oneMinus()
  const phase = comb.mul(2 * Math.PI)
  // One wider, softer joint between adjacent passes of the machine.
  const joint = smoothstep(0.012, 0.046, abs(fract(across.mul(0.25)).sub(0.5))).oneMinus()
  const coverage = packed.mul(edge)
  const ribs = vec2(sin(phase).mul(COMB_SLOPE), cos(phase).mul(-0.085).sub(joint.mul(0.16)))
  return vec3(ribs.mul(coverage).mul(visible), coverage)
})

// Keep the surface stationary in world space as strips change resolution.
// Vertex colour carries ice, soft snow and bedrock coverage respectively.
function snow(bed, tier, { sections, glades }, sky) {
  const mat = new T.MeshLambertNodeMaterial()
  const point = varying(vec3(), 'snowPoint')
  const raceMark = varying(vec4(), 'raceMark')
  const marked = varying(float(), 'marked')
  const sectionData = sections.map(({ x, s, width, kind }) =>
    uniform(new T.Vector4(x, s, width, kind === 'gate' ? 1 : kind === 'spinner' ? 2 : 3)),
  )
  const forks = glades.map(({ startX, start, x, entry }) => uniform(new T.Vector4(startX, start, x, entry)))
  const tracks = texture(bed.map)
  const focus = bed.focus
  const origin = uniform(bed.origin)
  const { width, height } = bed.map.image
  const spacing = vec2(1 / width, 1 / height)
  const snowUV = (p) => p.mul(vec2(bed.sx, -bed.ss)).add(vec2(width / 2 + 0.5, 0.5)).mul(spacing)
  const heightAt = (uv) => {
    // Cut and lip blend at a groove wall. Fade the lip over the first 12 mm.
    const groove = tracks.sample(uv).level(0).rg.mul(0.255)
    return groove.g.mul(float(1).sub(smoothstep(0, 0.012, groove.r))).sub(groove.r)
  }
  const patchEdge = (p) => {
    const q = vec2(p.x, p.y.negate()).sub(origin)
    const edge = min(q, vec2(10, 14).sub(q))
    return min(edge.x, edge.y)
  }
  const vColor = vertexColor()
  mat.positionNode = Fn(() => {
    const pos = positionLocal.toVar()
    // The patch carries a negative rock channel. Leave its border seated on the strip.
    If(vColor.b.lessThan(-0.5), () => {
      const fade = smoothstep(0.24, 0.82, patchEdge(pos.xz)).mul(float(1).sub(vColor.r))
      pos.y.addAssign(heightAt(snowUV(pos.xz)).mul(fade))
    })
    point.assign(pos)
    // Padded bands keep all three vertices on the same section, even at distant LOD.
    const mark = vec4(0).toVar()
    for (const section of sectionData) {
      If(abs(pos.z.add(section.y)).lessThan(24), () => {
        mark.assign(section)
      })
    }
    raceMark.assign(mark)
    marked.assign(select(mark.w.greaterThan(0), 1, 0))
    return pos
  })()
  const trackWeight = (p) => float(1).sub(smoothstep(43, 62, abs(p.y.add(focus)))).mul(float(1).sub(vColor.r))
  mat.normalNode = Fn(() => {
    const p = point.xz
    const footprint = max(length(dFdx(p)), length(dFdy(p)))
    const micro = snowWindGradient(p, vColor.r, vColor.g, footprint)
    const weight = float(1).sub(smoothstep(0.25, 0.74, vColor.b).mul(0.85))
    const gradient = micro.xy.mul(weight).toVar()
    const rib = corduroy(p, vColor.rgb).x.toVar()
    const influence = trackWeight(p)
    If(influence.greaterThan(0).and(abs(p.x).lessThan(67)), () => {
      const uv = snowUV(p)
      const dx = vec2(spacing.x, 0)
      const ds = vec2(0, spacing.y)
      const gx = heightAt(uv.add(dx)).sub(heightAt(uv.sub(dx))).mul(bed.sx / 2)
      const gz = heightAt(uv.sub(ds)).sub(heightAt(uv.add(ds))).mul(bed.ss / 2)
      gradient.addAssign(vec2(gx, gz).mul(influence))
      // A flat groove bottom has zero gradient but still crushes the ribs.
      rib.mulAssign(smoothstep(0, COMB_HEIGHT, abs(heightAt(uv))).mul(influence).oneMinus())
    })
    return terrainNormalView(gradient.x.add(rib), gradient.y)
  })()
  // Air → ice at 550 nm (Warren & Brandt 2008). Exchange diffuse light
  // for reflected sky on exposed ice. Keep route dye above the film.
  const glaze = property('vec3')
  const skyMap = tier && sky && texture(sky.value)
  mat.colorNode = Fn(() => {
    const p = point.xz
    const broad = fb3(p.mul(vec2(0.19, 0.34)))
    const crustField = valueNoiseD(p.mul(vec2(1.7, 4.1)).add(broad))
    const crust = crustField.x
    const footprint = max(length(dFdx(p)), length(dFdy(p)))
    const dust = float(1).sub(smoothstep(0.014, 0.08, footprint))
    // Grain from the baked snow tile. Value noise this fine is a visible lattice
    // that reads as knitted cloth in the shade.
    const grit = clamp(snowClumps(p.mul(0.7)).w, 0, 1)
    const ice = smoothstep(0.14, 0.81, vColor.r.add(float(0.25).mul(broad.sub(0.5))))
    const bank = vColor.g.mul(float(0.75).add(float(0.5).mul(crust)))
    const shade = float(0.62)
      .add(float(0.18).mul(broad))
      .add(float(0.155).mul(crust))
      .add(float(0.39).mul(grit.sub(0.5)).mul(dust))
    // Cool powder base — warm Rush sun + pink albedo washed the track salmon.
    const snowCol = mix(vec3(0.86, 0.935, 1), vec3(0.66, 0.8, 1), bank)
    // Bare glacier ice is a proxy for the scoured channel. Mid-noise
    // linear luminance after shade is ~0.39 versus ~0.72 on snow.
    const glass = mix(vec3(0.115, 0.39, 0.56), vec3(0.53, 0.76, 0.9), float(0.43).mul(broad).add(float(0.37).mul(crust)))
    const cliff = mix(vec3(0.05, 0.08, 0.13), vec3(0.38, 0.48, 0.57), broad)
    const rock = smoothstep(0.25, 0.74, vColor.b.add(float(0.42).mul(broad.sub(0.5))))
    // Crevice AO on rock/snow transition.
    const crevice = smoothstep(0.15, 0.55, rock.mul(float(1).sub(ice))).mul(float(0.22).add(float(0.2).mul(grit)))
    const albedo = mix(mix(snowCol, glass, ice), cliff, rock).mul(float(1).sub(crevice)).toVar()
    const comb = corduroy(p, vColor.rgb)
    const ribs = comb.y.toVar()
    // Remove the underlying strip only where the fine mesh can actually displace.
    If(vColor.b.greaterThanEqual(0).and(patchEdge(p).greaterThan(0.22)), () => {
      Discard()
    })
    glaze.assign(vec3(0))
    const roof = forks[1]
    const cover = smoothstep(4.8, 5.8, abs(p.x.sub(roof.z))).oneMinus()
      .mul(smoothstep(11.9, 13, abs(p.y.add(roof.w).add(12))).oneMinus())
    if (skyMap) {
      const exposed = ice.mul(cover.oneMinus())
      If(exposed.greaterThan(0), () => {
        const V = normalize(cameraPosition.sub(point))
        const ray = V.negate().reflect(normalWorld)
        const fraction = fresnelDielectric(dot(normalWorld, V), ETA_AIR, ETA_ICE).mul(exposed)
        albedo.mulAssign(fraction.oneMinus())
        // Slightly soften the 128² probe to approximate abraded ice.
        glaze.assign(skyMap.sample(skyReflectionUV(ray)).level(1.5).rgb.mul(fraction))
      })
    }
    paintCourse(albedo, p, raceMark, marked, forks, crust, grit, footprint, glaze, cover)
    const influence = trackWeight(p)
    If(influence.greaterThan(0).and(abs(p.x).lessThan(67)), () => {
      const level = heightAt(snowUV(p))
      // The same displacement flattens the ridges in colour and normal.
      // Use the existing packed tint once the groove cuts through them.
      const compressed = smoothstep(0, COMB_HEIGHT, abs(level))
      const packed = compressed.mul(comb.z)
      const natural = clamp(level.mul(-19), 0, 0.72)
      const cut = select(level.lessThan(0), max(natural, packed), 0).mul(influence)
      ribs.mulAssign(compressed.mul(influence).oneMinus())
      albedo.assign(mix(albedo, albedo.mul(vec3(0.6, 0.72, 0.86)), cut))
      albedo.mulAssign(float(1).add(clamp(level.mul(5.6), 0, 0.2).mul(influence)))
    })
    const micro = snowWindGradient(p, vColor.r, vColor.g, footprint)
    return albedo.mul(shade.add(ribs)).mul(mix(float(1), micro.z, float(1).sub(rock)))
  })()
  // The glaze and sky rim survive the gallery's sun shadow. Glitter,
  // forward scatter and the solar lobe use the same visibility as the
  // diffuse term, including moving skiers and the gondolas.
  mat.emissiveNode = Fn(() => {
    const p = point.xz
    const footprint = max(length(dFdx(p)), length(dFdy(p)))
    const bank = snowBankLight(p, vColor.r, vColor.g, footprint)
    const V = normalize(cameraPosition.sub(point))
    const grazing = pow(float(1).sub(clamp(dot(normalWorld, V), 0, 1)), 2.4)
    const rim = vec3(0.55, 0.72, 0.92).mul(grazing).mul(0.12).mul(smoothstep(0.25, 0.74, vColor.b).oneMinus())
    return rim.add(vec3(0.042, 0.125, 0.22).mul(bank)).mul(0.22).add(glaze)
  })()
  return useLightingModel(mat, function rushSnowLight() {
    const p = point.xz
    const footprint = max(length(dFdx(p)), length(dFdy(p)))
    const V = normalize(cameraPosition.sub(point))
    const N = normalWorld
    const snow = smoothstep(0.25, 0.74, vColor.b).oneMinus()
    return new SnowLightingModel({
      wrap: 0,
      sun(L) {
        const sunlit = smoothstep(0.015, 0.27, max(0, dot(N, L)))
        const glitter = snowGlitter(p, N, V, L, footprint, float(0), float(tier ? 2 : 0)).mul(11).mul(snow)
        const wrap = vec3(0.09, 0.11, 0.14)
          .mul(vColor.g)
          .mul(clamp(float(0.5).sub(dot(V, L).mul(0.5)), 0, 1))
          .mul(sunlit)
          .mul(snow)
        const broad = fb3(p.mul(vec2(0.19, 0.34)))
        const ice = smoothstep(0.14, 0.81, vColor.r.add(float(0.25).mul(broad.sub(0.5))))
        const iceSpec = specularGGX(N, V, L, mix(float(0.18), float(0.04), ice), float(ICE_F0))
          .mul(vec3(0.85, 0.93, 1)).mul(ice).mul(sunlit)
        // The previous soft ceiling was tuned for the clear-day key.
        const light = glitter.add(wrap).add(iceSpec)
        const high = max(light.sub(0.55), vec3(0))
        return min(light, vec3(0.55)).add(float(1).sub(exp(high.div(-0.28))).mul(0.22)).mul(0.22 / (5.42 * 1.04))
      },
    })
  })
}

// Below the last jump the finish camera faces back toward the shore.
// Follow the exact snow edge, then break into fractured granite at the tide line.
function shoreline(xs, end, positions, docks) {
  const cols = xs.length
  const depth = [0, 0.18, 0.42, 0.56, 0.9, 1.45, 1.9, 2.6, 3.15, 3.6, 4, 4.5, 13]
  const geo = new T.PlaneGeometry(1, 1, cols - 1, depth.length - 1)
  const points = geo.attributes.position
  for (let row = 0; row < depth.length; row++) {
    const d = depth[row]
    for (let i = 0; i < cols; i++) {
      const x = xs[i]
      const y = positions.getY(positions.count - cols + i)
      const block = Math.sin(x * 1.6 + d * 0.4) + 0.6 * Math.cos(x * 3 + d)
      const cracks = Math.sin(x * 13 + d * 19)
      const t = Math.min(1, d / 1.6)
      const ledge = d < 0.55 ? d * 0.36 : 0.05 + t * (0.47 + block * 0.39 + cracks * 0.18)
      const inset = docks.some((dock) => Math.abs(x - dock.x) <= dock.w / 2 + 1) ? 1.22 * t : 0
      points.setXYZ(row * cols + i, x, y - d + t * cracks * 0.13, -end - ledge + inset)
    }
  }
  geo.computeVertexNormals()
  const mat = new T.MeshStandardNodeMaterial({ side: T.DoubleSide })
  const bank = varying(vec3(), 'shoreBank')
  mat.positionNode = Fn(() => {
    bank.assign(positionLocal)
    return positionLocal
  })()
  // Follow the wall's XY plane in metres. The wet shelves catch the sun
  // near the tide line, fading to dry stone and then the matte snow cap.
  const shelf = texture(calderaMap('wetrock'), bank.xy.mul(0.31))
  const dry = smoothstep(0.18, 3.58, bank.y)
  mat.roughnessNode = mix(shelf.b.clamp(0.22, 0.76), float(0.87), dry)
  mat.normalNode = normalMap(vec3(shelf.rg, 1), vec2(smoothstep(3.18, 3.76, bank.y).oneMinus().mul(0.42)))
  mat.colorNode = Fn(() => {
    const uvRock = bank.xy.add(vec2(0.37, -0.18).mul(bank.yx))
    const seam = fb3(uvRock.mul(vec2(1.4, 4)))
    const fleck = shelf.a
    const bed = fb(uvRock.mul(vec2(0.91, 1.27)).add(seam.mul(0.48)))
    const lichen = smoothstep(0.56, 0.76, float(0.64).mul(bed).add(float(0.36).mul(fleck)))
    const granite = mix(vec3(0.037, 0.05, 0.068), vec3(0.28, 0.3, 0.32), smoothstep(0.27, 0.7, bed))
      .mul(float(0.26).add(float(0.42).mul(seam)).add(float(1.04).mul(fleck)))
      .add(vec3(0.15, 0.11, 0.05).mul(lichen))
      .mul(float(0.4).add(float(0.6).mul(smoothstep(0.06, 0.62, bank.y.add(seam.mul(0.45))))))
      .toVar()
    const crust = smoothstep(3.68, 3.76, bank.y.add(float(0.39).mul(seam)).add(float(0.17).mul(fleck)))
    return mix(granite, vec3(0.84, 0.92, 0.99).mul(float(0.79).add(float(0.17).mul(fleck))), crust)
  })()
  const mesh = new T.Mesh(geo, mat)
  mesh.receiveShadow = true
  return mesh
}

// A ray from above the hill toward the sun enters the solid through
// a triangle facing away from the light. The sun direction is fixed,
// so select those faces once, independently of the visible strip LOD.
function castTerrain(root, sun, pos, indices) {
  const a = new T.Vector3(),
    ab = new T.Vector3(),
    ac = new T.Vector3()
  const faces = []
  for (let i = 0; i < indices.length; i += 3) {
    a.fromBufferAttribute(pos, indices[i])
    ab.fromBufferAttribute(pos, indices[i + 1]).sub(a)
    ac.fromBufferAttribute(pos, indices[i + 2]).sub(a)
    if (ab.cross(ac).dot(light) < 0) faces.push(indices[i], indices[i + 1], indices[i + 2])
  }
  if (!faces.length) return
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', pos)
  geometry.setIndex(faces)
  const cliff = new T.Mesh(geometry, new T.MeshBasicNodeMaterial({ side: T.DoubleSide }))
  // Retain the normal layer for the moving skier, trees and structures.
  const terrainLayer = 1
  cliff.layers.set(terrainLayer)
  sun.shadow.camera.layers.enable(terrainLayer)
  cliff.castShadow = true
  root.add(cliff)
}

export function slopes(root, course, mobile, tier, lighting, sky, sun, backend) {
  const strips = []
  // Extend the ridges into broad coastal shoulders beyond the playable area.
  const elevation = seatChalets((x, s) => {
    const side = Math.max(0, Math.abs(x) - 67)
    const sample = Math.sign(x) * (67 + Math.min(44, side))
    const bed = course.height(side ? sample : x, s)
    const hill =
      side * (0.26 + 0.09 * Math.cos(0.016 * x + 0.014 * s) + 0.024 * Math.cos(0.073 * x - 0.028 * s))
    const lip = Math.max(0, Math.min(1, (course.length - s - 2) / 110))
    return bed + hill * lip
  })
  const xs = []
  for (let i = -92; i <= 92; i++) xs.push(i + Math.sign(i) * Math.max(0, Math.abs(i) - 68) ** 2 * 0.53)
  const cols = xs.length
  const end = course.length
  const start = -30
  const n = (end - start + 1) * cols
  const pos = new T.BufferAttribute(new Float32Array(n * 3), 3)
  const tint = new T.BufferAttribute(new Float32Array(n * 3), 3)
  for (let j = start; j <= end; j++)
    for (let i = 0; i < cols; i++) {
      const x = xs[i],
        k = (j - start) * cols + i
      const side = Math.max(0, Math.abs(x) - 67)
      const type = side ? 'snow' : course.surface(x, j)
      pos.setXYZ(k, x, elevation(x, j), -j)
      tint.setXYZ(
        k,
        +(type === 'ice'),
        +(type === 'powder'),
        Math.min(1, side / 92) * (0.68 + 0.32 * Math.sin(x * 0.04 + j * 0.015)),
      )
    }
  // A shallow socket for each cheese plane. The near snow patch samples
  // this same grid, so its edge stays seated as the camera approaches.
  for (const { x, s, rail, levels, length } of course.decks) {
    if (rail) continue
    for (let t = -4; t <= length; t++) {
      const radius = t < 0 ? 1.25 : 2.25
      for (let u = Math.ceil(x - radius); u <= x + radius; u++) {
        const k = (s + t - start) * cols + u + (cols - 1) / 2
        const snow = pos.getY(k)
        // Trim the uphill shoulder on cross-slopes, leave the low side alone.
        const inset = t < 0 ? (t === -4 ? 0.035 : 0.096) : Math.max(0, snow - levels[t] + 0.065)
        pos.setY(k, snow - inset * Math.min(1, (radius - Math.abs(x - u)) * 2))
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', pos)
  geo.setAttribute('color', tint)
  const indices = []
  function face(a, stepX, stepZ, arr) {
    const b = a + stepX,
      c = a + stepZ * cols,
      d = c + stepX
    arr.push(a, b, d, a, d, c)
  }
  for (let j = 0; j < end - start; j++) for (let i = 0; i < cols - 1; i++) face(j * cols + i, 1, 1, indices)
  geo.setIndex(indices)
  geo.computeVertexNormals()
  if (sun) castTerrain(root, sun, pos, indices)
  // Each viewport needs its own moving footprint texture and fine mesh.
  // Switching between distant skiers must not clear tracks or rebuild the grid.
  const beds = []
  function addBed() {
    const bed = snowBed(course, backend)
    bed.material = snow(bed, tier, course, sky)
    lighting?.apply(bed.material, 0.86, diffuseColor.rgb)
    lighting?.gallery.apply(bed.material)
    bed.patch = closeSnow(root, bed.material, geo, cols, start, mobile, bed.origin)
    beds.push(bed)
    return bed
  }
  const { material } = addBed()
  // Near and distant indices share normals, positions and edge rows.
  for (let s = start; s < end; s += 60) {
    const first = (s - start) * cols
    const fine = indices.slice((first / cols) * (cols - 1) * 6, (s + 60 - start) * (cols - 1) * 6)
    const far = []
    for (let j = 0; j < 60; j += 4) {
      const k = first + j * cols
      for (let i = 0; i < cols - 1; i += 4) {
        const a = k + i,
          b = a + 4,
          c = a + 4 * cols,
          d = c + 4
        if (!j) {
          for (let u = a; u < b; u++) far.push(u, u + 1, d)
          far.push(a, d, c)
        } else if (j === 56) {
          far.push(a, b, d)
          for (let u = d; u > c; u--) far.push(a, u, u - 1)
        } else face(a, 4, 4, far)
      }
    }
    // The shared vertex attributes span the entire hill. Bound each strip by
    // its own rows instead of scanning the full mountain on every LOD swap.
    const bounds = new T.Box3()
    const v = new T.Vector3()
    for (let i = first; i < first + 61 * cols; i++) bounds.expandByPoint(v.fromBufferAttribute(pos, i))
    function make(list) {
      const g = new T.BufferGeometry()
      g.setIndex(list)
      g.boundingSphere = bounds.getBoundingSphere(new T.Sphere())
      for (const [key, a] of Object.entries(geo.attributes)) g.setAttribute(key, a)
      const mesh = new T.Mesh(g, material)
      mesh.receiveShadow = true
      root.add(mesh)
      return mesh
    }
    strips.push({ s, near: make(fine), far: make(far) })
  }
  root.add(shoreline(xs, end, pos, course.docks))
  return {
    elevation,
    dispose: () => beds.forEach((bed) => bed.map.dispose()),
    show(s, time, x, riders, index, trail) {
      const bed = beds[index] ?? addBed()
      for (const other of beds) if (bed !== other) other.patch.mesh.visible = false
      bed.update(s, time, riders, trail)
      bed.patch.update(x, s)
      for (const strip of strips) {
        strip.near.material = strip.far.material = bed.material
        const d = strip.s - s
        strip.near.visible = d > (strip.s + 60 === end ? -140 : -88) && d < (mobile ? 70 : 108)
        strip.far.visible = !strip.near.visible
      }
    },
  }
}

export function createWorld(scene, course, renderer, tier, reduced) {
  const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 740
  const root = new T.Group()
  const previousFog = scene.fog
  scene.add(root)
  const forecast = raceForecast(course)
  const flakes = snowfall(root, { ...forecast, mobile, tier, reduced, floor: 0 })
  const snowy = forecast.snow
  scene.fog = new T.FogExp2(snowy ? 0xc4d6e7 : 0xc1d3e8, snowy ? 0.00212 : 0.00146)
  const sun = snowy ? new T.DirectionalLight(0xfff4eb, 1.5) : new T.DirectionalLight(0xffc68c, 5.42)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar([1024, mobile ? 1536 : 2048, mobile ? 2048 : 3072][tier])
  Object.assign(sun.shadow.camera, {
    left: -30,
    right: 30,
    top: 30,
    bottom: -30,
    near: 3,
    far: 245,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00023
  sun.shadow.normalBias = 0.023
  applySolarPenumbra(sun, { tier, occluderDistance: 18 })
  const hemi = snowy
    ? new T.HemisphereLight(0xd3e3f4, 0xb4c7db, 2.47)
    : new T.HemisphereLight(0xb4c8ff, 0xf3d8db, 1.69)
  balanceSunSky({ sun, hemi }, { evening: false })
  root.add(sun, sun.target, hemi)
  const { uniforms, dispose: disposeSky } = makeSky(renderer, {
    direction: light,
    preset: forecast,
  })
  uniforms.quality.value = tier
  const backdrop = horizon(root, mobile, uniforms, true)
  // Reuse solo's fjord relief in a fixed reference frame at sea level.
  // Water is rendered separately to meet the ski jump and receive splashes.
  backdrop.position.set(0, 394, -1000)
  backdrop.children.find((mesh) => mesh.material?.mirrored || mesh.material?.uniforms?.mirrored).visible = false
  const lighting = { ...mountainLight(root, course, mobile, tier, reduced), gallery: gallerySky(course) }
  const terrain = slopes(root, course, mobile, tier, lighting, uniforms.toySky, sun, renderer.backend)
  const props = populate(root, course, mobile, terrain.elevation, uniforms.toySky, lighting)
  const picnic = new T.Group()
  root.add(picnic)
  const react = createPicnic(picnic, course.picnic)
  const oranges = createClementines(picnic, course)
  let fruit, tracks, tick = 0, start, applied = 0
  function update(s, time, x = 0, y, riders = [], index = 0, spill) {
    const at = spill?.at
    const age = spill ? time - at / 60 : -2
    const target = Math.min(duration, Math.max(0, Math.floor(age * 60 + 1e-6)))
    picnic.visible = s > course.picnic.s - 175 && s < course.picnic.s + 220
    if (picnic.visible) {
      react(age)
      if (age * 60 >= duration + settleTicks) oranges([], age)
      else {
        // Seek on replay, new race or a late collision from the room.
        if (!fruit || start !== at || tick > target || (spill && spill.kicks[applied]?.[0] < tick)) {
          fruit = pyramid(course.picnic)
          tracks = fruitTracks(course)
          tick = applied = 0
          start = at
        }
        while (tick < target) rollFruit(fruit, course, tick++, spill.kicks, tracks.trace)
        while (spill && spill.kicks[applied]?.[0] < tick) applied++
        oranges(fruit, age)
      }
    }
    terrain.show(s, time, x, riders, index, spill && start === at ? tracks : null)
    const windTime = reduced.matches ? 0 : time
    flakes?.update(windTime)
    props(s, time, x, y, riders, windTime)
    lighting.update(time, s)
    backdrop.userData.seconds.value = windTime
    const focus = Math.min(s + 8, course.length)
    sun.target.position.set(x, course.height(x, focus), -focus)
    sun.position.copy(sun.target.position).addScaledVector(light, 126)
  }
  update(0, 0)
  return {
    update,
    sun,
    lighting,
    sky: uniforms,
    dispose() {
      scene.remove(root)
      releaseSkyDomes(root)
      lighting.gallery.dispose()
      flakes?.dispose()
      lighting.dispose()
      scene.fog = previousFog
      const resources = new Set()
      root.traverse((o) => {
        if (o.geometry) resources.add(o.geometry)
        if (o.isInstancedMesh) resources.add(o)
        if (o.customDepthMaterial) resources.add(o.customDepthMaterial)
        if (o.material) {
          resources.add(o.material)
          if (o.material.normalMap) resources.add(o.material.normalMap)
          if (o.material.map) resources.add(o.material.map)
          for (const u of Object.values(o.material.uniforms ?? {}))
            if (u.value?.isTexture) resources.add(u.value.renderTarget ?? u.value)
        }
      })
      terrain.dispose()
      sun.shadow.dispose()
      disposeSky()
      for (const resource of resources) resource.dispose()
    },
  }
}
