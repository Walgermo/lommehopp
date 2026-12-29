import * as T from 'three/webgpu'
import { isSceneDrawable, makeAtmospherePass } from '../gpu/atmosphere-pass.js'
import {
  Fn,
  If,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  texture,
  varying,
  uv,
  positionLocal,
  cameraPosition,
  mix,
  max,
  min,
  abs,
  dot,
  length as tslLength,
  normalize,
  smoothstep,
  sin,
  exp,
  atan,
  asin,
  textureLevel,
  fwidth,
  clamp,
  select,
  dFdx,
  dFdy,
  refract,
  reflect,
  vertexStage,
  fract,
  all,
  lessThan,
  greaterThan,
} from 'three/tsl'
import { calderaMap } from '../gpu/caldera.js'
import { aeratedWater } from '../gpu/water-contact.js'
import { createPondWake } from './wake.js'
import { skyReflectionUV } from '../toy-reflection.js'
import { skyPreset } from '../graphics.js'
import { ENTRY, EXIT, HALF_WIDTH, GATES, HZ, height } from './physics.js'
import { createWaveFieldCPU, createWaveFieldGPU, pondWaveGrid, waveGrid } from '../gpu/wave-field.js'
import { makePlanarMirrorPass } from '../gpu/planar-mirror.js'
import {
  createScheduledOpaqueReflection,
  makeFrameReflection,
  screenReflectionEnabled,
  screenReflectionSample,
} from '../gpu/screen-reflection.js'
import {
  fresnelDielectric,
  specularGGX,
  beerTransmittance,
  ETA_AIR,
  ETA_WATER,
} from '../gpu/optics.js'
import { timePass } from '../gpu/pass-timing.js'
import { OWN_FOCUS, transparentFocus } from '../gpu/transparent-focus.js'

// Keep the bubble field independent of the stones. The bed is sampled in
// refracted coordinates and never perturbs the mirror or the wake solver.
function detailMap() {
  const n = 256
  let seed = 3728
  const data = new Uint8Array(n * n * 2)
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  const map = new T.DataTexture(data, n, n, T.RGFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/** Still pond until the ski hits. After entry, wake is the only surface motion. */
export function pondWaterCalm(run) {
  return run?.entryAt ? 0 : 1
}

/**
 * Compile-time reflection specialization for pond water.
 * Caps variants at two live graphs (no combinatorial explosion):
 * - `ssr` — kvalitet/ultra default: opaque capture + screen-space march,
 *   plus a planar fill so still start water can mirror the course
 * - `sky` — ytelse / `?mirror=off`: baked peaks + buoy paint only (no SSR Loop, no planar)
 *
 * Ytelse stays on the sky graph so the 22-step march is not compiled there.
 */
export function pondWaterReflectionMode(tier = 1) {
  return screenReflectionEnabled(tier) ? 'ssr' : 'sky'
}

/**
 * On a calm sheet the planar mirror replaces the SSR result. Skip both
 * opaque captures and the ray march until the skis disturb the surface.
 *
 * @param {{ tier?: number, cameraY?: number, calm?: number }} [opts]
 */
export function pondReflectionWeights({ tier = 1, cameraY = 0, calm = 1 } = {}) {
  const live = tier > 0 && cameraY > 0 ? 1 : 0
  return {
    planar: live,
    ssr: live && calm <= 0.5 ? 1 : 0,
  }
}

/**
 * Kvalitet/ultra still water must keep the depthless water overlay. The cheap
 * single-pass draw loses the distant lobby sheet to the submerged snow bed.
 * Still water has no opaque capture, but its planar mirror is already ready.
 *
 * @param {{ useSsr?: boolean, ssrWeight?: number, hasCapture?: boolean }} [opts]
 * @returns {'cheap' | 'overlay'}
 */
export function pondWaterPicturePath({
  useSsr = false,
  ssrWeight = 0,
  hasCapture = false,
} = {}) {
  if (!useSsr) return 'cheap'
  if (ssrWeight > 0 && !hasCapture) return 'cheap'
  return 'overlay'
}

// Project sunlight onto the bed. Comparing projected area before and after
// refraction estimates the concentration of light without a caustics pass.
function wakeLight(field, fieldUV, p, floorXZ, depth, { sun, fieldScale, size }) {
  const flat = refract(sun.negate(), vec3(0, 1, 0), 0.75)
  const entry = floorXZ.sub(flat.xz.mul(depth.div(max(0.45, flat.y.negate())))).toVar()
  // The field's V axis runs downhill (-Z). Its first and last samples lie
  // on the padded plane edges, half a texel inside the texture.
  const at = fieldUV.add(entry.sub(p).mul(fieldScale))
  // A quadratic B-spline keeps the derivative continuous across cells.
  // Four bilinear taps cover the 3x3 footprint of the solar ray.
  const f = fract(at.mul(size)).sub(0.5)
  const center = at.sub(f.div(size))
  const a = f.sub(0.5), b = f.add(0.5)
  const lo = center.sub(a.mul(a).div(size))
  const hi = center.add(b.mul(b).div(size))
  const slope = field.sample(lo).gb.add(field.sample(hi).gb)
    .add(field.sample(vec2(lo.x, hi.y)).gb).add(field.sample(vec2(hi.x, lo.y)).gb)
    .mul(255 / 4).sub(128).div(170)
  const ray = refract(sun.negate(), normalize(vec3(slope.x.negate(), 1, slope.y.negate())), 0.75)
  const landing = entry.add(ray.xz.mul(depth.div(max(0.45, ray.y.negate()))))
  function area(q) {
    const x = dFdx(q), y = dFdy(q)
    return abs(x.x.mul(y.y).sub(x.y.mul(y.x)))
  }
  const intensity = area(floorXZ).div(max(0.000001, area(landing)))
  // Clamp folds, fade out the flat field and keep the distant bank stable.
  return clamp(intensity.sub(1), -0.58, 2.8).mul(smoothstep(0.002, 0.035, tslLength(slope)))
}

// Ytelse has no mirrored scene. Project the reflected ray onto the front
// of the finish arch, using its own dimensions and printed vinyl. A round
// tube's mean depth across its projected width is πr/4.
function reflectArch(reflection, { map, span, rise, radius, base, s }, point, ray, fill) {
  const slope = ray.xy.div(max(0.05, ray.z.negate()))
  const hit = point.xy.add(slope.mul(point.z.add(s - Math.PI * radius / 4))).sub(vec2(0, base)).toVar()
  // The exit ramp rounds into a flat shelf at EXIT + 12. Test just
  // before the crest so the snow hides the feet of the reflected arch.
  const crest = EXIT + 11
  const clearance = point.y.add(slope.y.mul(point.z.add(crest))).sub(height(crest))
  const footprint = fwidth(hit)
  const pixel = clamp(max(footprint.x, footprint.y), 0.015, 0.6).toVar()
  const print = texture(map)
  const inside = abs(hit.x).lessThan(span + radius + 0.6).and(hit.y.lessThan(rise + radius + 0.6))
  If(inside.and(hit.y.greaterThan(0)).and(clearance.greaterThan(0)).and(ray.z.lessThan(-0.05)), () => {
    // First-order distance from the elliptical centreline. The two
    // angles recover the mesh UVs around the arch and across the tube.
    const q = hit.div(vec2(span, rise))
    const r = max(0.001, tslLength(q)).toVar()
    const dir = q.div(r)
    const offset = r.sub(1).div(max(0.001, dot(dir.mul(dir), vec2(1 / span, 1 / rise)))).toVar()
    const edge = float(1).sub(smoothstep(float(radius).sub(pixel), pixel.add(radius), abs(offset)))
    const tube = clamp(offset, -radius, radius)
    const angle = atan(hit.y.div(tube.add(rise)), hit.x.div(tube.add(span)))
    const u = float(1).sub(angle.div(Math.PI))
    const v = float(0.5).add(asin(tube.div(radius)).div(2 * Math.PI))
    // Roughly 50 artwork texels per unit along both arcs. Explicit LOD
    // avoids implicit texture derivatives inside the visibility branch.
    const paint = textureLevel(print, vec2(u, v), pixel.mul(50).max(1).log2()).rgb.mul(fill)
    reflection.assign(mix(reflection, paint, edge.mul(smoothstep(0, 0.06, clearance))))
  })
}

/**
 * @param {object} uniforms
 * @param {{ reflection?: 'ssr' | 'sky' | 'planar', channel?: object }} [options]
 */
export function buildWaterMaterial(uniforms, { reflection = 'ssr', channel = null } = {}) {
  // uniforms.field/detail/peaks/reflected are already TSL texture() nodes.
  const fieldMap = uniforms.field
  const detailTex = uniforms.detail
  const shingle = texture(calderaMap('pebbles'))
  const peaksMap = uniforms.peaks
  const reflectedMap = uniforms.reflected
  const mode = reflection === 'planar' || reflection === 'sky' ? reflection : 'ssr'

  const pointV = varying(vec3(), 'waterPoint')
  const fieldUVV = varying(vec2(), 'waterFieldUV')

  const material = new T.NodeMaterial()
  material.name = 'pondWater'
  material.transparent = true
  material.depthWrite = true
  material.userData.pondReflection = mode
  // The overlay draws the surface without depth writes; keep its own distance
  // for the focus anyway, weighted by its opacity.
  transparentFocus(material, OWN_FOCUS)

  material.positionNode = Fn(() => {
    const point = positionLocal.toVar()
    const fieldUV = uv().mul(uniforms.size.sub(1)).add(0.5).div(uniforms.size)
    const h = fieldMap.sample(fieldUV).r.mul(255).sub(128).div(320)
    // Still sheet until contact. Wake height is the only displacement.
    point.y.assign(h)
    vertexStage(pointV.assign(point))
    vertexStage(fieldUVV.assign(fieldUV))
    return point
  })()

  material.fragmentNode = Fn(() => {
    const point = pointV
    const fieldUV = fieldUVV
    const p = point.xz
    const eye = cameraPosition.sub(point)
    const distanceToEye = tslLength(eye)
    const view = eye.div(distanceToEye)
    const wake = fieldMap.sample(fieldUV)
    const active = float(1).sub(uniforms.calm)
    // Wake slope only after the ski hits. A repeating ripple field reads as a
    // stamped pattern and breaks the start-camera mirror.
    const slope = wake.gb.mul(255).sub(128).div(170).mul(active).toVar()
    const agitation = tslLength(slope).add(abs(point.y).mul(1.8)).add(wake.a.mul(0.42))
    const disturbed = smoothstep(0.001, 0.065, agitation).mul(active).toVar()
    // Preserve the shore fade on the approach and in the low chase.
    const shoreCalm = max(uniforms.calm, float(1).sub(disturbed).mul(smoothstep(2.8, 4.1, uniforms.eyeY.sub(point.y))))
    const d = float(1e5).toVar()
    const buoy = vec2(1).toVar()
    const front = float(-2).toVar()
    // Nearest gate — unroll GATES.length in JS for TSL.
    const gateNodes = uniforms.gates
    for (let i = 0; i < gateNodes.length; i++) {
      const g = gateNodes[i]
      const left = p.x.mul(2).lessThan(g.x.add(g.y))
      const delta = vec2(p.x.sub(select(left, g.x, g.y)), p.y.add(GATES[i].s))
      const r2 = dot(delta, delta)
      const closer = r2.lessThan(d).toVar()
      d.assign(select(closer, r2, d))
      buoy.assign(select(closer, delta, buoy))
      front.assign(select(closer, select(left, g.z, g.w), front))
    }
    // Resolve the narrow leading rim below the coarse wave grid spacing.
    // Each front travels out from its own moving cone, then dissipates.
    const radius = tslLength(buoy)
    const ring = radius.sub(front)
    // Dissolve the fine rim before it crosses the midpoint between cones.
    // The simulated swell keeps travelling through and beyond the gate.
    const fade = float(1).sub(smoothstep(0.52, 1.38, front))
    const rim = float(1).sub(smoothstep(0.015, 0.14, abs(ring))).mul(fade).mul(active)
      .mul(mix(float(0.22), float(1), disturbed))
    slope.addAssign(buoy.mul(rim.mul(0.13).div(max(radius, 0.25))))
    // Resolve capillary breakup below the simulation grid. The same
    // mip-filtered sample drives reflected highlights and surface foam.
    const beads = detailTex.sample(p.mul(0.087).add(slope.mul(0.04))).rg.toVar()
    const chop = disturbed.mul(smoothstep(0.03, 0.32, agitation))
    slope.addAssign(beads.sub(0.5).mul(chop.mul(0.083)))
    if (channel) {
      // Low wind chop on the open channel. Leave Vannsklie still until entry.
      const t = uniforms.seconds
      const a = sin(p.x.mul(1.43).add(p.y.mul(3.2)).add(t.mul(1.7)))
      const b = sin(p.x.mul(1.14).sub(p.y.mul(4.9)).sub(t.mul(2.11)))
      const breeze = vec2(a.mul(0.006).add(b.mul(0.004)), a.mul(0.015).sub(b.mul(0.018)))
      slope.addAssign(breeze.mul(smoothstep(19, 115, distanceToEye).oneMinus()))
    }
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()))
    const facing = clamp(dot(normal, view), 0, 1)
    const ray = reflect(view.negate(), normal)
    const transmitted = refract(view.negate(), normal, 0.75)

    const bank = float(channel?.halfWidth ?? HALF_WIDTH).sub(abs(p.x))
    const lip = min(p.y.negate().sub(channel?.entry ?? ENTRY), float(channel?.exit ?? EXIT).add(p.y))
    // Keep the signed distance for the fade. Clamping the overhang to zero
    // left a translucent strip on the banks whenever the depth pass was off.
    const edge = min(bank, lip)
    const depth = float(0.67).add(float(channel ? 3.27 : 1.95).mul(smoothstep(0, 5, min(lip, bank.mul(1.75)))))
    const floorXZ = p.add(transmitted.xz.mul(depth.div(max(0.45, transmitted.y.negate()))))
    // Caldera's river shingle has seven by ten stones per tile. Stretch the
    // tile along the course, then light each pebble from the same sun that
    // drives the wake caustics. The broad sample breaks up the repeat.
    const poolTile = shingle.sample(floorXZ.mul(channel ? 0.019 : 0.024)).a
    // The deep shipping lane has much less visible shingle than the ski pond.
    const pools = channel ? poolTile.mul(0.23).add(0.29) : poolTile
    const stone = shingle.sample(floorXZ.mul(channel ? vec2(1.7, 1.24) : vec2(0.39, 0.28)).add(pools.mul(0.037)))
    const relief = dot(stone.rg.mul(2).sub(1), uniforms.sun.xz).mul(uniforms.sunlight)
    const bed = mix(vec3(0.18, 0.42, 0.44), vec3(0.52, 0.7, 0.62), stone.a)
      .mul(float(0.42).add(pools.mul(0.38)).add(relief.mul(0.085)))
      .toVar()
    If(active.mul(uniforms.sunlight).greaterThan(0), () => {
      const light = wakeLight(fieldMap, fieldUV, p, floorXZ, depth, uniforms)
      bed.mulAssign(float(1).add(light.mul(uniforms.sunlight)))
    })
    const path = depth.mul(float(0.83).add(float(1).div(max(0.45, transmitted.y.negate()))))
    // Beer–Lambert RGB extinction along the refracted path (shader-skills water.glsl).
    const transmission = beerTransmittance(vec3(0.94, 0.255, 0.29), path)
    const deep = vec3(0.001, 0.1, 0.18).mul(float(0.32).add(pools.mul(0.92)))
    const water = mix(deep, bed, transmission)
      .mul(uniforms.fill)
      .mul(float(0.53).add(float(0.47).mul(smoothstep(0, 1.25, bank))))
      .mul(float(0.36).add(float(0.64).mul(smoothstep(0.3, 1.08, tslLength(buoy.add(uniforms.sun.xz.mul(0.38)))))))
      .mul(
        float(1).sub(
          uniforms.ski.z
            .mul(0.7)
            .mul(float(1).sub(smoothstep(0.16, 0.83, tslLength(p.sub(uniforms.ski.xy).add(uniforms.sun.xz.mul(0.43)).mul(vec2(1, 0.48)))))),
        ),
      )
      .toVar()

    // Reuse the rider's weather-graded sky. No extra capture or scrolling
    // noise on the still sheet, including the low-cost Ytelse path.
    const skyCol = (uniforms.sky
      ? uniforms.sky.sample(skyReflectionUV(ray)).rgb
      : mix(vec3(0.47, 0.71, 0.95), vec3(0.063, 0.27, 0.64), smoothstep(0, 0.78, ray.y))).toVar()
    // Baked fjord / buoy paint — base for SSR misses and when planar is off.
    const uCoord = float(0.5).add(atan(ray.x, ray.z.negate()).div(3.6)).toVar()
    If(uCoord.greaterThan(0).and(uCoord.lessThan(1)), () => {
      const coast = peaksMap.sample(vec2(uCoord, 0.002)).rg
      const range = max(50, dot(coast, vec2(256, 1)).mul(255 / 16))
      const elevation = atan(max(0, ray.y).add(float(394).div(range)), tslLength(ray.xz))
      const atlas = peaksMap.sample(vec2(uCoord, elevation))
      const land = mix(vec3(0.026, 0.082, 0.17), vec3(0.62, 0.79, 0.96), atlas.b).mul(uniforms.tint)
      skyCol.assign(mix(skyCol, land, atlas.a.mul(smoothstep(0, 0.12, min(uCoord, float(1).sub(uCoord))))))
    })
    const reflection = vec3(skyCol).toVar()
    if (mode === 'sky' && uniforms.arch) {
      reflectArch(reflection, uniforms.arch, point, ray, uniforms.fill)
    }
    // Procedural buoy wedges only for lav/sky — SSR already captures real buoys and
    // the paint stretches into triangles under wavy normals.
    If(uniforms.ssrWeight.lessThan(0.28), () => {
      const along = max(0, dot(buoy.negate(), ray.xz))
      const hLift = along.mul(max(0.09, ray.y))
      const dist = tslLength(buoy.add(ray.xz.mul(along))).add(hLift.mul(0.44))
      const paint = mix(vec3(0.79, 0.044, 0.003), vec3(0.89, 0.46, 0.01), smoothstep(0.045, 0.21, hLift))
      reflection.assign(
        mix(reflection, paint.mul(uniforms.fill), float(1).sub(smoothstep(0.42, 0.55, dist)).mul(float(1).sub(smoothstep(9, 36, d)))),
      )
    })
    // TSL exposes render targets with V=0 at the top on both backends.
    // TextureNode already compensates for WebGL's framebuffer orientation.
    const screenUV = (ndc) => ndc.mul(vec2(0.5, -0.5)).add(0.5)
    // For a flat patch the reflected camera sees the first surface along
    // the specular ray, including objects hidden from the real camera.
    // Only waves and the capture border need a different direction or source.
    const mirrorClip = uniforms.projection.mul(vec4(p.x, 0, p.y, 1))
    const mirrorNdc = mirrorClip.xy.div(max(0.05, mirrorClip.w))
    const wobbleY = slope.y.mul(0.21).add(point.y.mul(0.045))
    const mUV = screenUV(mirrorNdc)
      .add(clamp(vec2(slope.x.mul(0.044), wobbleY.negate()), vec2(-0.08), vec2(0.08)))
      .toVar()
    const margin = min(mUV, float(1).sub(mUV))
    const visible = smoothstep(0, 0.046, min(margin.x, margin.y))
    const planarMix = mode === 'sky' ? null : visible.mul(uniforms.weight)
      .mul(mode === 'ssr' ? mix(float(1), float(0.42), disturbed) : float(1)).toVar()
    // Soft-occlude near banks against packed view-Z (colour, never a DepthTexture).
    const occlude = float(1).toVar()
    if (mode === 'ssr') {
      If(uniforms.ssrWeight.greaterThan(0.45), () => {
        const shoreMask = float(1).sub(smoothstep(float(0.06), float(0.52), edge))
        If(shoreMask.greaterThan(0.02), () => {
          const clip = uniforms.ssrViewProj.mul(vec4(point, 1))
          const screenNdc = clip.xy.div(max(0.05, clip.w))
          const screenAt = screenUV(screenNdc)
          If(all(greaterThan(screenAt, vec2(0))).and(all(lessThan(screenAt, vec2(1)))), () => {
            const opaqueDist = uniforms.ssrDepth.sample(screenAt).x
            If(opaqueDist.greaterThan(0.001), () => {
              const over = clip.w.sub(opaqueDist.add(0.18))
              const soft = float(1).sub(smoothstep(0, 0.62, over))
              occlude.assign(mix(float(1), soft, shoreMask))
            })
          })
        })
        If(planarMix.lessThan(1), () => {
          const jitter = fract(dot(point.xz, vec2(0.06711056, 0.00583715)))
          const hit = screenReflectionSample({
            colour: uniforms.ssrColour,
            depth: uniforms.ssrDepth,
            viewProj: uniforms.ssrViewProj,
            nearFar: uniforms.ssrNearFar,
            origin: point,
            direction: ray,
            noise: jitter,
            first: 0.06,
            reach: 56,
            ceiling: 90,
            steps: 22,
            flipY: true,
          })
          reflection.assign(mix(reflection, hit.rgb, hit.a.mul(uniforms.ssrWeight).mul(occlude)))
        })
      })
    }
    if (mode !== 'sky') {
      reflection.assign(mix(reflection, reflectedMap.sample(mUV).rgb, planarMix))
    }

    // Exact air↔water Fresnel (shader-skills water.glsl) — replaces Schlick power fit.
    const fresnel = fresnelDielectric(facing, ETA_AIR, ETA_WATER)
    // The wake selects the source of the reflection above. Even a flat
    // interface transmits light, and contact cannot change its IOR.
    const col = mix(water, reflection, fresnel).toVar()
    // Resolve the glitter from short, steep wavelets without deflecting
    // the large-scale planar reflection. Reuse the filtered bubble tile
    // (~3.6 mm per sample at 80 mm/unit). Peak extra slope per axis is 0.30 (~17°).
    const tilt = slope.add(beads.sub(0.5).mul(chop).mul(0.6))
    const facet = normalize(vec3(tilt.x.negate(), 1, tilt.y.negate()))
    const sunSpec = specularGGX(facet, view, uniforms.sun, float(0.1), float(0.02))
    // Keep incident light constant. Raising it threefold in the wake
    // clipped a solid white patch under the skier at grazing incidence.
    col.addAssign(vec3(1, 0.89, 0.68).mul(min(0.83, sunSpec).mul(0.32).mul(uniforms.sunlight)))
    col.addAssign(vec3(0.03, 0.14, 0.13).mul(max(0, point.y.mul(7.2))))
    col.assign(mix(col, col.mul(vec3(0.78, 0.9, 0.96)), max(0, point.y.negate().mul(5.4))))

    // Break the foam into fine bubbles. The field keeps a trace of the wake
    // after a crest has passed. Only the moving lips stay bright white.
    const crest = smoothstep(0.012, 0.088, point.y)
    const density = wake.a.mul(0.53).add(crest.mul(0.48))
    const froth = max(
      smoothstep(0.16, 0.92, density.mul(beads.x.add(beads.y).add(0.3))).mul(disturbed),
      rim.mul(float(0.45).add(beads.y.mul(0.46))),
    )
    col.assign(aeratedWater(col, froth, beads.y, vec3(0.81, 0.94, 1).mul(uniforms.fill)))
    const haze = float(1).sub(exp(distanceToEye.mul(distanceToEye).mul(-0.000011)))
    col.assign(mix(col, vec3(0.34, 0.56, 0.7).mul(uniforms.tint), haze.mul(disturbed.mul(0.65).add(0.04))))
    const clear = uniforms.ski.w.mul(float(1).sub(smoothstep(0.93, 1.94, tslLength(p.sub(uniforms.ski.xy)))))
    // Fade shore alpha to true zero over the snow bed so no gray plane lip remains
    // (Mac 2be634b: 0.12 floor + overhang still read as a hard clip / gray border).
    const shoreFade = mix(
      smoothstep(float(-0.2), float(0.65), edge),
      smoothstep(float(-0.08), float(0.22), edge),
      shoreCalm,
    )
    // The disturbed sheet transmits some light from the submerged skier.
    // A crash opens a wider clear patch around the impact.
    const wetBody = mix(float(0.88), float(1), max(fresnel.mul(0.72), froth))
    const restBody = mix(float(0.96), float(1), max(fresnel, froth))
    const body = mix(restBody, wetBody, disturbed).sub(clear.mul(0.33))
    const alpha = body.mul(shoreFade).mul(occlude)
    If(alpha.lessThan(0.02), () => {
      Discard()
    })
    return vec4(col, alpha)
  })()

  return material
}

function underNamed(obj, root) {
  if (!obj || !root) return false
  let node = obj
  while (node) {
    if (node === root) return true
    node = node.parent
  }
  return false
}

function mirrorPass(scene, surface, uniforms, renderer, camera, tier) {
  let spray
  const eye = new T.Vector3()
  const pass = makePlanarMirrorPass({
    scene,
    getHide() {
      spray ??= scene.getObjectByName('pondSpray')
      return [surface, spray]
    },
    trueMirror: true,
    // Reprojecting the plane cannot correct parallax above it. While
    // skimming, spend the saved flat-water ray marches on current views.
    // Preserve reuse on the ramp and with a stationary camera.
    getInterval() {
      if (uniforms.ssrWeight.value > 0 && !eye.equals(camera.position)) return 0
      return tier === 2 ? 0.012 : 0.046
    },
    getLimit: () => (tier === 2 ? 1024 : 768),
  })
  return {
    target: pass.target,
    update(time, weight) {
      uniforms.weight.value = weight
      const captured = pass.update(renderer, camera, time, {
        weight: uniforms.weight.value,
        projectionMatrix: uniforms.projection.value,
        textureUniform: uniforms.reflected,
      })
      if (captured) eye.copy(camera.position)
    },
    reset() {
      pass.reset()
    },
    dispose() {
      pass.dispose()
    },
  }
}

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {import('three').WebGLRenderer|import('three/webgpu').WebGPURenderer} options.renderer
 * @param {import('three').Camera} options.camera
 * @param {object} options.sky
 * @param {import('three').DirectionalLight} options.sun
 * @param {number} [options.tier=1]
 * @param {'webgpu'|'webgl'} [options.backend]
 * @param {boolean} [options.mobile]
 * @param {ReturnType<import('./arena.js').createArena>['arch']} [options.arch]
 * @param {Function} [options.updateBuoys]
 * @param {{entry:number,exit:number,halfWidth:number,resolution:number,hullContact:Function}} [options.channel]
 * @param {ReturnType<import('./shore-surface.js').createShoreSurface>} [options.shore] wash on the snow
 */
export function createWater(scene, { renderer, camera, sky, sun, tier = 1, backend, mobile = false, updateBuoys, arch, shore, channel }) {
  const grid = channel
    ? waveGrid(channel.entry, channel.exit, channel.halfWidth, channel.resolution)
    : pondWaveGrid(tier)
  const { width, length } = grid
  const useGpu = Boolean(renderer?.backend?.isWebGPUBackend || backend === 'webgpu')
  let field = null
  if (useGpu) {
    try {
      field = createWaveFieldGPU(renderer, grid)
    } catch (error) {
      console.warn('[lommehopp] WebGPU wave field unavailable; using CPU', error)
    }
  }
  field ||= createWaveFieldCPU(grid)
  const detail = detailMap()
  // The shore reads wave heights on the CPU. With the waves on the GPU, a
  // coarse copy of the same solver feeds it without a readback.
  const swell = shore && field.gpu ? createWaveFieldCPU(pondWaveGrid(0)) : field
  const waves = swell === field ? field : {
    disturb(...hit) {
      field.disturb(...hit)
      swell.disturb(...hit)
    },
    step() {
      field.step()
      swell.step()
    },
    upload: field.upload,
  }
  const wake = createPondWake(waves, shore && { step: (t, r) => shore.step(swell, t, r) }, channel?.hullContact)
  const gateUniforms = (channel ? [] : GATES).map((g) => uniform(new T.Vector4(g.x - g.half, g.x + g.half, -2, -2)))
  const peaksSource =
    sky?.horizon?.children.find((o) => o.material?.uniforms?.mirrored)?.material.uniforms.mirrored ??
    sky?.horizon?.children.find((o) => o.material?.mirrored)?.material?.mirrored
  const sharedPeaks = peaksSource?.isTexture ? peaksSource : peaksSource?.value
  const peaksTex = sharedPeaks || new T.DataTexture(new Uint8Array(4), 1, 1)
  if (!sharedPeaks) peaksTex.needsUpdate = true
  const reflectedPlaceholder = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  reflectedPlaceholder.needsUpdate = true
  const ssrPlaceholder = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  ssrPlaceholder.needsUpdate = true
  // Cleared view-Z stand-in (0 = background) so warmCompile never samples a live map.
  const ssrDepthPlaceholder = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType)
  ssrDepthPlaceholder.needsUpdate = true
  // The high boat chase sees the whole valley in a single planar pass.
  const mode = pondWaterReflectionMode(tier)
  const reflection = channel && mode === 'ssr' ? 'planar' : mode
  const useSsr = reflection === 'ssr'
  // The atlas and water bed were painted for Vintersol. Scale that palette
  // by the course haze in linear light, leaving the physical captures alone.
  const day = new T.Color(skyPreset('sol').haze)
  const haze = scene.fog?.color ?? day
  const tint = new T.Vector3(haze.r / day.r, haze.g / day.g, haze.b / day.b)
  const uniforms = {
    sky: sky?.uniforms?.toySky?.value ? texture(sky.uniforms.toySky.value) : null,
    tint: uniform(tint),
    fill: uniform(tint.clone().lerp(new T.Vector3(1, 1, 1), 0.2)),
    field: texture(field.map),
    size: uniform(new T.Vector2(field.cols, field.rows)),
    fieldScale: uniform(new T.Vector2(grid.dx / field.cols, -grid.ds / field.rows)),
    detail: texture(detail),
    sun: uniform(new T.Vector3()),
    sunlight: uniform(T.MathUtils.smoothstep(sun.intensity, 0.8, 3.8)),
    gates: gateUniforms,
    ski: uniform(new T.Vector4()),
    arch,
    peaks: texture(peaksTex),
    reflected: texture(reflectedPlaceholder),
    projection: uniform(new T.Matrix4()),
    weight: uniform(0),
    ssrColour: texture(ssrPlaceholder),
    ssrDepth: texture(ssrDepthPlaceholder),
    ssrViewProj: uniform(new T.Matrix4()),
    ssrNearFar: uniform(new T.Vector2(0.07, 5700)),
    ssrWeight: uniform(0),
    calm: uniform(1),
    eyeY: uniform(0),
    seconds: uniform(0),
  }
  const geometry = new T.PlaneGeometry(width, length, field.cols - 1, field.rows - 1)
  geometry.rotateX(-Math.PI / 2)
  // The plane extends equally beyond ENTRY and EXIT to soften the shore.
  geometry.translate(0, 0, -grid.entry - length / 2)
  const surface = new T.Mesh(geometry, buildWaterMaterial(uniforms, { reflection, channel }))
  surface.name = 'pondWater'
  surface.renderOrder = -5
  scene.add(surface)
  // Planar fill for kvalitet/ultra still water. Ytelse stays sky-only.
  const mirror =
    reflection === 'planar' || reflection === 'ssr'
      ? mirrorPass(scene, surface, uniforms, renderer, camera, tier)
      : null
  let spray
  // Direct canvas draws have no resolved colour or view-Z. Keep their padded capture.
  const scheduled = useSsr
    ? createScheduledOpaqueReflection({
        scene,
        tier,
        getHide() {
          spray ??= scene.getObjectByName('pondSpray')
          return [surface, spray]
        },
        getGuard: () => (tier === 2 ? 0.1 : 0.08),
      })
    : null
  const opaque = scheduled?.opaque ?? null
  let snapshot
  const bind = {
    colour: uniforms.ssrColour,
    depth: uniforms.ssrDepth,
    viewProj: uniforms.ssrViewProj.value,
    nearFar: uniforms.ssrNearFar.value,
  }
  // Depthless *Atmosphere capture + canvas blit (Metal LOM-29; fixes black mid-run sky).
  const atmosphere = makeAtmospherePass()
  if (!channel && typeof window !== 'undefined') {
    window.__LOMMEHOPP_WATER__ = { reflection, useSsr, tier, compact: Boolean(mobile) }
  }

  let lastTick = 0
  let lastRun = null
  let lastSimTime = 0
  function reset() {
    field.reset()
    if (swell !== field) swell.reset()
    shore?.reset()
    mirror?.reset()
    scheduled?.reset()
    wake.clear()
    updateBuoys?.(wake.buoys)
    lastRun = null
    uniforms.calm.value = 1
  }
  // `eyeY`: camera height as composed, before a longer lens steps back and up.
  // The shot selects the capture path, never the interface reflectance.
  function update(r, time, eyeY = camera.position.y) {
    uniforms.seconds.value = time
    uniforms.eyeY.value = eyeY
    if (lastRun && r.tick < lastTick) reset()
    lastTick = r.tick
    lastRun = r
    lastSimTime = time
    uniforms.calm.value = pondWaterCalm(r)
    uniforms.sun.value.subVectors(sun.position, sun.target.position).normalize()
    uniforms.ski.value.set(
      r.x,
      -r.s,
      r.phase === 'water' || r.crash ? 1 : 0,
      r.crash ? T.MathUtils.smoothstep((r.tick - r.crashAt) / HZ, 0.1, 0.5) : 0,
    )
    timePass('sim', () => {
      wake.update(r)
      shore?.upload()
    })
    // Keep the mirror, shadow and underwater offsets on the same buoy pose.
    if (r.entryAt || r.tick === 0) updateBuoys?.(wake.buoys, r.crash ? GATES.length : r.results?.length)
    for (let i = 0; i < gateUniforms.length; i++) {
      const left = wake.buoys[2 * i]
      const right = wake.buoys[2 * i + 1]
      gateUniforms[i].value.set(left.x, right.x, left.front, right.front)
    }
    const w = pondReflectionWeights({ tier, cameraY: eyeY, calm: uniforms.calm.value })
    uniforms.ssrWeight.value = useSsr ? w.ssr : 0
    if (mirror) timePass('mirror', () => mirror.update(time, w.planar))
    else uniforms.weight.value = 0
  }
  /**
   * Capture the sky, draw native solids, then overlay water and foreground.
   * The lens can supply the same solids to SSR before water and spray draw.
   */
  function drawPicture(renderer, frame = null, viewZ = null) {
    // Always refresh depthless atmosphere before any canvas/opaque path.
    timePass('atmosphere', () => {
      atmosphere.capture(renderer, scene, camera)
      atmosphere.aimSun(
        camera,
        sky.uniforms.solar.value,
        sky.uniforms.night.value,
        sky.uniforms.weather.value.x,
      )
    })
    const drawCheapPicture = () => {
      timePass('picture', () => {
        renderer.setRenderTarget(frame)
        atmosphere.blit(renderer, { focus: !!frame })
        const prevAutoClear = renderer.autoClear
        try {
          renderer.autoClear = false
          renderer.render(scene, camera)
        } finally {
          renderer.autoClear = prevAutoClear
        }
      })
      return false
    }
    if (!useSsr || !scheduled || !opaque) {
      return drawCheapPicture()
    }

    if (!viewZ && uniforms.ssrWeight.value > 0) {
      timePass('opaque', () => {
        scheduled.update(
          renderer,
          camera,
          lastSimTime,
          bind,
          { weight: uniforms.ssrWeight.value, run: lastRun },
        )
      })
    }

    if (
      pondWaterPicturePath({
        useSsr,
        ssrWeight: uniforms.ssrWeight.value,
        hasCapture: Boolean(viewZ || opaque.hasCapture),
      }) === 'cheap'
    ) {
      return drawCheapPicture()
    }

    timePass('picture', () => {
      spray ??= scene.getObjectByName('pondSpray')
      renderer.setRenderTarget(frame)
      // Keep the native solids after the sky blit for the full-resolution skyline.
      atmosphere.blit(renderer, { focus: !!frame })
      const nativeHidden = []
      for (const obj of [surface, spray]) {
        if (obj?.visible) {
          obj.visible = false
          nativeHidden.push(obj)
        }
      }
      const nativeAutoClear = renderer.autoClear
      try {
        renderer.autoClear = false
        renderer.render(scene, camera)
      } finally {
        renderer.autoClear = nativeAutoClear
        for (const obj of nativeHidden) obj.visible = true
      }

      if (viewZ && uniforms.ssrWeight.value > 0) {
        snapshot ??= makeFrameReflection(frame, viewZ)
        snapshot.capture(renderer, camera, frame, viewZ, bind)
      }

      const rider = scene.getObjectByName('pondRider')
      const buoys = scene.getObjectByName('pondBuoys')
      // Keep the depthless approach over the snow bed. From contact
      // through rollout the native rider depth already splits the ski
      // at the moving waterline, including a dip before a crash.
      const redrawRider = !lastRun?.entryAt && !lastRun?.crash
      const overlay = []
      const solids = []
      scene.traverse((obj) => {
        if (!obj.visible || !isSceneDrawable(obj)) return
        if (
          obj === surface || obj.name === 'pondBank' || obj.name === 'pondPaceSki' ||
          underNamed(obj, spray) || underNamed(obj, buoys) || (redrawRider && underNamed(obj, rider))
        ) {
          overlay.push(obj)
          return
        }
        solids.push(obj)
        obj.visible = false
      })
      const prevAutoClear = renderer.autoClear
      // WebGPURenderer reads LightShadow.autoUpdate. Reuse the native solids'
      // shadow map while the shadow casters are hidden in both overlays.
      const shadows = sun.shadow.autoUpdate
      const depthTest = surface.material.depthTest
      const depthWrite = surface.material.depthWrite
      const surfaceVisible = surface.visible
      try {
        // Depth-test the sheet against the solids without changing any
        // rider materials. Keep gates and spray in the second overlay.
        surface.material.depthTest = !redrawRider
        surface.material.depthWrite = false
        sun.shadow.autoUpdate = false
        renderer.autoClear = false
        for (const obj of overlay) {
          if (obj !== surface) obj.visible = false
        }
        renderer.render(scene, camera)
        surface.visible = false
        for (const obj of overlay) {
          if (obj !== surface) obj.visible = true
        }
        renderer.render(scene, camera)
      } finally {
        surface.visible = surfaceVisible
        renderer.autoClear = prevAutoClear
        sun.shadow.autoUpdate = shadows
        surface.material.depthTest = depthTest
        surface.material.depthWrite = depthWrite
        for (const obj of overlay) obj.visible = true
        for (const obj of solids) obj.visible = true
      }
    })
    return true
  }
  function dispose() {
    scene.remove(surface)
    geometry.dispose()
    surface.material.dispose()
    field.dispose?.()
    if (!field.gpu) field.map.dispose()
    if (swell !== field) swell.map.dispose()
    detail.dispose()
    mirror?.dispose()
    snapshot?.dispose()
    scheduled?.dispose()
    atmosphere.dispose()
    if (!sharedPeaks) peaksTex.dispose()
    reflectedPlaceholder.dispose()
    ssrPlaceholder.dispose()
    ssrDepthPlaceholder.dispose()
  }
  return { update, drawPicture, reset, dispose, field, useSsr, reflection }
}
