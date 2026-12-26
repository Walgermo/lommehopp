import { OWN_FOCUS, transparentFocus } from './gpu/transparent-focus.js'
import { cabinX } from './crossing.js'
import * as T from 'three/webgpu'
import {
  abs, cameraProjectionMatrix, cross, min, normalGeometry,
  Fn, attribute, cameraWorldMatrix, dot, float, max, modelViewMatrix, normalView,
  positionGeometry, positionViewDirection, smoothstep as ramp, texture, uniform, vec2, vec4, viewportSize,
  materialColor, varying,
  clamp as tslClamp,
} from 'three/tsl'
import { skyReflectionUV } from './toy-reflection.js'
import { calderaFinish, calderaMap } from './gpu/caldera.js'
import { billboardGeometry, billboardVertex, particleCenter, softDisc } from './gpu/billboards.js'
import { assets } from './core/assets.js'

const { smoothstep, clamp } = T.MathUtils
// At the solo handoff the simulation still has 0.48 units to fall from rest.
// Ease the visual offset to zero during that last fraction of a second,
// matching the cabin release velocity without touching the recorded pose.
const remaining = Math.sqrt((2 * 0.48) / 9.81)
const presentationTail = remaining * 2 * Math.sqrt(0.08) // 8 cm toy scale, half-speed opening
const lead = (2.52 * presentationTail) / (0.54 + presentationTail)
export function dropTail(seconds) {
  return lead * Math.max(0, 1 - seconds / remaining) ** 2
}

const RUSH_SETTLE = 0.38
const SUPPORTS_OPEN = -0.64

// Render only. Rush uses the room clock. Solo hands the last 0.48 units
// of clearance to the existing 120 Hz simulation at the start signal.
export function dropFrame(elapsed, duration, reduced, solo = false) {
  const left = duration - elapsed
  const label = left > 2 ? '' : left > 1 ? '2' : left > 0 ? '1' : 'Kjør!'
  const t = (solo ? 0 : RUSH_SETTLE) - left
  const brake = solo ? 0.72 : 1.08
  const fall = clamp(1 + t / 0.54, 0, 1)
  return {
    // The countdown includes the traverse over the start. Brake at the gate
    // before the supports open, even on the shorter retry countdown.
    approach: reduced ? 0 : 12 * clamp((left - brake) / (duration - brake), 0, 1) ** 1.65,
    label,
    reduced,
    solo,
    left,
    t,
    fall,
    tilt: smoothstep(fall, 0, 1),
    lift: solo ? 2.52 - (2.52 - lead) * fall * fall : 3 * (1 - fall * fall),
    shock: reduced || t < 0 ? 0 : Math.exp(-11 * t),
    burst: reduced || solo || t <= 0 || t >= RUSH_SETTLE ? 0 : 1 - t / RUSH_SETTLE,
  }
}

// Solo starts can slide across the gate. Keep the approach inside the
// right pylon even at the outside mark. Rush cabins must stay equidistant.
export function boardingX(x, frame) {
  const travel = frame.solo ? 5 - x / 3 : 12
  return x + travel * (frame.approach / 12)
}

// The window mask travels with the joined cabin, including the painted streaks.
// Share one finish across every station and crossing cabin in this scene.
// Fjordrush changes worlds without replacing the lifts, so rebind on each vote.
export function gondolaGlass(sky) {
  const map = texture(new T.Texture())
  const weather = uniform(new T.Vector3())
  function setSky(next) {
    map.value = next.toySky.value
    weather.value = next.weather.value
  }
  if (sky) setSky(sky)
  let finish
  function mount(m) {
    if (!m.isMesh) return
    m.castShadow = true
    // Carrier fallback, moving supports and older cached models have no mask.
    if (!m.geometry.hasAttribute('_glass')) return
    if (!finish) {
      const { metalness, roughness, vertexColors, side } = m.material
      finish = new T.MeshStandardNodeMaterial({ metalness, roughness, vertexColors, side })
      // The joined GLB has no UVs. An oblique projection in cabin space
      // keeps wear on the enamel as the lift moves, including the roof.
      const glass = attribute('_glass', 'float')
      const enamel = float(1).sub(glass)
      const chart = varying(positionGeometry.xy.add(vec2(-0.71, 0.71).mul(positionGeometry.z)))
      const steel = texture(calderaMap('steel'), chart)
      finish.colorNode = materialColor.rgb.mul(steel.a.sub(0.5).mul(0.42).mul(enamel).add(1))
      finish.roughnessNode = steel.b.sub(0.38).mul(0.54).mul(enamel).add(roughness).clamp(0.17, 0.72)
      finish.emissiveNode = Fn(() => {
        const ray = positionViewDirection.negate().reflect(normalView).transformDirection(cameraWorldMatrix)
        const skyLight = map.sample(skyReflectionUV(ray)).level(weather.x.mul(2).add(1.4)).rgb
        const edge = float(1).sub(tslClamp(dot(normalView, positionViewDirection), 0, 1))
        const glint = edge.mul(edge).mul(0.42).add(0.085).mul(float(1).sub(weather.x.mul(0.55)))
        // Fade below the horizon, preserving the baked snow bank at the sill.
        return skyLight.mul(glint).mul(ramp(-0.32, 0.12, ray.y)).mul(glass)
      })()
    }
    m.material = finish
  }
  return { setSky, mount }
}

let template, loadedCar
async function loadCar() {
  // Keep the carrier usable if the model is unavailable on a slow connection.
  const scene = await assets
    .model('/gondol.glb', { priority: 'high', signal: AbortSignal.timeout(5000) })
    .then((model) => model.scene)
    .catch(() => {
      const car = new T.Group()
      const shell = new T.Mesh(
        new T.BoxGeometry(2, 1.7, 2.7),
        new T.MeshStandardMaterial({ color: 0xc52c24 }),
      )
      shell.position.y = 0.85
      const hook = new T.Mesh(
        new T.BoxGeometry(0.1, 1.2, 0.1),
        new T.MeshStandardMaterial({ color: 0x263142 }),
      )
      hook.position.y = 2.3
      car.add(shell, hook)
      return car
    })
  // Two sliding ski supports open before the skier pitches into the slope.
  const frame = new T.Group()
  const hanger = calderaFinish(
    new T.MeshStandardNodeMaterial({ color: 0x1d2c3b, roughness: 0.52, metalness: 0.28 }),
    'steel',
    { repeat: [0.11, 3], strength: 0.38 },
  )
  const runner = new T.MeshStandardMaterial({ color: 0xf5af27 })
  const arm = new T.Group()
  const shoe = new T.Mesh(new T.BoxGeometry(0.24, 0.06, 1.46), runner)
  shoe.position.set(-0.1, -1.92, 0)
  arm.add(shoe)
  for (const z of [-0.62, 0.62]) {
    const post = new T.Mesh(new T.BoxGeometry(0.052, 2.01, 0.055), hanger)
    post.position.set(0, -0.92, z)
    arm.add(post)
  }
  const other = arm.clone()
  other.scale.x = -1
  frame.add(arm, other, scene)
  loadedCar = frame
  return frame
}

// In solo the existing ski simulation already emits snow on contact.
// In Rush the jumper settles before the race begins, so sample the same
// ballistic fan on both views without writing into the live snow bed.
function makePuff() {
  const positions = new T.InstancedBufferAttribute(new Float32Array(72 * 3), 3).setUsage(T.DynamicDrawUsage)
  const geo = billboardGeometry({ particleCenter: positions })
  const mat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  const opacity = uniform(0)
  mat.vertexNode = Fn(() => {
    const depth = max(0.1, modelViewMatrix.mul(vec4(particleCenter, 1)).z.negate())
    const diameter = viewportSize.y.mul(0.064 * 0.5).div(depth)
    return billboardVertex(particleCenter, tslClamp(diameter, 1, 48))
  })()
  mat.opacityNode = softDisc().mul(opacity)
  const puff = new T.Mesh(geo, mat)
  puff.frustumCulled = false
  return {
    puff,
    update(t, burst) {
      puff.visible = burst > 0
      if (!puff.visible) return
      opacity.value = 0.88 * Math.sqrt(burst)
      for (let i = 0; i < positions.count; i++) {
        const z = ((i * 31) % 71) / 40 - 0.87
        const dx = (i % 2 ? -1 : 1) * (0.12 + (1.35 + ((i * 0.41) % 2.3)) * t)
        const dy = t * (1.35 + ((i * 0.67) % 2.1) - 8.7 * t)
        positions.setXYZ(i, dx, 0.07 + 0.9 * z + dy, z)
      }
      positions.needsUpdate = true
    },
  }
}

const CABLE_RADIUS = 0.04

// A distant haul rope can fall between pixel centres. Rasterize a
// slightly wider support, then integrate the original silhouette over one
// pixel. Keep the physical tube for the shadow map and the near station.
function filteredRope(tube, downhill = false) {
  const { radius: worldRadius, radialSegments } = tube.parameters
  // In downhill views the cable can turn almost end-on. Follow each
  // ring's tangent instead of assuming the transverse station axis.
  if (downhill) {
    const axis = new T.BufferAttribute(new Float32Array(tube.attributes.position.count * 3), 3)
    for (let i = 0; i < axis.count; i++) {
      const t = tube.tangents[Math.floor(i / (radialSegments + 1))]
      axis.setXYZ(i, t.x, t.y, t.z)
    }
    tube.setAttribute('ropeAxis', axis)
  }
  const mat = new T.MeshStandardNodeMaterial({
    color: 0x394b60, roughness: 0.68, metalness: 0.25, transparent: true, depthWrite: false,
  })
  const radius = varying(float())
  const offset = varying(float())
  mat.positionNode = Fn(() => {
    const centre = positionGeometry.sub(normalGeometry.mul(worldRadius))
    const view = modelViewMatrix.mul(vec4(centre, 1))
    const px = viewportSize.y.mul(0.5).mul(cameraProjectionMatrix[1].y).div(max(0.1, view.z.negate()))
    radius.assign(px.mul(worldRadius))
    // Polygonal tube, so allow for the shortest projected apothem.
    const support = radius.add(0.5).div(Math.cos(Math.PI / radialSegments))
    const tangent = downhill
      ? modelViewMatrix.mul(vec4(attribute('ropeAxis', 'vec3'), 0)).xyz
      : modelViewMatrix[0].xyz
    const side = cross(view.xyz, tangent)
    const across = side.div(max(0.00001, side.length()))
    offset.assign(dot(modelViewMatrix.mul(vec4(normalGeometry, 0)).xyz, across).mul(support))
    return centre.add(normalGeometry.mul(support.div(px)))
  })()
  mat.opacityNode = tslClamp(radius.add(0.5).sub(abs(offset)), 0, min(1, radius.mul(2)))
  mat.castShadowPositionNode = positionGeometry
  return transparentFocus(mat, OWN_FOCUS)
}

// A fixed, slightly sagging crossbeam between two pylons outside the start
// lanes. The footings follow the actual hillside, even on the banked start.
export function cableway(scene, height, span, length, station = 0) {
  const base = height(0, station) + (station ? 3.5 : 0)
  const rise = (x) => 0.38 * (x / span) ** 2
  const top = base + 7.82 + rise(span)
  const steel = calderaFinish(
    new T.MeshStandardNodeMaterial({ color: 0x394b60, roughness: 0.68, metalness: 0.25 }),
    'steel',
    { repeat: [1, 6], contrast: 0.52 },
  )
  const paint = new T.MeshStandardMaterial({ color: 0xc32f1e })
  const structure = new T.Group()
  structure.position.z = -station
  scene.add(structure)
  function add(geometry, material, x, y) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(x, y, 0)
    mesh.castShadow = true
    structure.add(mesh)
  }
  for (const x of [-span, span]) {
    const foot = Math.min(top - 1, height(x, station) - 0.55)
    add(new T.CylinderGeometry(0.12, 0.23, top - foot, 10), steel, x, (top + foot) / 2)
    add(new T.CylinderGeometry(0.32, 0.4, 1.85, 10), paint, x, foot + 0.92)
    add(new T.BoxGeometry(0.88, 0.21, 0.46), steel, x, top - 0.08)
    add(new T.BoxGeometry(0.91, 0.07, 0.49), new T.MeshLambertMaterial({ color: 0xdbeaf5 }), x, top + 0.06)
  }
  // The carrier wheels sit 2.90 above the cabin. All riders share this
  // transverse cable, leaving the view down the piste free of wires.
  const points = Array.from({ length: 17 }, (_, i) => {
    const x = span * (i / 8 - 1)
    return new T.Vector3(x, base + 7.82 + rise(x), 0)
  })
  const rope = new T.TubeGeometry(new T.CatmullRomCurve3(points), 32, CABLE_RADIUS, 6)
  add(rope, station ? filteredRope(rope) : steel, 0, 0)
  if (!length) return { base, rise, structure }
  // Continue down the flank from the outside pylon towards the finish.
  // Keep the return line clear of the start lanes, including packed races.
  const descent = [points.at(-1)]
  for (let start = 0; start < length; start += 56) {
    const end = Math.min(length, start + 56)
    const y = descent.at(-1).y
    const far = height(span, end) + 13
    for (let i = 1; i <= 8; i++) {
      const t = i / 8
      descent.push(new T.Vector3(span, y + (far - y) * t - 3 * t * (1 - t), -start - (end - start) * t))
    }
  }
  const downhill = new T.TubeGeometry(new T.CatmullRomCurve3(descent), Math.ceil(length / 2), 0.029, 5)
  add(downhill, filteredRope(downhill, true), 0, 0)
  return { base, rise, structure }
}

// Use the same suspension and cabin as the start, without the drop tray.
// Mount once per scene and share the loaded geometry and shadow materials.
export function crossingLift(scene, line, glass) {
  let terrain, cable
  const cars = new T.Group()
  scene.add(cars)
  template ??= loadCar()
  template.then((asset) => {
    for (let i = 0; i < 2 * line.span / line.spacing; i++) {
      const car = asset.children[2].clone()
      car.traverse(glass.mount)
      cars.add(car)
    }
  })
  return (s, seconds, height, still) => {
    const active = s > line.s - 160 && s < line.s + 60
    cars.visible = active
    if (cable) cable.structure.visible = active
    if (!active) return
    if (terrain !== height) {
      if (cable) {
        cable.structure.removeFromParent()
        cable.structure.traverse((m) => {
          m.geometry?.dispose()
          m.material?.dispose()
        })
      }
      terrain = height
      cable = cableway(scene, height, line.span, 0, line.s)
    }
    cars.children.forEach((car, i) => {
      const x = cabinX(line, still ? 1 : seconds, i)
      car.position.set(x, cable.base + 4.92 + cable.rise(x), -line.s)
      car.rotation.z = still ? 0 : .018 * Math.sin(seconds * 2 + i)
    })
  }
}

export function createDrop(scene, glass) {
  const rig = new T.Group()
  rig.visible = false
  scene.add(rig)
  let frame, spray, release
  template ??= loadCar()
  function mount(asset) {
    frame = asset.clone()
    frame.traverse(glass.mount)
    rig.add(frame)
  }
  function place(line, carX, t, reduced) {
    const move = reduced ? 0 : -1.25 * smoothstep(t, -0.23, 0.65)
    rig.position.set(carX, line.base + line.rise(carX + move) + 4.92, 0)
    frame.position.x = move
  }
  const ready = loadedCar ? mount(loadedCar) : template.then(mount)
  return {
    ready,
    // Finish the same short traverse at the boarding lane. The rider can
    // steer away immediately, and the race clock can freeze in photo mode.
    depart(seconds, line) {
      rig.visible = !!release && line.structure.visible
      if (!rig.visible) return
      place(line, rig.position.x, seconds + (release.solo ? 0 : RUSH_SETTLE), release.reduced)
      frame.children[0].visible = frame.children[1].visible = false
      if (spray) spray.puff.visible = false
    },
    update(f, x, y, line) {
      // Lobby previews and rolling starts must not leave a parked cabin.
      release = frame && f?.t >= SUPPORTS_OPEN ? f : null
      rig.visible = !!frame && !!f
      if (!rig.visible) return f?.lift ?? 0
      const carX = boardingX(x, f)
      const offset = line.base + line.rise(carX) - y
      place(line, carX, f.t, f.reduced)
      const open = smoothstep(f.t, SUPPORTS_OPEN, -0.45)
      const width = 0.35 + 0.4 * open
      frame.children[0].position.x = width
      frame.children[1].position.x = -width
      frame.scale.x = f.solo ? 1 : 0.84
      const retract = smoothstep(f.t, -0.53, -0.23)
      frame.children[0].scale.y = frame.children[1].scale.y = 1 - 0.98 * retract
      frame.children[0].visible = frame.children[1].visible = true
      if (!f.solo) {
        if (!spray) {
          spray = makePuff()

          rig.add(spray.puff)
        }
        spray.puff.position.y = y - rig.position.y
        spray.update(f.t, f.burst)
      }
      return f.lift + offset * (1 - f.fall * f.fall)
    },
  }
}
