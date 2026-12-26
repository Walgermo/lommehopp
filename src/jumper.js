import { startupStage } from './startup.js'
import { toyCoat, toyFinish } from './toy-finish.js'
import { bootSnow, contactSnow } from './rider-contact.js'
import { applyCoat, applyRiderReflection, physicalCopy, plasticCoat } from './toy-reflection.js'
import { createScarf } from './skistua/scarf.js'
import { createGear } from './skistua/equipment.js'
import { palette } from './wardrobe.js'
import { makeRig } from './rig.js'
import { BINDING, FLEX } from './ski-motion.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  attribute,
  uniform,
  varying,
  positionLocal,
  vertexColor,
  mix,
  max,
  clamp,
  smoothstep,
  abs,
  floor,
  fract,
  mod,
  exp,
  sin,
  step,
  and,
  normalView,
  transformDirection,
  cameraViewMatrix,
} from 'three/tsl'
import { hash12, valueNoise, fb3 } from './gpu/noise.js'
import { assets } from './core/assets.js'
import { playableWardrobe } from './wardrobe-play.js'

// Geometry, PBR materials, UV artwork and articulation groups come from
// the five Blender masters in model/. Each mould downloads when first worn
// (the player's own before the start gate), then shares its mesh buffers.
const types = ['modern', 'vintage', 'alpine', 'classic', 'retro']
// The workbench builds outfits from these four moulds.
const WORKSHOP = [0, 3, 2, 1]
const models = [],
  templates = [],
  loads = []
const slot = (type) => Math.max(0, types.indexOf(type === 'nineties' || type === 'gold' ? 'retro' : type))

/** Download (once) and prepare a mould; resolves when `setType(type)` can show it. */
export function loadRider(type, priority = 'high') {
  const i = slot(type)
  return (loads[i] ??= assets
    .model('/' + (i ? types[i] : 'hopper') + '.glb', { priority })
    .then((model) => {
      models[i] = model
      templates[i] = batch(model.scene.clone())
    })
    .catch((error) => {
      loads[i] = null
      throw error
    }))
}
const workshopReady = (priority) => Promise.all(WORKSHOP.map((i) => loadRider(types[i], priority)))

// The night lantern is only drawn in the main game's moonlight.
let accessory, lantern
function loadLantern() {
  return (lantern ??= assets.model('/lykt.glb', { priority: 'high' }).then((model) => (accessory = model.scene)))
}

// Remote racers need one fixed silhouette without cloning the full wardrobe.
// The clone still shares geometry and materials, which remain read-only.
// Null until the classic mould has loaded (it starts loading on first call).
export function classicMould() {
  const i = types.indexOf('classic')
  if (!models[i]) {
    loadRider('classic')
    return null
  }
  return models[i].scene.clone()
}
export const classicMouldReady = () => loadRider('classic').then(classicMould)

export async function workshopModels() {
  await workshopReady('high')
  return workshopClones()
}
function workshopClones() {
  return WORKSHOP.map((i) => {
    const model = models[i].scene.clone()
    model.traverse((mesh) => {
      if (mesh.isMesh) mesh.material = mesh.material.clone()
    })
    return model
  })
}

// Bake accessories into the same draw as their rigid parent. The workbench
// uses nested transforms and some procedural shapes have no index buffer.
function flatten(part) {
  const children = []
  part.updateMatrixWorld(true)
  const inverse = part.matrixWorld.clone().invert()
  part.traverseVisible((child) => {
    if (!child.isMesh) return
    const mesh = new T.Mesh(child.geometry.clone(), child.material)
    mesh.geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, child.matrixWorld))
    if (!mesh.geometry.index)
      mesh.geometry.setIndex(Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => i))
    children.push(mesh)
  })
  part.clear()
  part.add(...children)
}

// Batch each rigid part once. Constant PBR factors travel with the vertices,
// so an elbow or binding needs one draw while retaining its material zones.
function batch(template, outfit) {
  for (const part of template.children) {
    if (outfit) flatten(part)
    const meshes = part.children.filter((o) => o.isMesh && !o.material.map && o.material.name !== 'Aurora')
    const batches = meshes.map(({ geometry: g, material: m }) => {
      const geo = new T.BufferGeometry()
      geo.setIndex(g.index)
      geo.setAttribute('normal', g.attributes.normal)
      geo.setAttribute('position', g.attributes.position)
      const count = g.attributes.position.count
      const color = new T.BufferAttribute(new Float32Array(count * 3), 3)
      // Stock and workshop outfits use the same fourth (contact zone) channel.
      const pbr = new T.BufferAttribute(new Float32Array(count * 4), 4)
      const zone =
        part.name === 'head'
          ? 3
          : part.name.startsWith('forearm')
            ? 2
            : /^(ski|boot|shin)/.test(part.name)
              ? 0
              : 1
      const ao = g.attributes.color
      const [roughness, metalness] = toyFinish(part.name, m)
      const dye = m.name === 'Rubber' && !(outfit && part.name === 'head') ? 1 : m.name === 'Twin' ? -1 : 0
      const tint = dye ? new T.Color(1, 1, 1) : m.color
      const glove =
        outfit?.body === 1 && part.name.startsWith('forearm') && dye
          ? new T.Color(palette[outfit.colors.gloves])
          : null
      for (let i = 0; i < count; i++) {
        color.setXYZ(i, tint.r * (ao?.getX(i) ?? 1), tint.g * (ao?.getY(i) ?? 1), tint.b * (ao?.getZ(i) ?? 1))
        pbr.setW(i, part.name === 'ski' ? -1 : zone)
        // Classic mittens are moulded into the forearm below the cuff.
        if (glove && g.attributes.position.getY(i) < 0.684) {
          color.setXYZ(i, glove.r, glove.g, glove.b)
          pbr.setXYZ(i, roughness, metalness, 0)
        } else pbr.setXYZ(i, roughness, metalness, dye)
      }
      geo.setAttribute('color', color)
      geo.setAttribute('pbr', pbr)
      return geo
    })
    part.remove(...meshes)
    const mesh = new T.Mesh(mergeGeometries(batches), new T.MeshStandardNodeMaterial({ vertexColors: true }))
    mesh.name = part.name + 'Surface'
    mesh.material.name = 'Finish'
    part.add(mesh)
  }
  return template
}

function flexDeck(load) {
  const span = max(0, abs(positionLocal.z).sub(BINDING))
  return positionLocal.add(vec3(0, span.mul(span).mul(FLEX).mul(load), 0))
}

function finish(color, deck, optics) {
  // colorNode already samples vertexColor(); avoid NodeMaterial's extra multiply.
  const material = new T.MeshPhysicalNodeMaterial()
  const rubber = uniform(color)
  const deckU = uniform(deck)
  const pattern = optics.pattern
  const wear = optics.wear
  const frostLoad = optics.frostLoad
  const packedSnow = optics.packedSnow
  const pbrAttr = attribute('pbr', 'vec4')
  const mouldV = varying(vec3(), 'mould')
  const crustV = varying(float(), 'crust')
  const vPbrV = varying(vec3(), 'vPbr')

  material.positionNode = Fn(() => {
    const pbr = pbrAttr
    vPbrV.assign(pbr.xyz)
    mouldV.assign(positionLocal)
    const idx = pbr.w
    crustV.assign(
      mix(mix(packedSnow.x, packedSnow.y, step(0.5, idx)), mix(packedSnow.z, packedSnow.w, step(2.5, idx)), step(1.5, idx)),
    )
    // Negative zone identifies the ski within the shared finish. The
    // original zone-zero snow coverage is preserved.
    return flexDeck(optics.flex.mul(step(0.5, idx.negate())))
  })()

  // Plain helper — returning a JS object of nodes from Fn() is not valid TSL.
  function wearTerms() {
    const mould = mouldV
    const vPbr = vPbrV
    const crust = crustV
    const planeUV = vec2(mould.x.add(mould.z.mul(0.16)), mould.z.mul(0.72).add(mould.y))
    const grit = valueNoise(planeUV.mul(154))
    const relief = fb3(planeUV.mul(38))
    // The two halves of the mould meet along the middle of the head, the body
    // and each leg. A hairline of flash is left, with its own shadow beside it.
    const leg = step(mould.y, 0.72).mul(step(0.3, max(vPbr.z, 0)))
    const parting = mix(mould.x, abs(mould.x).sub(0.086), leg)
    const seam = float(1).sub(smoothstep(0.0012, 0.0045, abs(parting)))
    const gap = float(1).sub(smoothstep(0.0015, 0.005, abs(parting.sub(0.0065))))
    const channel = planeUV.x.add(float(0.005).mul(sin(planeUV.y.mul(7))))
    const row = floor(channel.mul(84))
    const dx = fract(channel.mul(84)).sub(hash12(vec2(row, 33)))
    const score = exp(dx.mul(dx).mul(-89)).sub(
      float(0.44).mul(exp(abs(abs(dx).sub(0.169)).mul(abs(abs(dx).sub(0.169))).mul(-121))),
    )
    const groove = score.mul(smoothstep(0.38, 0.67, valueNoise(vec2(row, planeUV.y.mul(3)))))
    const scuff = smoothstep(0.6, 0.84, relief.mul(0.73).add(grit.mul(0.27))).mul(wear)
    const metal = max(step(0.5, vPbr.y), max(vPbr.z.negate(), 0))
    const nick = groove.mul(metal)
    const skin = max(vPbr.z, 0)
    const upness = clamp(transformDirection(normalView, cameraViewMatrix).y, 0, 1)
    const load = smoothstep(0.25, 0.91, relief.mul(0.76).add(grit.mul(0.24)))
      .mul(max(crust, frostLoad))
      .mul(float(0.31).add(upness.mul(0.87)).add(metal.mul(0.32)))
    const frozen = smoothstep(0.23, 0.57, load)
    return { grit, seam, gap, nick, scuff, skin, load, frozen, metal }
  }

  material.colorNode = Fn(() => {
    const vPbr = vPbrV
    const mould = mouldV
    const base = vertexColor().rgb.toVar()
    base.assign(base.mul(mix(deckU, mix(vec3(1), rubber, vPbr.z), step(0, vPbr.z))))
    If(vPbr.z.greaterThan(0.5), () => {
      const line = mould.y.sub(mould.x.mul(0.34))
      If(pattern.greaterThan(1.5), () => {
        If(line.lessThan(0.87), () => {
          base.assign(vec3(0.007, 0.018, 0.055))
        })
        If(and(line.greaterThanEqual(0.87), line.lessThan(0.92)), () => {
          base.assign(vec3(0.96, 0.91, 0.82))
        })
      }).ElseIf(and(pattern.greaterThan(0.5), and(line.greaterThan(0.28), mod(line, 0.245).lessThan(0.051))), () => {
        base.assign(vec3(0.98, 0.93, 0.82))
      })
    })
    const w = wearTerms()
    base.mulAssign(float(1).sub(w.nick.mul(0.46)).add(w.skin.mul(w.seam.mul(0.16).sub(w.gap.mul(0.3)).add(float(0.09).mul(w.grit.sub(0.5))))))
    base.assign(mix(base, vec3(0.65, 0.56, 0.41), w.scuff.mul(0.21).mul(w.skin)))
    base.assign(mix(base, vec3(0.79, 0.89, 0.98).mul(float(0.8).add(w.grit.mul(0.26))), w.frozen))
    return base
  })()

  material.roughnessNode = Fn(() => {
    const vPbr = vPbrV
    const w = wearTerms()
    return clamp(mix(vPbr.x.add(w.nick.mul(0.14)).add(w.scuff.mul(0.2)).sub(w.load.mul(0.13)), float(0.84), w.frozen), 0.085, 1)
  })()

  material.metalnessNode = Fn(() => {
    const vPbr = vPbrV
    const w = wearTerms()
    return vPbr.y.mul(float(1).sub(w.frozen))
  })()

  // Frost and scuffs take the polish off the clear skin.
  const coat = Fn(() => {
    const vPbr = vPbrV
    const w = wearTerms()
    return plasticCoat(vPbr.x, vPbr.y).mul(w.frozen.oneMinus()).mul(w.scuff.mul(0.85).oneMinus())
  })()
  const polish = Fn(() => {
    const w = wearTerms()
    return float(0.06).add(w.grit.mul(0.03)).add(w.scuff.mul(0.3))
  })()
  applyCoat(material, coat, polish)
  applyRiderReflection(material, optics.toySky, optics.trees, optics.film)
  return material
}

function rig(template, surface, coating) {
  const result = makeRig(template)
  const { root } = result
  root.traverse((mesh) => {
    if (!mesh.isMesh) return
    if (mesh.material.name === 'Finish') mesh.material = surface
    if (mesh.material.name === 'Aurora' || mesh.material.name === 'Lacquer')
      mesh.material = coating(mesh.material)
    if (mesh.material.map) mesh.material.map.anisotropy = 8
    mesh.receiveShadow = true
    mesh.castShadow = mesh.material === surface
  })
  return result
}

export function createJumper(sky, terrain) {
  const root = new T.Group()
  const parts = {},
    joints = {}
  const color = sky.bounceTint.value.set('#f32418')
  const deck = new T.Color()
  const initialTrees = terrain.obstacles.filter((o) => o[2] === 'pine')
  const optics = {
    pattern: uniform(0),
    flex: uniform(0),
    wear: uniform(0),
    frostLoad: uniform(0),
    film: terrain.water ? uniform(new T.Vector4(0, 0, 0, 0)) : null,
    packedSnow: uniform(new T.Vector4(0, 0, 0, 0)),
    toySky: sky.toySky,
  }
  if (terrain.endless || initialTrees.length)
    optics.trees = { value: Array.from({ length: 6 }, () => new T.Vector3(0, 0, 0.1)) }
  // Keep GLB source materials pristine for Skistua and other live rigs.
  const coatings = new WeakMap()
  function coating(source) {
    if (!coatings.has(source)) {
      const material = physicalCopy(source)
      applyCoat(material, ...toyCoat(source))
      const [roughness, metalness] = toyFinish('', source)
      Object.assign(material, { roughness, metalness })
      if (source.name === 'Lacquer') material.positionNode = flexDeck(optics.flex)
      applyRiderReflection(material, sky.toySky, optics.trees, optics.film)
      coatings.set(source, material)
    }
    const material = coatings.get(source)
    material.color.copy(source.color)
    return material
  }
  const surface = finish(color, deck, optics)
  let retainedBoots = 0
  function polish(r, frames, post) {
    retainedBoots = 0
    let load = 0
    for (let k = 0; k < 240; k += 5) {
      const f = frames[r.tick - 1 - k]
      if (!f || f.air || f.s <= 0) continue
      const decay = Math.exp(-k / 110)
      retainedBoots = Math.max(retainedBoots, bootSnow(f) * decay)
      load += decay * ((f.sink || 0) * 0.44 + 0.018 * Math.abs(f.lean) + 0.044 * f.shock)
    }
    retainedBoots *= Math.exp(-post)
    optics.frostLoad.value = Math.min(0.64, 0.76 * load + 0.16 * sky.weather.value.z)
    if (!optics.trees) return
    // Reproject the six closest pine crowns into a local reflection probe.
    const d = (o) => (o[0] - r.x) ** 2 + (o[1] - r.s) ** 2
    const nearby = terrain.endless ? terrain.trees : initialTrees
    nearby.sort((a, b) => d(a) - d(b))
    nearby.slice(0, 6).forEach((o, i) => {
      const dist = Math.max(0.01, Math.sqrt(d(o)))
      optics.trees.value[i].set(
        (o[0] - r.x) / dist,
        (r.s - o[1]) / dist,
        Math.min(0.72, 0.058 + (o[4] * 0.31) / dist),
      )
    })
  }
  const probe = new T.Vector3()
  const snow = optics.packedSnow.value
  // Attached falls have no separate joint simulation. Use their posed
  // contacts in addition to residue from the recorded run.
  function snowContact(r, time, height, shock = r.shock || 0, snowy = true, tumble) {
    contactSnow(snow, r, time, snowy, retainedBoots * (1 - 0.4 * Math.min(1, shock)), tumble)
    if (tumble || !snowy || time <= 0 || r.finish != null || r.skim) return
    if (!(r.status === 'crash' || r.fall || r.crash)) return
    const contact = (name, radius) => {
      joints[name].getWorldPosition(probe)
      return probe.y <= height(probe.x, -probe.z) + radius
    }
    if (contact('ankleL', 0.21) || contact('ankleR', 0.21)) snow.x = 0.83
    if (contact('neck', 0.2) || contact('hipL', 0.2) || contact('hipR', 0.2)) snow.y = 0.76
    if (contact('wristL', 0.14) || contact('wristR', 0.14)) snow.z = 0.88
    if (contact('head', 0.23)) snow.w = 0.92
  }
  const rigs = []
  const band = new T.Group(),
    emitter = new T.Object3D()
  band.add(emitter)
  emitter.position.set(0, 0.071 * 0.08, -0.304 * 0.08)
  // The lantern downloads the first time the band is shown (moonlight).
  let nightKit = null,
    lampWanted = true,
    banded = false
  Object.defineProperty(band, 'visible', {
    get: () => banded,
    set(value) {
      banded = value
      // A warm-up reveal must not request the night model in daylight.
      band.userData.prewarm = value
      if (value && !nightKit)
        loadLantern().then(() => {
          if (nightKit) return
          nightKit = accessory.clone()
          nightKit.visible = lampWanted
          nightKit.traverse((node) => {
            if (node.isMesh) node.receiveShadow = true
          })
          band.add(nightKit)
        }, () => {})
    },
  })
  band.visible = false
  let current
  const last = [0, 0, 0, 0]
  function pose(lean = 0, air = 0, time = 0, impact = 0, stroke = 0, flex = stroke, reach = stroke, landing = null) {
    last[0] = lean
    last[1] = air
    last[2] = time
    last[3] = impact
    last[4] = stroke
    last[5] = optics.flex.value = flex
    last[6] = reach
    last[7] = landing
    current.pose(lean, air, time, impact, stroke, reach, landing)
    if (current === custom && scarf?.mesh.parent) scarf.move(time, Math.min(1, 0.58 + air), lean, impact)
  }
  let gear, custom, signature, scarf
  // A mould that has not downloaded yet is fetched now and swapped in when it
  // arrives (if it is still the requested look); until then the current one stays.
  let requested
  const loaded = (type, outfit) => (outfit ? WORKSHOP.every((i) => templates[i]) : !!templates[slot(type)])
  function setType(type, outfit) {
    requested = outfit ? JSON.stringify(outfit) : type
    if (!loaded(type, outfit)) {
      const key = requested
      ;(outfit ? workshopReady('high') : loadRider(type)).then(() => {
        if (requested === key) setType(type, outfit)
      }, () => {})
      if (current) return
      type = types[templates.findIndex(Boolean)]
      outfit = undefined
    }
    optics.pattern.value = outfit?.suit || 0
    lampWanted = !outfit?.lamp
    if (nightKit) nightKit.visible = lampWanted
    // Even the newest mould has been played with.
    optics.wear.value = type === 'modern' ? 0.2 : type === 'vintage' ? 1 : 0.47
    deck.set(type === 'nineties' ? '#a71023' : type === 'gold' ? '#1246cb' : '#ffbf0e')
    const index = slot(type)
    const key = outfit && JSON.stringify(outfit)
    if (key && key !== signature) {
      gear ??= createGear(workshopClones(), new T.Group(), palette)
      // Each snapshot owns all of its geometry. Materials, textures and
      // the light rig are reused for every subsequent configuration.
      band.removeFromParent()
      scarf?.mesh.removeFromParent()
      custom?.root.traverse((mesh) => mesh.geometry?.dispose())
      custom = rig(batch(gear.template(outfit), outfit), surface, coating)
      if (outfit.head === 1) {
        scarf ??= createScarf()
        scarf.fit(palette[outfit.colors.suit], outfit.body)
        // Match the inverse head socket used by the workbench collar.
        const socket = custom.parts.head.quaternion.clone().invert()
        scarf.mesh.position.applyQuaternion(socket)
        scarf.mesh.quaternion.premultiply(socket)
        custom.parts.head.add(scarf.mesh)
      }
      signature = key
    }
    const next = outfit ? custom : (rigs[index] ??= rig(templates[index], surface, coating))
    if (current === next) return
    if (current) root.remove(current.root)
    snow.set(0, 0, 0, 0)
    current = next
    root.add(current.root)
    current.parts.head.add(band)
    const fit = [1, 1, 0.99, 0.98, 0.885][index]
    band.scale.setScalar(fit / 0.08)
    band.position.set(0, index === 3 ? 0.031 : 0, index === 3 ? 0.008 : 0)
    band.rotation.x = [0, 0, 0.046, -0.04, 0.179][index]
    Object.assign(parts, current.parts)
    Object.assign(joints, current.joints)
    pose(...last)
  }
  function skiOnly(first) {
    if (parts.head.visible === !first) return
    for (const part of Object.values(parts)) if (part !== parts.ski) part.visible = !first
  }
  function setColor(hex) {
    color.set(hex)
  }
  setType('modern')
  return {
    root,
    pose,
    polish,
    snowContact,
    film: optics.film?.value,
    skiOnly,
    setColor,
    setType,
    parts,
    joints,
    band,
    emitter,
  }
}

// The player's own look is ready before any mode builds its scene.
{
  const look = playableWardrobe()
  startupStage('rider model')
  await (look.outfit ? workshopReady('critical') : loadRider(look.model, 'critical'))
}
