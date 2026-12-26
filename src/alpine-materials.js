import { CONTACT_ACROSS, CONTACT_ALONG } from './ski-contact.js'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  vec4,
  mat2,
  attribute,
  texture,
  textureSize,
  textureLevel,
  modelWorldMatrixInverse,
  positionLocal,
  positionWorld,
  normalLocal,
  normalWorld,
  normalWorldGeometry,
  cameraPosition,
  varying,
  dFdx,
  dFdy,
  fwidth,
  normalize,
  length,
  cross,
  mix,
  max,
  min,
  abs,
  clamp,
  smoothstep,
  exp,
  pow,
  sin,
  cos,
  atan,
  acos,
  asin,
  floor,
  fract,
  sign,
  select,
  dot,
  sqrt,
  and,
  mod,
  log2,
  all,
  lessThan,
  greaterThanEqual,
  vertexColor,
} from 'three/tsl'
import {
  hash12,
  valueNoise,
  valueNoiseD,
  fb,
  fb3,
  ridge,
  phaseHG,
  sunDisk,
  heightFog,
  airColor,
  skyGrade,
  valleyMist,
} from './gpu/noise.js'
import {
  snowSideGrain,
  snowWindGradient,
  snowBankLight,
  snowClumps,
  snowGlitter,
  snowSkyLight,
  snowSunLight,
  horizonSnowAccent,
} from './gpu/snow-surface.js'
import { grooveShadow, skiTrack } from './gpu/ski-track.js'
import { SnowLightingModel, useLightingModel } from './gpu/surface-lighting.js'
import { lightning, lightningEnabled, stormSnow, stormUniform } from './gpu/lightning.js'
import { pageSearch } from './graphics.js'
import { aurora } from './gpu/aurora.js'
import { calderaMap } from './gpu/caldera.js'
import { terrainNormalView } from './gpu/terrain-normal.js'
import { LENGTH, METRE } from './physics.js'
import { EDGE } from './jump.js'
import { venue } from './jump-hills.js'

/**
 * Horizon / piste NodeMaterials for WebGPURenderer.
 * Replaces ShaderMaterial + MeshLambertMaterial.onBeforeCompile in alpine.js.
 */

function skyDomeFragment(sky, seconds) {
  const storm = lightningEnabled(pageSearch()) ? stormUniform(seconds) : null
  // sky.scatterMap is already a TSL texture() node from makeSky.
  const scatterMap = sky.scatterMap
  return Fn(() => {
    // View ray in world space so a yawed / lifted dome still meets the lighting sun.
    const d = normalize(positionWorld.sub(cameraPosition))
    const px = max(length(dFdx(d)), length(dFdy(d)))
    const daylight = sky.daylight
    const night = sky.night
    const weather = sky.weather
    const solar = sky.solar
    const lunar = sky.lunar
    const radii = sky.radii

    const headingDot = clamp(
      dot(normalize(vec2(d.x, d.z)), normalize(vec2(daylight.x, daylight.z))),
      -1,
      1,
    )
    const theta = acos(headingDot)
    const mu = clamp(dot(d, daylight), -1, 1)
    const point = vec2(theta.div(Math.PI), sqrt(max(0, d.y)))
    const enc = scatterMap.sample(point).rgb
    const energy = enc.mul(enc).div(max(vec3(0.001), float(1).sub(enc.mul(enc))))

    const uvCloud = d.xz.div(max(d.y.add(0.145), 0.01)).add(vec2(seconds.mul(-0.0031), 0))
    const bank = fb3(uvCloud.mul(2.11))
    const f = fb(uvCloud.mul(vec2(1.19, 3.63)).add(bank.mul(0.67)))
    const wisps = smoothstep(0.5, 0.86, f).mul(smoothstep(-0.04, 0.13, d.y))

    const c = vec3(0).toVar()
    If(night.lessThan(0.5), () => {
      const exposed = energy.mul(vec3(0.74, 1.01, 1.66)).add(vec3(0.008, 0.036, 0.085))
      c.assign(exposed.div(float(1).add(exposed)))
      c.assign(mix(c, vec3(0.945, 0.832, 0.72), float(0.44).mul(float(1).sub(smoothstep(-0.02, 0.19, d.y)))))
      c.assign(skyGrade(c, d, f, weather))

      // Thin edges transmit light while deeper banks shade their own bases.
      // Reuse the slow wind field and its finer warp, including at low quality.
      const dawn = max(weather.y, 0)
      const density = f.mul(0.68).add(bank.mul(0.32)).add(weather.x.mul(0.11))
      const cover = smoothstep(0.415, 0.59, density).mul(smoothstep(-0.02, 0.18, d.y))
      const backlit = smoothstep(-0.15, 0.9, mu)
      const silver = smoothstep(0.49, 0.72, density).oneMinus().mul(float(0.58).add(backlit.mul(0.42)))
      const shade = mix(vec3(0.35, 0.48, 0.66), vec3(0.34, 0.22, 0.36), dawn)
      const sunward = mix(vec3(1.09, 1.04, 0.99), vec3(1.38, 0.63, 0.31), dawn)
      const cloud = mix(shade, sunward, silver.mul(weather.x.mul(-0.54).add(1)))
      c.assign(mix(c, cloud, cover.mul(0.86).mul(min(weather.y, 0).add(1))))
      // Corona and disc share `solar` (kept equal to daylight). Physical
      // radii.x vanished on the washed lobby sky, so the readable floor stays.
      const clear = float(1).sub(weather.x)
      const discClear = float(1).sub(smoothstep(float(0.42), float(0.72), weather.x))
      const sunMu = clamp(dot(d, solar), -1, 1)
      c.addAssign(
        clear
          .mul(discClear)
          .mul(vec3(1, 0.78, 0.48))
          .mul(
            phaseHG(mu, float(0.55))
              .mul(0.042)
              .add(phaseHG(mu, float(0.82)).mul(0.022))
              .add(phaseHG(mu, float(0.94)).mul(0.01)),
          ),
      )
      c.addAssign(
        clear
          .mul(discClear)
          .mul(vec3(1, 0.86, 0.58))
          .mul(phaseHG(sunMu, float(0.9)).mul(0.04).add(phaseHG(sunMu, float(0.97)).mul(0.018))),
      )
      // Warm solar disc. Overcast / snow hide the core so cloud does not keep a
      // pale blob. Limb darkening stays inside sunDisk. No dark surround.
      const discR = max(radii.x.mul(3.1), float(0.0135))
      const disc = sunDisk(d, solar, discR, px)
      const discW = max(disc.x, max(disc.y, disc.z)).mul(discClear)
      c.assign(mix(c, vec3(1.55, 1.36, 0.92), discW))
      c.addAssign(
        pow(discClear, 3)
          .mul(vec3(1.35, 0.98, 0.46))
          .mul(sunDisk(d, solar, discR.mul(1.55), px))
          .mul(float(1).sub(discW))
          .mul(float(1).sub(wisps.mul(0.35))),
      )
      if (storm) {
        // Keep the bolt out of other weather when the player changes the preset.
        If(weather.x.greaterThan(0.8).and(weather.z.lessThan(0.5)), () => {
          c.assign(lightning(d, px, c, f, storm))
        })
      }
    }).Else(() => {
      c.assign(vec3(0.0018, 0.004, 0.014).add(vec3(0.024, 0.073, 0.194).mul(float(1).sub(exp(energy.mul(-0.61))))))
      c.addAssign(vec3(0.008, 0.023, 0.042).mul(exp(max(0, d.y).mul(-8))))
      const sp = d.xz.div(float(1).add(d.y)).mul(310)
      const star = hash12(sp)
      const blur = max(0.1, px.mul(146))
      const q = fract(sp).sub(0.5)
      c.addAssign(
        smoothstep(0.971, 0.999, star)
          .mul(exp(dot(q, q).negate().div(blur.mul(blur).mul(0.39))))
          .mul(float(1).sub(wisps))
          .mul(smoothstep(0.02, 0.19, d.y))
          .mul(vec3(0.63, 0.78, 1))
          .mul(min(1, float(0.185).div(blur))),
      )
      c.assign(mix(c, vec3(0.057, 0.102, 0.192), wisps.mul(0.47)))
      c.addAssign(aurora(d, seconds, wisps))
      const dist = length(d.sub(lunar))
      const uAxis = normalize(cross(lunar, vec3(0, 1, 0)))
      const vAxis = cross(uAxis, lunar)
      const xy = vec2(dot(d, uAxis), dot(d, vAxis)).div(radii.y)
      const incident = vec3(dot(solar, uAxis), dot(solar, vAxis), dot(solar, lunar).negate())
      const disk = float(1).sub(smoothstep(radii.y.sub(px.mul(0.69)), radii.y.add(px.mul(0.69)), dist))
      const r2 = dot(xy, xy)
      const moonN = vec3(xy, sqrt(max(float(1).sub(r2), 0)))
      const phase = max(dot(moonN, incident), 0)
      const rock = float(0.79).add(fb3(xy.mul(3.7)).mul(0.47))
      c.addAssign(vec3(0.49, 0.68, 1).mul(exp(dist.mul(-95)).mul(0.37).add(exp(dist.mul(-17)).mul(0.104))))
      c.assign(
        mix(
          c,
          vec3(0.056, 0.072, 0.11).add(vec3(2.96, 2.87, 2.6).mul(sqrt(phase)).mul(rock)),
          disk.mul(float(1).sub(wisps.mul(0.56))).mul(float(1).sub(smoothstep(1, 1.01, r2))),
        ),
      )
    })
    return vec4(c, 1)
  })()
}

// The terrain already has height fog. Keep nearby faces in cool diffuse
// light and let the same fog lift distant ridges into the snow cloud.
function horizonWeather(col, weather, fog) {
  const snowCloud = mix(vec3(0.28, 0.37, 0.47), vec3(0.63, 0.72, 0.82), fog)
  const haze = mix(vec3(0.771, 0.829, 0.895), snowCloud, weather.z)
  // The base haze already represents 1 - exp(-tau). A second layer
  // of the same optical depth covers only the overcast fraction.
  // Retain the separate whiteout art direction during snowfall.
  const cover = weather.x.mul(mix(fog, 0.55, weather.z))
  return mix(col, haze, cover).mul(mix(vec3(1), vec3(0.56, 0.55, 0.8), max(weather.y.negate(), 0)))
}

function summitFragment(sky, seconds, layer) {
  const storm = lightningEnabled(pageSearch()) ? stormUniform(seconds) : null
  const basalt = texture(calderaMap('basalt'))
  return Fn(() => {
    const p = positionLocal
    const nv = normalLocal
    // The park yaws and offsets the peaks. Keep the procedural normals local
    // and bring the light (direction) and camera (point) into that same frame.
    const light = varying(sky.daylight.transformDirection(modelWorldMatrixInverse))
    const eye = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz)
    const ray = p.sub(eye)
    const view = normalize(ray)
    const face = normalize(cross(dFdx(p), dFdy(p)))
    // Prefer smooth vertex normals — face blend was reading as distant peak facets.
    const normal = normalize(mix(face.mul(sign(face.y)), nv.mul(sign(nv.y)), 0.96))
    const uv = p.xz.add(vec2(0.41, 1.1).mul(p.y)).mul(0.064)
    const grit = fb(uv.mul(vec2(0.86, 0.36)))
    const cut = ridge(uv.mul(0.4).add(grit.mul(0.5)))
    const bedding = p.y.add(p.x.mul(0.22)).add(p.z.mul(0.11)).add(grit.mul(6))
    const planes = vec2(float(0.1).mul(p.x.add(p.z)), bedding.mul(0.58))
    // R rotation
    const Rp = vec2(planes.x.mul(0.8).add(planes.y.mul(0.6)), planes.x.mul(-0.6).add(planes.y.mul(0.8)))
    const n = valueNoiseD(Rp.add(cut))
    // Let the mip chain soften the small fissures on the distant ridges.
    const cleft = basalt.sample(uv.mul(vec2(0.115, 0.069)).add(cut.mul(0.038))).a
    const seams = smoothstep(0.22, 0.73, n.x.mul(0.71).add(cleft.mul(0.29)))
    const slope = normal.y
      .add(grit.sub(0.5).mul(0.58))
      .add(cut.sub(0.69).mul(0.34))
      .add(seams.mul(0.17))
    const snow = smoothstep(0.48, 0.67, slope.add(clamp(p.y.mul(0.00051), -0.19, 0.09)))
    const nrm = normalize(normal.add(float(0.22).sub(snow.mul(0.13)).mul(vec3(n.y, n.z, n.y.mul(-0.45)))))
    const beam = dot(nrm, light)
    const side = smoothstep(-0.18, 0.35, beam.add(grit.mul(0.36)).sub(0.16))
    const skyAmt = clamp(float(0.39).add(nrm.y.mul(0.55)).add(float(0.68).mul(grit.sub(0.47))), 0.21, 1)
    const stone = mix(vec3(0.06, 0.126, 0.211), vec3(0.572, 0.51, 0.46), float(0.11).add(side.mul(0.63)).add(seams.mul(0.26)))
      .mul(cleft.sub(0.5).mul(0.95).add(1))
    const frost = mix(vec3(0.39, 0.542, 0.746).add(grit.mul(0.12)), vec3(1.08, 1.006, 0.91), side)
    // Stronger crevice AO on rock/snow contact (reference cliffs).
    const crevice = float(1).sub(snow).mul(float(0.18).add(seams.mul(0.22))).mul(float(1).sub(side.mul(0.35)))
    const col = mix(stone, frost, snow)
      .mul(float(0.78).add(skyAmt.mul(0.22)))
      .mul(float(1).sub(crevice))
      .toVar()
    If(layer.greaterThan(1.5), () => {
      col.assign(
        mix(
          vec3(0.037, 0.113, 0.177).mul(float(0.66).add(grit)),
          frost.mul(0.83),
          smoothstep(0.67, 0.99, slope).mul(0.77).add(grit.mul(0.19)),
        ),
      )
    })
    If(sky.night.greaterThan(0.5), () => {
      col.assign(col.mul(mix(vec3(0.125, 0.186, 0.305), vec3(0.348, 0.499, 0.708), side.mul(0.74))))
    })
    // Accents before aerial fog so rim/sparkle fade with distance (avoids re-clipping peaks).
    col.assign(horizonSnowAccent(col, nrm, view, light, sky.night, snow, grit))
    const fog = heightFog(view, length(ray), float(0.000122), float(0.0061))
    // A rolling inversion settles below the crests. Warm the elevated,
    // sun-facing snow before the cold valley air obscures the lower slopes.
    const mist = fb3(vec2(uv.x.mul(0.15).sub(seconds.mul(0.024)), p.y.mul(0.036)))
    const level = view.y.add(mist.sub(0.5).mul(0.17))
    const inversion = smoothstep(-0.19, 0.05, level).oneMinus()
    const morning = max(sky.weather.y, 0)
    const glow = smoothstep(-0.09, 0.095, level).mul(side).mul(morning)
    col.mulAssign(mix(vec3(1), vec3(1.38, 0.69, 0.43), glow))
    const air = airColor(view, light, sky.night)
    const valley = mix(air, vec3(0.39, 0.46, 0.75), morning.mul(inversion).mul(0.68))
    col.assign(mix(col, valley, min(0.93, fog.add(inversion.mul(0.43)))))
    if (storm) {
      If(sky.night.lessThan(0.5).and(sky.weather.x.greaterThan(0.8)).and(sky.weather.z.lessThan(0.5)), () => {
        col.addAssign(stormSnow(normalize(positionWorld.sub(cameraPosition)), storm, snow))
      })
    }
    return vec4(horizonWeather(col, sky.weather, fog), 1)
  })()
}

function coastFragment(sky, seconds, strata) {
  const strataMap = texture(strata)
  const basalt = texture(calderaMap('basalt'))
  const reliefAttr = attribute('shelter', 'vec2')
  return Fn(() => {
    const p = positionLocal
    const nv = normalLocal
    const relief = reliefAttr
    const view = normalize(p)
    const normal = normalize(nv).mul(sign(nv.y))
    const wall = vec2(atan(p.x, p.z.negate()), atan(p.y, length(p.xz))).add(2.7)
    const fold0 = wall.mul(vec2(22, 13))
    const warp = fb3(fold0.mul(0.39))
    const fold = fold0.add(vec2(1.5, -0.9).mul(warp.sub(0.5)))
    const seam = valueNoise(fold)
    const fault = wall
      .add(vec2(0.014, 0.007).mul(warp.sub(0.5)))
      .add(vec2(0.003, -0.002).mul(seam.sub(0.5)))
    const m1 = mat2(2.7, -3.6, 1.1, 7.4)
    const m2 = mat2(8, 2.4, -3, 4)
    const m3 = mat2(6, -3, 1.1, 11)
    const m4 = mat2(4.6, 1.5, -0.73, 1.5)
    const shelf = strataMap.sample(m1.mul(fault))
    // Keep the large folded shelves but take the fractures and their
    // slopes from one mineral sample, replacing the second granite octave.
    const cleft = basalt.sample(m2.mul(fault))
    let strataUV = m3.mul(fault)
    strataUV = vec2(
      strataUV.x,
      strataUV.y.add(float(0.24).mul(sin(wall.x.mul(7)))).add(float(0.025).mul(shelf.x.sub(0.5))).add(float(0.056).mul(seam.sub(0.5))),
    )
    const beds = strataMap.sample(strataUV)
    const fine = shelf.x
    const crag = cleft.a
    const grit = float(0.17).mul(seam).add(fine.mul(0.32)).add(crag.mul(0.29)).add(beds.x.mul(0.22))
    const basin = relief.x.sub(0.5)
    const height = p.y.add(394)
    const line = smoothstep(8, 298, height.add(basin.mul(118)).add(float(158).mul(warp.sub(0.52))))
    let hold = normal.y
      .mul(0.69)
      .add(line.mul(0.38))
      .add(basin.mul(0.36))
      .add(float(0.72).mul(grit.sub(0.48)))
      .add(normal.x.mul(0.08))
      .sub(float(0.19).mul(shelf.z.sub(0.5)))
      .sub(float(0.26).mul(beds.z.sub(0.5)))
    const chute = strataMap.sample(m4.mul(fault)).x
    hold = hold.sub(
      smoothstep(110, 245, height)
        .mul(float(1).sub(smoothstep(330, 470, height)))
        .mul(float(0.067).add(float(0.16).mul(smoothstep(0.4, 0.69, chute)))),
    )
    let snow = smoothstep(0.61, 0.685, hold).mul(
      smoothstep(26, 134, height.add(basin.mul(52)).add(float(145).mul(grit.sub(0.48)))),
    )
    const cap = float(1)
      .sub(smoothstep(0.008, 0.054, relief.y.add(float(0.019).mul(warp.sub(0.5)))))
      .mul(smoothstep(195, 370, height))
    snow = max(snow, cap)
    const reliefSlope = shelf.yz.add(cleft.rg).add(beds.yz.mul(0.8)).sub(1.4)
    const tangent = normalize(vec3(view.z.negate(), 0, view.x))
    const facets = tangent.mul(reliefSlope.x).add(vec3(0, reliefSlope.y, 0)).mul(float(1.48).sub(snow.mul(1.07)))
    const n = normalize(normal.add(facets))
    const sun = smoothstep(-0.08, 0.44, dot(n, sky.daylight).sub(basin.mul(0.52)).add(float(0.12).mul(fine.sub(0.5))))
    const face = clamp(float(0.5).add(n.y.mul(0.43)).sub(basin.mul(0.37)).add(float(0.39).mul(grit.sub(0.5))), 0.15, 1)
    const shade = mix(vec3(0.088, 0.154, 0.222), vec3(0.29, 0.37, 0.46), face)
    let stone = mix(shade, vec3(0.59, 0.55, 0.52), sun.mul(0.59)).mul(float(0.73).add(grit.mul(0.5)))
    let frost = mix(vec3(0.4, 0.57, 0.78).mul(float(0.81).add(face.mul(0.33))), vec3(1.09, 1.035, 0.96), sun)
    frost = frost.add(vec3(-0.035, 0.05, 0.09).mul(cap).mul(float(1).sub(sun)))
    let tree = smoothstep(0.57, 0.82, normal.y.add(grit.mul(0.27))).mul(float(1).sub(line))
    tree = tree
      .mul(smoothstep(0.32, 0.63, warp.add(float(0.29).mul(fine.sub(0.5))).add(float(0.35).mul(crag.sub(0.5)))))
      .mul(smoothstep(1, 13, height))
    stone = mix(stone, vec3(0.044, 0.097, 0.111).mul(float(0.54).add(crag.mul(0.9))), tree)
    const col = mix(stone, frost, snow).mul(float(0.86).add(face.mul(0.18))).toVar()
    const ledge = crag.mul(0.34).add(fine.mul(0.24)).add(beds.x.mul(0.26)).add(shelf.w.mul(0.16))
    const occlusion = smoothstep(0.14, 0.5, beds.x.add(float(0.23).mul(shelf.x.sub(0.5))))
    col.assign(col.mul(mix(float(0.77).add(occlusion.mul(0.23)), float(1), snow.mul(0.9))))
    col.assign(col.mul(float(1).add(float(1.04).sub(snow.mul(0.68)).mul(ledge.sub(0.48)))))
    col.assign(col.mul(float(0.69).add(float(0.31).mul(smoothstep(0, 18, height)))))
    col.assign(col.mul(mix(vec3(1), vec3(1.26, 0.79, 0.66), max(sky.weather.y, 0).mul(sun))))
    If(sky.night.greaterThan(0.5), () => {
      col.assign(col.mul(mix(vec3(0.12, 0.19, 0.34), vec3(0.36, 0.51, 0.75), sun)))
    })
    // Accents before aerial fog so coastal frost sparkle does not re-blow distant ridges.
    col.assign(horizonSnowAccent(col, n, view, sky.daylight, sky.night, snow, grit))
    const fog = heightFog(view, length(p), float(0.000149), float(0.0028))
    col.assign(mix(col, airColor(view, sky.daylight, sky.night), min(0.94, fog.add(0.014))))
    col.assign(valleyMist(col, p, seconds, sky.weather, sky.night))
    return vec4(horizonWeather(col, sky.weather, fog), 1)
  })()
}

function fjordFragment(sky, seconds, mirrored) {
  const mirrorMap = texture(mirrored)
  return Fn(() => {
    const p = positionLocal
    const ray = normalize(p)
    // textureSize returns uvec2 — cast to float before arithmetic with literals.
    const size = vec2(textureSize(mirrorMap, 0))
    const az = (r, width) => {
      const a = atan(r.x, r.z.negate()).div(3.6).add(0.5)
      return a.mul(width.sub(1)).add(0.5).div(width)
    }
    const coast = textureLevel(mirrorMap, vec2(az(ray, size.x), float(0.5).div(size.y)), 0).rg
    const shore = dot(coast, vec2(256, 1)).mul(255 / 16).sub(length(p.xz))
    const openWater = select(shore.lessThan(0), float(1), smoothstep(0, 77, shore))
    const footprint = max(abs(dFdx(p.xz)), abs(dFdy(p.xz)))
    const gust = valueNoise(p.xz.mul(vec2(0.007, 0.016)).sub(seconds.mul(vec2(0.023, 0.034))))
    const wind = vec2(0.027, 0.076)
    const streak = valueNoiseD(p.xz.mul(wind).add(vec2(gust, gust.mul(0.5).sub(seconds.mul(0.083)))))
    const resolved = float(1).sub(smoothstep(0.25, 0.85, length(footprint.mul(wind))))
    const chop = vec2(0.071, 0.17)
    const swell = vec2(0.019, 0.036)
    let tilt = vec2(0.007, 0.016)
      .mul(valueNoiseD(p.xz.mul(chop).add(seconds.mul(vec2(0.13, -0.27))).add(gust)).yz)
      .mul(float(1).sub(smoothstep(0.18, 0.65, length(footprint.mul(chop)))))
    tilt = tilt.add(
      vec2(0.006, 0.007)
        .mul(valueNoiseD(p.xz.mul(swell).add(seconds.mul(vec2(-0.058, 0.086)))).yz)
        .mul(float(1).sub(smoothstep(0.14, 0.59, length(footprint.mul(swell))))),
    )
    tilt = tilt.add(vec2(0.003, 0.007).mul(streak.yz).mul(resolved))
    tilt = tilt.mul(float(0.6).add(gust.mul(1.35))).mul(float(0.36).add(openWater.mul(0.64)))
    const normal = normalize(vec3(tilt.x, 1, tilt.y))
    const r = ray.reflect(normal)
    const elevation = asin(clamp(r.y, 0, 1))
    const uv = vec2(az(r, size.x), max(1, elevation.mul(size.y.sub(1)).add(1)).add(0.5).div(size.y))
    const blur = float(0.006)
      .add(gust.mul(0.017))
      .add(float(1).sub(resolved).mul(0.031))
      .mul(float(0.45).add(openWater.mul(0.55)))
    const lod = max(0, log2(float(1).add(blur.mul(size.y))))
    const side = vec2(0, blur)
    const hit = textureLevel(mirrorMap, uv, lod)
      .mul(0.5)
      .add(textureLevel(mirrorMap, uv.sub(side), lod).mul(0.25))
      .add(textureLevel(mirrorMap, uv.add(side), lod).mul(0.25))
    const terrain = hit.rgb.div(max(hit.a, 0.001))
    const xz = terrain.rg.mul(2).sub(1)
    const face = vec3(xz.x, sqrt(max(0, float(1).sub(dot(xz, xz)))), xz.y)
    const light = smoothstep(-0.08, 0.44, dot(face, sky.daylight))
    const rock = mix(vec3(0.12, 0.19, 0.25), vec3(0.46, 0.46, 0.45), light)
    const snow = mix(vec3(0.42, 0.54, 0.74), vec3(1, 0.97, 0.92), light)
    let land = mix(rock, snow, terrain.b).mul(mix(vec3(1), vec3(0.24, 0.35, 0.54), sky.night))
    land = land.mul(mix(vec3(1), vec3(1.26, 0.79, 0.66), max(sky.weather.y, 0).mul(light)))
    let skyCol = skyGrade(airColor(r, sky.daylight, sky.night), r, sky.weather.x, sky.weather)
    land = mix(land, airColor(r, sky.daylight, sky.night), float(0.32).mul(float(1).sub(resolved)))
    let reflection = mix(skyCol, land, hit.a)
    reflection = reflection.mul(mix(vec3(0.75, 0.84, 0.98), vec3(1), hit.a))
    const sun = pow(max(dot(r, sky.daylight), 0), 690)
    reflection = reflection.add(
      mix(vec3(1, 0.86, 0.63), vec3(0.24, 0.34, 0.52), sky.night)
        .mul(sun)
        .mul(float(1).sub(sky.weather.x))
        .mul(float(1).sub(hit.a)),
    )
    let deep = mix(vec3(0.014, 0.155, 0.253), vec3(0.012, 0.054, 0.092), sky.night)
    deep = deep
      .mul(float(0.57).add(openWater.mul(0.43)))
      .mul(float(0.81).add(gust.mul(0.38)).add(float(0.18).mul(streak.x.sub(0.5)).mul(resolved)))
    const ci = clamp(dot(ray, normal).negate(), 0, 1)
    const eta = float(1.333)
    const ct = sqrt(float(1).sub(float(1).sub(ci.mul(ci)).div(eta.mul(eta))))
    const rs = ci.sub(eta.mul(ct)).div(ci.add(eta.mul(ct)))
    const rp = eta.mul(ci).sub(ct).div(eta.mul(ci).add(ct))
    const f = float(0.5).mul(rs.mul(rs).add(rp.mul(rp)))
    // Fresnel partitions linear radiance. RMS would add a positive bias
    // wherever a bright reflection meets the dark water body.
    const col = mix(deep, reflection, f)
      .mul(float(0.82).add(float(0.18).mul(smoothstep(0, 12, abs(shore)))))
      .toVar()
    const cold = max(sky.night, sky.weather.x)
    If(and(cold.greaterThan(0), and(greaterThanEqual(shore, 0), shore.lessThan(72))), () => {
      const iceUV = vec2(p.x.mul(0.8).add(p.z.mul(0.6)), p.x.mul(-0.6).add(p.z.mul(0.8))).mul(0.036)
      const raft = fb3(iceUV.mul(0.55))
      const rime = valueNoise(iceUV.mul(2.7))
      const rim = float(1).sub(smoothstep(0.12, 0.62, shore.div(66).add(0.39).sub(raft)))
      const frost = smoothstep(0.49, 0.72, raft.mul(0.7).add(rime.mul(0.3)))
      const ice = mix(vec3(0.17, 0.4, 0.49), vec3(0.8, 0.88, 0.95), frost).mul(
        mix(vec3(1), vec3(0.16, 0.25, 0.38), sky.night),
      )
      col.assign(mix(col, ice, rim.mul(0.8).mul(cold)))
    })
    const fog = heightFog(ray, length(p), float(0.00011), float(0.0036))
    col.assign(mix(col, airColor(ray, sky.daylight, sky.night), min(0.94, fog)))
    col.assign(valleyMist(col, p, seconds, sky.weather, sky.night))
    return vec4(horizonWeather(col, sky.weather, fog), 1)
  })()
}

/**
 * Horizon NodeMaterials bake their own air / height fog (and swash-style
 * aerial perspective on ridges/water). They must not also take scene FogExp2:
 * NodeMaterial defaults fog=true (ShaderMaterial was false), and a 5350 m
 * dome at clear-day density ~0.01 fully washes to fog colour — whiteout with
 * no horizon. Keep fog off so sky and ridgelines stay readable.
 */
function atmosphereMaterial(name) {
  const mat = new T.NodeMaterial()
  mat.name = name
  mat.fog = false
  return mat
}

export function makeSkyDomeMaterial(skyUniforms, seconds) {
  const mat = atmosphereMaterial('skyDomeAtmosphere')
  mat.side = T.BackSide
  // Direct views draw the dome first. The film path composites a separate sky capture.
  mat.depthTest = false
  mat.depthWrite = false
  mat.fragmentNode = skyDomeFragment(skyUniforms, seconds)
  return mat
}

export function makeSummitMaterial(skyUniforms, seconds, layer) {
  const mat = atmosphereMaterial('summitAtmosphere')
  mat.side = T.DoubleSide
  mat.fragmentNode = summitFragment(skyUniforms, seconds, layer)
  return mat
}

export function makeCoastMaterial(skyUniforms, seconds, strata) {
  const mat = atmosphereMaterial('coastAtmosphere')
  mat.fragmentNode = coastFragment(skyUniforms, seconds, strata)
  return mat
}

export function makeFjordMaterial(skyUniforms, seconds, mirrored) {
  const mat = atmosphereMaterial('fjordAtmosphere')
  mat.fragmentNode = fjordFragment(skyUniforms, seconds, mirrored)
  // Exposed for rush water / ice / world lookups (replaces uniforms.mirrored).
  mat.mirrored = mirrored
  return mat
}

/**
 * Snow piste: MeshLambertNodeMaterial with bed imprint + ice/powder albedo,
 * wind-ridge normals, facet glitter, soft SSS wrap, and ice GGX glaze.
 */
export function makePisteMaterial({
  skyUniforms,
  contactPoint,
  bedOrigin,
  bedMap,
  jump,
  free,
  endless,
  gateX,
  trackRows,
}) {
  const bedTex = texture(bedMap)
  // Color attribute packs ice/powder/rut — not RGB. Keep vertexColors off so
  // NodeMaterial does not multiply colorNode by those channels again (green snow / blue trails).
  const mat = new T.MeshLambertNodeMaterial()

  const wp = varying(vec3(), 'wp')

  mat.positionNode = Fn(() => {
    const pos = positionLocal.toVar()
    If(bedOrigin.z.greaterThan(0), () => {
      const uv = pos.xz.sub(bedOrigin.xy).mul(bedOrigin.z).add(vec2(0.5 / 512))
      const border = min(min(uv.x, uv.y), min(float(1).sub(uv.x), float(1).sub(uv.y)))
      const h = select(border.lessThanEqual(0), vec2(0), bedTex.sample(uv).rg.mul(0.1275).mul(smoothstep(0, 0.025, border)))
      pos.y.addAssign(h.y.sub(h.x))
    })
    wp.assign(pos)
    return pos
  })()

  const vColor = vertexColor()
  // Specialize jump / race-gate marks at material build — freeride never pays those branches.
  const includeJumpMarks = !!jump
  const includeGateMarks = !free && !jump && !endless
  const gate = float(gateX)

  function bedSample(p) {
    const uv = p.sub(bedOrigin.xy).mul(bedOrigin.z).add(vec2(0.5 / 512))
    const border = min(min(uv.x, uv.y), min(float(1).sub(uv.x), float(1).sub(uv.y)))
    return select(border.lessThanEqual(0), vec2(0), bedTex.sample(uv).rg.mul(0.1275).mul(smoothstep(0, 0.025, border)))
  }

  // Evaluated once per pixel and shared by the normal, the albedo and the light.
  const footprint = max(length(dFdx(wp.xz)), length(dFdy(wp.xz))).toVar()
  const micro = snowWindGradient(wp.xz, vColor.x, vColor.y, footprint).toVar()
  // Past about 30 degrees the flat tile stretches; hand over to the side views.
  const steep = smoothstep(0.88, 0.7, normalWorldGeometry.y).toVar()
  const sides = snowSideGrain(wp, normalWorldGeometry, steep).toVar()
  const track = skiTrack(trackRows)(wp.xz, footprint, snowClumps)

  // FIS 417.1 proportions on the existing paired runner centres. At
  // 80 mm/unit the 0.326 pitch gives an 11.74 mm cut, 2.61 mm deep.
  let inrun
  if (includeJumpMarks) {
    const pitch = 0.326
    const halfWidth = pitch * (13.5 / 30) * 0.5
    const depth = pitch * (3 / 30)
    const offset = abs(wp.x).sub(pitch / 2)
    const wall = max(0.052, fwidth(wp.x).mul(1.5))
    const t = clamp(abs(offset).sub(halfWidth).div(wall).add(0.5), 0, 1).toVar()
    // Cubic shoulder and its height derivative. Filtering across the track
    // keeps both cuts distinct at oblique angles.
    const visible = smoothstep(0.09, 0.21, wall).oneMinus().mul(smoothstep(-EDGE, -EDGE + 0.1, wp.z))
    const cut = t.mul(t).mul(float(3).sub(t.mul(2))).oneMinus().mul(visible)
    const slope = t.mul(t.oneMinus()).mul(6 * depth).div(wall).mul(sign(offset.mul(wp.x))).mul(visible)
    // Diffuse sky loss at the centre of a long slot, 1 - cos(horizon).
    const shade = 1 - halfWidth / Math.hypot(halfWidth, depth)
    inrun = { cut, slope, shade }
  }

  mat.normalNode = Fn(() => {
    const p = wp.xz
    const glass = vColor.x
    const relief = track.get('relief')
    // The base packs the grain flat; the crumbs beside it are rougher.
    const g = micro.xy
      .mul(steep.oneMinus())
      .mul(float(1).sub(relief.z.mul(0.62)))
      .add(relief.xy)
      .toVar()
    // Track walls from ski-bed imprint (compacted trench normals).
    const e = float(0.046875)
    const h0 = bedSample(p)
    const hX = bedSample(p.add(vec2(e, 0)))
    const hXn = bedSample(p.sub(vec2(e, 0)))
    const hZ = bedSample(p.add(vec2(0, e)))
    const hZn = bedSample(p.sub(vec2(0, e)))
    const bedGx = hX.y.sub(hX.x).sub(hXn.y.sub(hXn.x)).div(e.mul(2))
    const bedGz = hZ.y.sub(hZ.x).sub(hZn.y.sub(hZn.x)).div(e.mul(2))
    const compact = float(1).sub(exp(h0.x.mul(-58)))
    const rimAmt = float(1).sub(exp(h0.y.mul(-78)))
    const bedOn = smoothstep(0, 0.0001, bedOrigin.z)
    g.assign(
      g
        .mul(float(1).sub(compact.mul(0.68).mul(bedOn)).add(rimAmt.mul(0.67).mul(bedOn)))
        .add(vec2(bedGx, bedGz).mul(1.3).mul(bedOn)),
    )
    // Ice striation normals on glazed patches.
    const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
    const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
    const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
    const scratch = valueNoiseD(p.mul(vec2(38, 3.2)).add(wind.mul(0.4)))
    g.addAssign(scratch.yz.mul(vec2(0.018, 0.011)).mul(swept))
    if (free) {
      // Broad oblique wind lips remain visible past the fine crust detail.
      // Suppress on glaze and compacted tracks, and fade before aliasing.
      const q = vec2(p.x.mul(0.135), dot(p, vec2(0.21, 0.64)))
      const ridge = valueNoiseD(q)
      const exposed = float(1)
        .sub(smoothstep(0.12, 0.56, footprint))
        .mul(float(1).sub(swept))
        .mul(float(1).sub(compact.mul(bedOn)))
        .mul(float(1).sub(relief.z))
      const lip = smoothstep(0.32, 0.82, ridge.x).mul(0.12).add(0.045)
      g.addAssign(vec2(ridge.y.mul(0.135).add(ridge.z.mul(0.21)), ridge.z.mul(0.64)).mul(lip).mul(exposed))
    }
    if (inrun) g.x.addAssign(inrun.slope)
    return terrainNormalView(g.x, g.y, sides.xyz.mul(steep).mul(relief.z.oneMinus()))
  })()

  mat.colorNode = Fn(() => {
    const p = wp.xz
    const glass = vColor.x
    const fluff = vColor.y
    const rut = max(0, vColor.z)
    const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
    const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
    const blades = fb3(p.mul(vec2(5, 0.38)))
    const faces = valueNoise(
      vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.x.mul(-0.6).add(p.y.mul(0.8))).mul(vec2(22, 0.94)).add(wind.mul(2.73)),
    )
    const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
    // Ice stays a broken glaze. A smooth cyan bell reads as a sun ghost on the
    // freeride chase (Mac fri mid-run / orbit). Physics ice is unchanged.
    const iceBreak = smoothstep(0.18, 0.72, drift.mul(0.58).add(faces.mul(0.42)).add(blades.mul(0.25)))
    const iceMask = swept.mul(iceBreak)
    const iceBed = mix(vec3(0.70, 0.80, 0.86), vec3(0.84, 0.90, 0.94), faces.mul(0.45).add(blades.mul(0.55)))
    // Clean snow reflects all of the visible spectrum almost equally. Its blue
    // comes from the sky light in the shade, not from the snow itself.
    const albedo = mix(vec3(0.925, 0.96, 0.985), iceBed, iceMask.mul(0.62)).toVar()
    albedo.mulAssign(float(1).sub(fluff.mul(0.05)))
    // Unprepared snow outside the piste, a shade duller.
    albedo.mulAssign(float(1).sub(rut.mul(vec3(0.3, 0.24, 0.17))))
    // Ski track: the packed floor is denser and a touch darker, and loses
    // sky light behind its walls. Light entering the walls comes out blue.
    const relief = track.get('relief')
    const open = track.get('frame').z
    albedo.mulAssign(float(1).sub(vec3(0.15, 0.108, 0.07).mul(relief.z)))
    albedo.mulAssign(mix(vec3(0.5, 0.63, 0.8), vec3(1), open))

    const ski = p.sub(contactPoint.xy)
    const across = dot(ski, vec2(cos(contactPoint.z), sin(contactPoint.z)))
    const along = dot(ski, vec2(sin(contactPoint.z).negate(), cos(contactPoint.z)))
    const shadowX = free ? across.div(CONTACT_ACROSS) : across.mul(Math.sqrt(18))
    const shadowZ = free ? along.div(CONTACT_ALONG) : along.mul(Math.sqrt(1.9))
    const distanceSq = shadowX.mul(shadowX).add(shadowZ.mul(shadowZ))
    // Spread the footprint inversely with peak strength, preserving its
    // integral instead of adding darkness in flight. Sun shadows are separate.
    const falloff = free ? distanceSq.mul(contactPoint.w) : distanceSq
    const shadow = exp(falloff.negate()).mul(contactPoint.w)
    albedo.mulAssign(float(1).sub(shadow.mul(0.42)))

    // Compacted track trench: darker walls, brighter rims (snow.glsl).
    If(bedOrigin.z.greaterThan(0), () => {
      const h = bedSample(p)
      const compact = float(1).sub(exp(h.x.mul(-58)))
      const rim = float(1).sub(exp(h.y.mul(-78)))
      albedo.mulAssign(float(1).sub(vec3(0.27, 0.2, 0.15).mul(compact)).add(rim.mul(0.15)))
    })

    // p is XZ. Downhill distance is -Z, independent of the piste's elevation.
    if (includeJumpMarks) {
      const s = p.y.negate()
      const x = abs(p.x)
      If(s.lessThan(EDGE).and(x.lessThan(2.2)), () => {
        const pressed = float(1).sub(smoothstep(0.5, 0.91, x.add(wind.sub(0.5).mul(0.15))))
        const scrape = abs(fract(s.mul(0.37).add(p.x.mul(0.12)).add(wind.mul(0.04))).sub(0.5))
        // Approximate the packed base with the same broken ice as the piste.
        // Approximate extra sky loss near the foot of each shoulder.
        const wall = abs(inrun.slope).mul(0.26)
        const base = iceBed.mul(float(1 - inrun.shade).sub(wall))
        albedo.mulAssign(mix(vec3(1), base, inrun.cut))
        albedo.mulAssign(float(1).sub(faces.mul(0.04).add(0.052).mul(pressed)))
        const groove = float(1).sub(smoothstep(0.01, 0.045, scrape))
        albedo.mulAssign(float(1).sub(smoothstep(0.63, 0.96, x).mul(0.06).mul(groove)))
      })
      // Red K line, measured from the takeoff edge.
      const mark = float(1)
        .sub(smoothstep(0.02, 0.093, abs(s.sub(EDGE + venue.hill.k / 100 / METRE).add(float(0.086).mul(wind.sub(0.5))))))
        .mul(float(1).sub(smoothstep(4.3, 4.4, x)))
      albedo.assign(mix(albedo, vec3(0.81, 0.035, 0.014), mark.mul(0.85)))
      // Offset builder's boot prints outside the jump lane.
      If(p.x.greaterThan(4.8).and(p.x.lessThan(10)).and(s.lessThan(88)), () => {
        const n = floor(s.add(1).div(5.7))
        const by = mod(s.add(1), 5.7).sub(2.85)
        const bx = p.x.sub(7).sub(sin(n.mul(2.84)).mul(0.71)).add(by.mul(0.14).mul(cos(n.mul(2.6))))
        const deep = length(vec2(bx.mul(1.57), by.mul(0.58))).add(wind.sub(0.5).mul(0.12))
        const tread = select(fract(by.mul(3.7).add(abs(bx).mul(1.7))).greaterThanEqual(0.47), 0.24, 0.12)
        albedo.mulAssign(float(1).sub(tread.mul(float(1).sub(smoothstep(0.75, 1, deep)))))
      })
    }

    if (includeGateMarks) {
      If(and(abs(p.y.add(LENGTH)).lessThan(0.52), abs(p.x.sub(gate)).lessThan(10.15)), () => {
        albedo.assign(mix(vec3(0.05, 0.09, 0.135), vec3(1), mod(floor(p.x.mul(2)).add(floor(p.y.mul(2))), 2)))
      })
    }

    const wet = smoothstep(0.46, 0.86, swept.mul(0.63).add(glass.mul(0.39)).add(rut.mul(0.74))).mul(
      float(0.47).add(faces.mul(0.53)),
    )
    albedo.mulAssign(float(1).sub(wet.mul(vec3(0.12, 0.076, 0.047))))
    // Sky light lost between the grains.
    albedo.mulAssign(mix(mix(micro.z, sides.w, steep), float(1), relief.z.mul(0.7)))
    // Cool shade only — never lift sunlit albedo (clips to white under Lambert + sun).
    const sunAmt = smoothstep(-0.05, 0.4, dot(normalWorldGeometry, skyUniforms.daylight))
    albedo.mulAssign(mix(vec3(0.9, 0.94, 1.03), vec3(1), sunAmt))
    return albedo
  })()

  // Snow optics as light, not emissive (src/gpu/surface-lighting.js): the
  // sun terms are evaluated per light with its shadowed radiance, the sky
  // terms go to indirect light under the AO, and the diffuse is a normalised
  // wrap. One set of surface inputs feeds both.
  const surface = (() => {
    const p = wp.xz
    const glass = vColor.x
    const fluff = vColor.y
    const rut = max(0, vColor.z)
    const fine = float(1).sub(smoothstep(0.006, 0.024, footprint))
    const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
    const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
    const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
    const faces = valueNoise(
      vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.x.mul(-0.6).add(p.y.mul(0.8))).mul(vec2(22, 0.94)).add(wind.mul(2.73)),
    )
    const V = normalize(cameraPosition.sub(wp))
    const bedOn = smoothstep(0, 0.0001, bedOrigin.z)
    const h = bedSample(p)
    const compact = max(float(1).sub(exp(h.x.mul(-58))).mul(bedOn), track.get('frame').w)
    const rimAmt = max(float(1).sub(exp(h.y.mul(-78))).mul(bedOn), track.get('relief').w.mul(0.5))
    const e = float(0.046875)
    const hX = bedSample(p.add(vec2(e, 0)))
    const hXn = bedSample(p.sub(vec2(e, 0)))
    const hZ = bedSample(p.add(vec2(0, e)))
    const hZn = bedSample(p.sub(vec2(0, e)))
    const bedG = vec2(
      hX.y.sub(hX.x).sub(hXn.y.sub(hXn.x)).div(e.mul(2)),
      hZ.y.sub(hZ.x).sub(hZn.y.sub(hZn.x)).div(e.mul(2)),
    ).mul(bedOn)
    const wall = clamp(dot(bedG.add(track.get('relief').xy.mul(0.5)), skyUniforms.daylight.xz), -0.5, 0.5)
    // normalWorld already includes wind, ice and track-wall detail from normalNode.
    const N = normalWorld
    const sunlit = smoothstep(0.015, 0.27, max(0, dot(N, skyUniforms.daylight)))
    // Compacted trench: retain cavity shadow after highlight rolloff (ice.glsl).
    const cavity = float(1)
      .sub(vec3(0.56, 0.42, 0.28).mul(float(1).sub(exp(h.x.mul(-58))).mul(bedOn)))
      .sub(wall.mul(sunlit).mul(0.48))
      .add(rimAmt.mul(0.12))
    return { p, glass, fluff, rut, footprint, fine, swept, faces, V, compact, rimAmt, wall, N, cavity }
  })()
  const night = skyUniforms.night
  // Light radiance of the clear-day sun: the emissive versions of these terms
  // were tuned for it, so a sunny day keeps its sparkle; overcast loses it.
  const SUN_RADIANCE = 3.3
  const GLITTER = 11
  // Loose crystals glitter. The packed base of the track has few left, and
  // the painted squares at the finish line have none.
  const loose = () => {
    const bed = track.get('relief').z.mul(0.75).oneMinus()
    if (!includeGateMarks) return bed
    const painted = and(abs(wp.z.add(LENGTH)).lessThan(0.52), abs(wp.x.sub(gate)).lessThan(10.15))
    return select(painted, float(0.04), bed)
  }
  useLightingModel(mat, function snowLight() {
    const { p, glass, fluff, rut, fine, swept, faces, V, compact, rimAmt, wall, N, cavity, footprint } = surface
    return new SnowLightingModel({
      // Light travels a few millimetres inside the pack before it leaves.
      // Red is absorbed first, so the terminator turns blue.
      wrap: vec3(0.09, 0.13, 0.2),
      shadow: (L) => grooveShadow(track, L, normalWorldGeometry),
      sun(L) {
        const terms = snowSunLight(N, V, L, night, glass, fluff, rut, swept, compact, rimAmt, wall).add(
          snowGlitter(p, N, V, L, footprint, night, skyUniforms.quality).mul(GLITTER).mul(loose()),
        )
        return terms.mul(cavity).mul(0.22 / SUN_RADIANCE)
      },
      sky() {
        const bankLight = snowBankLight(p, glass, fluff, footprint)
        return snowSkyLight(N, V, night, swept, rut, skyUniforms.bounceTint, compact, bankLight, faces)
          .mul(cavity)
          .mul(0.22)
      },
    })
  })
  if (endless) {
    // Pick out wind-swept facets inside the larger pools of ice light.
    const { glass, swept, N, cavity } = surface
    mat.emissiveNode = vec3(0.008, 0.03, 0.056).mul(glass).mul(swept).mul(N.y.max(0)).mul(cavity)
  }

  return mat
}
