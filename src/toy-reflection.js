import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  texture,
  textureLevel,
  uv,
  normalView,
  positionWorld,
  positionViewDirection,
  roughness,
  metalness,
  diffuseContribution,
  materialColor,
  materialMetalness,
  specularColorBlended,
  specularF90,
  cameraWorldMatrix,
  mix,
  max,
  min,
  abs,
  dot,
  normalize,
  length,
  smoothstep,
  pow,
  exp,
  acos,
  clearcoat,
  clearcoatRoughness,
  clamp,
  cos,
  sin,
  floor,
  fract,
  sqrt,
  If,
  EnvironmentBRDF,
} from 'three/tsl'
import { aurora } from './gpu/aurora.js'
import { makeShaderQuad } from './gpu/shader-quad.js'
import {
  fresnelDielectric,
  beerTransmittance,
  ETA_AIR,
  ETA_WATER,
} from './gpu/optics.js'

// Compact value-noise for toy-sky bake (noise.glsl subset).
const hash12 = Fn(([p]) => {
  const q = floor(p)
  const n = q.x.add(q.y.mul(57)).mul(12.9898)
  return fract(sin(n).mul(43758.5453))
})

const valueNoise = Fn(([p]) => {
  const i = floor(p)
  const f = fract(p)
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const a = hash12(i)
  const b = hash12(i.add(vec2(1, 0)))
  const c = hash12(i.add(vec2(0, 1)))
  const d = hash12(i.add(vec2(1, 1)))
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
})

const fb = Fn(([p]) => {
  const rot = (v) => vec2(v.x.mul(0.8).add(v.y.mul(0.6)), v.x.mul(-0.6).add(v.y.mul(0.8)))
  return valueNoise(p)
    .mul(0.54)
    .add(valueNoise(rot(p.mul(2.03)).add(17)).mul(0.27))
    .add(valueNoise(p.mul(4.19).sub(8)).mul(0.13))
    .add(valueNoise(rot(p.mul(8.37))).mul(0.06))
})

const fb3 = Fn(([p]) => {
  const rot = (v) => vec2(v.x.mul(0.8).add(v.y.mul(0.6)), v.x.mul(-0.6).add(v.y.mul(0.8)))
  return valueNoise(p)
    .mul(0.58)
    .add(valueNoise(rot(p.mul(2.05)).add(13)).mul(0.28))
    .add(valueNoise(p.mul(4.13).sub(7)).mul(0.14))
})

const phaseHG = Fn(([mu, g]) => {
  const g2 = g.mul(g)
  return float(1)
    .sub(g2)
    .div(float(12.5663706).mul(pow(max(float(1).add(g2).sub(g.mul(2).mul(mu)), 1e-6), 1.5)))
})

const sunDisk = Fn(([rd, sunDir, angularRadius, pixelAngle]) => {
  const ang = acos(clamp(dot(rd, sunDir), -1, 1))
  const edge = float(1).sub(smoothstep(angularRadius.sub(pixelAngle), angularRadius.add(pixelAngle), ang))
  const r = clamp(ang.div(angularRadius), 0, 1)
  const muLimb = sqrt(max(float(1).sub(r.mul(r)), 0))
  return edge.mul(pow(vec3(muLimb), vec3(0.397, 0.503, 0.652)))
})

function toySkyFragment(sky, seconds, domeRotation) {
  // sky.scatterMap is already a TSL texture() node from makeSky.
  const scatterMap = sky.scatterMap
  return Fn(() => {
    // QuadMesh supplies clip verts; reconstruct the old PlaneGeometry [-1,1] domain from uv.
    const p = uv().mul(2).sub(1)
    const oct = vec2(p.x.add(p.y), p.x.sub(p.y)).mul(0.5)
    const local = normalize(vec3(oct.x, float(1).sub(abs(oct.x)).sub(abs(oct.y)), oct.y))
    const d = normalize(domeRotation.mul(local))

    const daylight = sky.daylight
    const night = sky.night
    const weather = sky.weather
    const solar = sky.solar
    const lunar = sky.lunar
    const radii = sky.radii

    const px = float(0.002) // gap: dFdx(d) length; bake is low-res
    const headingDot = clamp(
      dot(normalize(vec2(d.x, d.z)), normalize(vec2(daylight.x, daylight.z))),
      -1,
      1,
    )
    const theta = acos(headingDot)
    const point = vec2(theta.div(Math.PI), sqrt(max(0, d.y)))
    const enc = scatterMap.sample(point).rgb
    const energy = enc.mul(enc).div(max(vec3(0.001), float(1).sub(enc.mul(enc))))

    const uvCloud = d.xz.div(max(d.y.add(0.145), 0.01)).add(vec2(seconds.mul(-0.0031), 0))
    const f = fb(uvCloud.mul(vec2(1.19, 3.63)).add(fb3(uvCloud.mul(2.11)).mul(0.67)))
    const wisps = smoothstep(0.5, 0.86, f).mul(smoothstep(-0.04, 0.13, d.y))
    const mu = clamp(dot(d, daylight), -1, 1)

    const c = vec3(0).toVar()
    If(night.lessThan(0.5), () => {
      const exposed = energy.mul(vec3(0.74, 1.01, 1.66)).add(vec3(0.008, 0.036, 0.085))
      c.assign(exposed.div(float(1).add(exposed)))
      c.assign(mix(c, vec3(0.945, 0.832, 0.72), float(0.44).mul(float(1).sub(smoothstep(-0.02, 0.19, d.y)))))
      c.assign(mix(c, vec3(1, 0.959, 0.929), wisps.mul(0.73)))
      const edge = exp(max(d.y, 0).mul(-5))
      const pink = mix(vec3(0.23, 0.37, 0.74), vec3(1, 0.47, 0.28), edge)
      const blue = mix(vec3(0.026, 0.053, 0.214), vec3(0.66, 0.3, 0.32), edge.mul(edge))
      const grey = mix(vec3(0.31, 0.388, 0.492), vec3(0.737, 0.801, 0.86), edge.mul(0.58).add(f.mul(0.54)))
      const graded = mix(mix(mix(c, pink, float(0.6).mul(max(0, weather.y))), grey, weather.x), blue.mul(float(0.85).add(f.mul(0.35))), max(0, weather.y.negate()))
      c.assign(graded)
      c.addAssign(
        float(1)
          .sub(weather.x)
          .mul(vec3(1, 0.758, 0.41))
          .mul(
            phaseHG(mu, float(0.8))
              .mul(0.005)
              .add(phaseHG(mu, float(0.955)).mul(0.00043))
              .add(phaseHG(mu, float(0.985)).mul(0.00018)),
          ),
      )
      c.addAssign(
        pow(float(1).sub(weather.x), 3)
          .mul(vec3(25, 22, 18))
          .mul(sunDisk(d, solar, radii.x, px))
          .mul(float(1).sub(wisps.mul(0.82))),
      )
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
      c.addAssign(aurora(d, seconds, wisps, true))
      const dist = length(d.sub(lunar))
      const disk = float(1).sub(smoothstep(radii.y.sub(px.mul(0.69)), radii.y.add(px.mul(0.69)), dist))
      c.addAssign(vec3(0.49, 0.68, 1).mul(exp(dist.mul(-95)).mul(0.37).add(exp(dist.mul(-17)).mul(0.104))))
      const rock = float(0.79).add(fb3(vec2(dist.mul(3.7), dist.mul(2.1))).mul(0.47))
      const limb = sqrt(max(0, float(1).sub(min(1, dist.div(max(radii.y, 1e-4))))))
      c.assign(mix(c, vec3(0.056, 0.072, 0.11).add(vec3(2.96, 2.87, 2.6).mul(limb).mul(rock)), disk.mul(float(1).sub(wisps.mul(0.56)))))
    })

    return vec4(c, 1)
  })()
}

// A single hemisphere map per world, refreshed only when the sky changes.
export function toySky(renderer, sky) {
  const target = new T.RenderTarget(128, 128, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const seconds = uniform(0)
  const domeRotation = uniform(new T.Matrix3())
  const quad = makeShaderQuad({
    fragmentNode: toySkyFragment(sky, seconds, domeRotation),
  })
  target.addEventListener('dispose', () => {
    quad.dispose()
  })
  return {
    // Always a valid texture so NodeMaterials can bind before the first capture.
    value: target.texture,
    shadowFill: uniform(0),
    snowNormal: uniform(new T.Vector3(0, 1, 0)),
    dispose() {
      target.dispose()
    },
    capture(rotation = 0) {
      domeRotation.value.setFromMatrix4(new T.Matrix4().makeRotationY(-rotation))
      seconds.value = 0
      const old = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        quad.render(renderer)
        this.value = target.texture
      } finally {
        renderer.setRenderTarget(old)
      }
    },
  }
}

// Inverse of the hemisphere projection in toySkyFragment. Rays below
// the horizon clamp to the rim of the same map used by the pond.
export const skyReflectionUV = Fn(([ray]) => {
  const oct = ray.xz.div(abs(ray.x).add(max(0, ray.y)).add(abs(ray.z)).add(0.00001))
  return vec2(oct.x.add(oct.y), oct.x.sub(oct.y)).mul(0.5).add(0.5)
})

/** @type {WeakMap<object, Set<(tex: import('three').Texture | null) => void>>} */
const skyValueListeners = new WeakMap()

function watchSkyTexture(sky, onChange) {
  if (!sky || typeof sky !== 'object') {
    onChange(null)
    return
  }
  let listeners = skyValueListeners.get(sky)
  if (!listeners) {
    listeners = new Set()
    skyValueListeners.set(sky, listeners)
    let current = sky.value
    Object.defineProperty(sky, 'value', {
      configurable: true,
      enumerable: true,
      get() {
        return current
      },
      set(next) {
        current = next
        for (const listener of listeners) listener(next)
      },
    })
  }
  listeners.add(onChange)
  onChange(sky.value)
}

/**
 * Clear plastic skin of the moulded parts: full on the helmet, the suit and
 * the boots, none on bare steel or the rough soles. Derived from the finish
 * the vertices already carry (src/toy-finish.js).
 */
export const plasticCoat = (rough, metal) =>
  smoothstep(0.4, 0.62, rough).oneMinus().mul(smoothstep(0.3, 0.6, metal).oneMinus())

/** A physical node copy of a loaded material, whichever kind the loader made. */
export function physicalCopy(source) {
  const material = new T.MeshPhysicalNodeMaterial()
  const { copy } = source.isMeshPhysicalMaterial ? material : T.MeshStandardNodeMaterial.prototype
  copy.call(material, source)
  return material
}

/** Give a physical node material a thin, polished coat over its finish. */
export function applyCoat(material, amount, rough = 0.07) {
  material.clearcoatNode = float(amount)
  material.clearcoatRoughnessNode = float(rough)
  return material
}

// Both water courses use mean sea level zero. Let the film follow the
// boots up the exit ramp, but attenuate only fragments actually underwater.
export function applyRiderReflection(material, sky, trees, film) {
  if (!film) return applyToyReflection(material, sky, trees, { rider: true })
  const wet = mix(film.x, film.y, smoothstep(0.21, 0.86, positionWorld.y.sub(film.z)))
  const immersion = smoothstep(0, 0.6, positionWorld.y.negate()).mul(film.x)
  const dry = material.roughnessNode ?? float(material.roughness)
  material.roughnessNode = mix(dry, max(float(0.09), dry.mul(0.53)), wet)
  if (!material.map) {
    // The dive camera already attenuates the submerged suit. Darken only
    // the exposed film so the player's colour remains readable at depth.
    const filmLoss = wet.mul(immersion.oneMinus()).mul(0.21)
    material.colorNode = (material.colorNode ?? materialColor.rgb).mul(filmLoss.oneMinus())
  }
  return applyToyReflection(material, sky, trees, { rider: true, wet, immersion })
}

/**
 * Patch a MeshStandardNodeMaterial with toy-sky hemisphere reflection.
 * Replaces onBeforeCompile + toy-reflection.glsl.
 * TextureNode stays live when `sky.value` is assigned later (Fjordrush raceSky).
 *
 * Photoreal Iris path — imports shared `gpu/optics.js` (LOM-12 / shader-skills), no local Fresnel/GGX fork:
 * roughness-prefiltered sky, metal kills diffuse snow fill, wet film via fresnelDielectric, immersion via Beer.
 *
 * @param {object} [options]
 * @param {boolean} [options.rider] Reflect the snow bank on the rider's resolved finish.
 * @param {import('three/tsl').Node} [options.snowNormal] Private snow-plane normal (e.g. cheese slicer grade).
 * @param {import('three/tsl').Node | number} [options.wet] 0..1 wetness (Node or scalar → uniform).
 * @param {import('three/tsl').Node | number} [options.immersion] 0..1 underwater path (Beer extinction).
 */
export function applyToyReflection(material, sky, trees, options = {}) {
  const placeholder = new T.DataTexture(new Uint8Array([140, 170, 210, 255]), 1, 1)
  placeholder.needsUpdate = true
  const toySkyMap = texture(placeholder)
  watchSkyTexture(sky, (tex) => {
    toySkyMap.value = tex?.isTexture ? tex : placeholder
  })
  const snowNormal = options.snowNormal ?? sky.snowNormal
  const coated = Boolean(material.isMeshPhysicalNodeMaterial && material.clearcoatNode)
  const treeUniforms = trees
    ? Array.from({ length: 6 }, (_, i) => uniform(trees.value?.[i] || new T.Vector3(0, 0, 0.1)))
    : null

  const asAmount = (value) =>
    value == null ? uniform(0) : typeof value === 'number' ? uniform(value) : value
  const wet = asAmount(options.wet)
  const immersion = asAmount(options.immersion)
  material.userData.toyWet = wet
  material.userData.toyImmersion = immersion

  const prevEmissive = material.emissiveNode
  material.emissiveNode = Fn(() => {
    const toyEye = normalize(positionViewDirection)
    const nView = normalView
    const viewReflect = positionViewDirection.negate().reflect(nView)
    const ray = normalize(viewReflect.transformDirection(cameraWorldMatrix))
    // These are the resolved per-fragment PBR values. The material's
    // scalar defaults miss the zones in both articulated and instanced
    // riders, including the steel edge and the frosted parts of the suit.
    const metal = metalness
    const wetAmt = clamp(wet, 0, 1)
    const immerAmt = clamp(immersion, 0, 1)
    // Riders already narrow the wet lobe in their direct light response.
    const spread = options.rider
      ? roughness
      : mix(roughness, max(float(0.045), roughness.mul(0.42)), wetAmt)
    const skyUV = skyReflectionUV(ray)
    // Legacy toy-reflection.glsl: textureLod(toySky, skyUV, spread*6). RT is 128² with mips.
    const lod = clamp(spread.mul(6), 0, 7)
    const skyLight = textureLevel(toySkyMap, skyUV, lod).rgb

    // Diffuse snow irradiance (albedo/π). Metals skip this fill — specular sees sky/probes only
    // (shader-skills shadePBR: diffuse *= 1 - metallic).
    const snowLight = vec3(0.55, 0.62, 0.78)
      .mul(0.3183)
      .mul(vec3(0.94, 0.976, 1))
      .mul(float(1).sub(metal))
    // The unprinted mould and the thin steel rails see sunlit snow below
    // the horizon. The metal loses diffuse light, but still mirrors the
    // slope. Reuse the rim of the captured sky so the return follows the
    // weather and dies away at night. Leave printed lacquer alone.
    const NoV = max(dot(nView, toyEye), 0)
    const rim = smoothstep(0.04, 0.56, NoV).oneMinus()
    const mould = options.rider && !material.map
    const ground = mould
      ? snowLight.add(vec3(0.58, 0.68, 0.78).mul(skyLight.g).mul(rim))
      : snowLight
    const width = float(0.035).add(spread.mul(spread).mul(0.54))
    const elevation = dot(ray, snowNormal)
    let landscape = mix(ground, skyLight, smoothstep(width.negate(), width, elevation))

    const gloss = smoothstep(0.18, 0.63, spread).oneMinus()
    if (options.rider) {
      // A bright bank just below the reflected horizon. Tilt the toy and
      // the highlight rolls across its curves. A cool snow bounce keeps the
      // ski edge visible at night. Rough, frosted patches stay matte.
      const bank = float(1).sub(smoothstep(0, width.add(0.16), abs(elevation.add(0.16))))
      const ridge = skyLight.mul(2.1).add(vec3(0.14, 0.21, 0.32))
      landscape = landscape.add(ridge.mul(bank).mul(gloss))
    }

    if (treeUniforms) {
      const forest = float(0).toVar()
      const azimuth = ray.xz.div(max(length(ray.xz), 0.0001))
      for (let i = 0; i < 6; i++) {
        const tree = treeUniforms[i]
        const a = length(azimuth.sub(tree.xy))
        forest.assign(max(forest, float(1).sub(smoothstep(0.012, tree.z.add(width), a))))
      }
      landscape = landscape.mul(
        float(1).sub(
          forest
            .mul(0.74)
            .mul(smoothstep(-0.28, 0.1, ray.y))
            .mul(float(1).sub(smoothstep(0.55, 0.92, ray.y)))
            .mul(float(1).sub(spread)),
        ),
      )
    }

    // Immersion: Beer–Lambert cool extinction (shared optics — do not fork).
    const underwater = beerTransmittance(vec3(0.55, 0.18, 0.07), immerAmt.mul(2.8))
    landscape = landscape.mul(mix(vec3(1), underwater, immerAmt))

    // Wet film F0 from exact dielectric Fresnel (air→water), not a magic emissive boost.
    const filmF = fresnelDielectric(NoV, float(ETA_AIR), float(ETA_WATER))
    const wetWeight = float(1).add(filmF.mul(wetAmt).mul(0.45))
    const response = EnvironmentBRDF({
      dotNV: NoV,
      specularColor: specularColorBlended,
      specularF90,
      roughness: spread,
    }).mul(wetWeight)
    // Energy fade with roughness; metals keep a touch more lobe energy (no diffuse IBL).
    const fade = float(1).sub(spread.mul(mix(float(0.8), float(0.55), metal)))
    // Immersion collapses specular faster than diffuse landscape (already Beer-tinted).
    const immerSpec = float(1).sub(immerAmt.mul(0.72))
    let add = landscape.mul(response).mul(fade).mul(immerSpec)
    if (mould) {
      // A second, broad reflection from the clear plastic coat. Keep the
      // peak inside the contour where the curved mould catches the sky.
      const enamel = smoothstep(0, 0.56, metal).oneMinus().mul(gloss)
      const roll = smoothstep(0.07, 0.72, NoV).oneMinus().mul(NoV).mul(enamel).mul(immerAmt.oneMinus())
      add = add.add(skyLight.mul(roll).mul(coated ? 0.35 : 1))
    }
    if (coated) {
      // The polished skin mirrors the scene itself: bright snow below, a dark
      // line of hills and forest, then the sky. That crisp line running over
      // the curves is what tells plastic from cloth.
      const sharp = textureLevel(toySkyMap, skyUV, clamp(clearcoatRoughness.mul(9), 0, 7)).rgb
      const line = float(0.02).add(clearcoatRoughness.mul(0.35))
      const hills = smoothstep(line.negate(), line, elevation).mul(smoothstep(0.1, 0.2, elevation).oneMinus())
      const snow = skyLight.mul(0.75).add(vec3(0.16, 0.19, 0.24))
      const mirror = mix(snow, sharp, smoothstep(line.negate(), line, elevation)).mul(hills.mul(0.6).oneMinus())
      // A little under the 4 % of clear plastic: the map has no dark side.
      const fresnel = float(0.025).add(NoV.oneMinus().pow(5).mul(0.975))
      const skin = clearcoat.mul(fresnel)
      // Under the skin only bare metal still has a surface of its own to mirror.
      const under = clearcoat.mul(metal.oneMinus()).mul(0.75).oneMinus()
      add = add.mul(under).add(mirror.mul(skin).mul(immerSpec))
    }
    if (options.rider && sky.shadowFill) {
      // Moonlit snow acts as a broad fill between course lamps. Grazing
      // faces and the thin steel edge catch it even high above the slope.
      const cool = vec3(0.17, 0.225, 0.32)
      // Preserve the lacquer print and the amber tint of the visor.
      const accent = material.map ? rim.mul(0.18) : max(specularColorBlended.mul(metal), rim)
      const fill = nView.y.mul(0.57).add(1.32)
      const wrap = diffuseContribution.mul(fill).add(accent.mul(spread.oneMinus()))
      add = add.add(cool.mul(wrap).mul(sky.shadowFill).mul(immerSpec))
    }
    return prevEmissive ? vec3(prevEmissive).add(add) : add
  })()

  if (material.map) {
    const prevRough = material.roughnessNode
    // Dielectrics keep the 0.12 floor (map aliasing); metals may go down to GGX min.
    const floorR = mix(float(0.12), float(0.045), clamp(materialMetalness, 0, 1))
    material.roughnessNode = prevRough
      ? max(prevRough, floorR)
      : max(float(Math.max(material.roughness || 0.5, 0.045)), floorR)
  }

  return material
}

/** @deprecated Use applyToyReflection on MeshStandardNodeMaterial. */
export function reflectToy(shader, sky, trees) {
  if (!shader?.uniforms) return
  shader.uniforms.toySky = sky
  shader.uniforms.snowNormal = sky.snowNormal
  if (trees) shader.uniforms.trees = trees
}
