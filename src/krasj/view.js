import * as T from 'three/webgpu'
import { rattle } from '../ski-motion.js'
import { compactLens } from '../gpu/compact-lens.js'
import { METRE } from '../physics.js'
import { routeAhead, thinLensAperture } from '../gpu/miniature.js'
import { calderaReady } from '../gpu/caldera.js'
import { createRenderHost } from '../core/render-host.js'
import { compactTierIndex, isCompactView } from '../gpu/view-policy.js'
import { applySolarPenumbra, balanceSunSky } from '../gpu/architectural-light.js'
import { makeAtmospherePass } from '../gpu/atmosphere-pass.js'
import { resolveWeatherName, skyPreset, tiers } from '../graphics.js'
import { storage } from '../storage.js'
import { makeSky } from '../sky.js'
import { horizon } from '../alpine.js'
import { createJumper, classicMould } from '../jumper.js'
import { rivalBatch } from './rivals.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { height, crossSlope, routeX, HOUSES } from './layout.js'
import { HZ, groundHeight, groundSlope } from './physics.js'
import { OBJECTS } from './layout.js'
import { hillside } from './hillside.js'
import { BRIDGE, landmarks } from './landmarks.js'
import { lodges } from './lodges.js'
import { sightline } from './sightline.js'
import { clearTerrain, longLens } from '../long-lens.js'
import { applyKnock, knocks, materialOf, still } from '../crash-camera.js'
import { props } from './props.js'
import { gulls } from './gulls.js'
import { mist } from './mist.js'
import { illumination } from './illumination.js'
import { impactField, recentImpacts } from './impact-field.js'
import { sweep } from './cinematic.js'
import { impacts } from './impacts.js'

const { smoothstep: ease, lerp, clamp } = T.MathUtils
const { sin, cos, max, min, abs, atan } = Math
const snowAt = (x, s) => groundHeight(s, x)
const pulse = (t, peak, end) => ease(t, 0, peak) * (1 - ease(t, peak, end))
const worldUp = new T.Vector3(0, 1, 0)

function skier(scene, sky, light, reduced, silhouette) {
  const rider = createJumper(sky, { obstacles: [] })
  const pivot = new T.Group()
  scene.add(pivot)
  rider.root.position.set(0, -0.8, 0.24)
  pivot.add(rider.root)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, '#162b55')
  g.addColorStop(1, '#162b5500')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.45, 3.6),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  )
  scene.add(shadow)
  // Local coordinates relative to the binding. The ski and body rotate
  // around the hips during a snag, around the edge for a sideways washout.
  const contacts = [
    [0, 0, -1.31],
    [0, 0, 1.18],
    [-0.12, 0, 0],
    [0.12, 0, 0],
  ].map((p) => new T.Vector3(...p).add(rider.root.position))
  const axis = new T.Vector3()
  const joint = new T.Vector3()
  const q = new T.Quaternion()
  const angles = new T.Euler()
  const residue = {}
  function clearance(point, radius = 0) {
    axis.copy(point).applyQuaternion(pivot.quaternion).add(pivot.position)
    return groundHeight(-axis.z, axis.x) - axis.y + radius
  }
  function bodyPoint(name) {
    const p = rider.joints[name]
    return joint
      .copy(p.position)
      .applyQuaternion(p.parent.quaternion)
      .add(p.parent.position)
      .add(rider.root.position)
  }
  function bodyClearance(name, radius) {
    return clearance(bodyPoint(name), radius)
  }
  let dirty = true
  window.addEventListener('wardrobechange', () => {
    dirty = true
  })
  return (r, time, camera) => {
    if (dirty) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      rider.setColor(color)
      rider.root.traverse(({ material }) => {
        if (material?.colorNode && material.isMeshStandardNodeMaterial) light.suit(material)
      })
      dirty = false
    }
    const gx = crossSlope(r.s, r.x)
    const gs = groundSlope(r.s, r.x)
    const grade = atan(gs * cos(r.yaw) + gx * sin(r.yaw))
    const bank = atan((gx * cos(r.yaw) - gs * sin(r.yaw)) * cos(grade))
    const flight = ease(r.air, 0, 1.1)
    const spin = sin(r.spin * 0.5) ** 2
    // Absolute timestamps make every pose reproducible on a backwards seek.
    const kickAge = time - r.kickAt / HZ
    const compress = pulse(kickAge, 0.057, 0.14)
    const extend = pulse(kickAge - 0.05, 0.105, 0.4)
    // Keep a washout's recovery alive through intervening table hits.
    let graze = 0
    let slide = 0
    for (let i = r.events.length - 1; i >= 0; i--) {
      const hit = r.events[i]
      const age = time - hit.tick / HZ
      if (age >= 0.65) break
      if (hit.secondary) continue
      if (hit.reaction === 'slide') slide += hit.side * pulse(age, 0.16, 0.65)
      if (hit.reaction === 'graze') graze += hit.side * pulse(age, 0.095, 0.41)
    }
    // Blend opposite hits through neutral and let a snag take over smoothly.
    slide = clamp(slide, -1, 1) * (1 - spin)
    graze = clamp(graze, -1, 1) * (1 - abs(slide)) * (1 - spin)
    const lean = r.lean * (1 - abs(slide) - 0.75 * abs(graze)) + slide + 0.75 * graze
    const bend = min(1, r.shock + 0.24 * abs(lean) + (r.lastMask & 1 ? 0.45 : 0) + compress + 0.7 * spin)
    const stroke = bend * (1 - extend)
    // Floors and packed snow both make a loose steel ski chatter.
    const loose = reduced.matches || r.air ? null : rattle(time, r.v)
    rider.root.position.y = -0.8 + (loose?.lift ?? 0)
    rider.pose(lean + (loose?.body ?? 0), flight, time, r.shock, stroke, stroke * (1 - flight), stroke + extend)
    // Use the simulation trail for a delayed response to braking and
    // sideways acceleration. Bindings and collision poses stay unchanged.
    if (!reduced.matches && r.trail.length >= 19) {
      const now = r.trail.at(-1),
        prior = r.trail.at(-10),
        past = r.trail.at(-19)
      const lag = 1 - spin
      const turn = clamp((now.x - 2 * prior.x + past.x) * 1.45, -1, 1) * lag
      const braking = clamp((past.v - now.v) * 0.24, -1, 1) * lag
      const { parts, joints } = rider
      joint.copy(joints.neck.position).applyQuaternion(parts.torso.quaternion).add(parts.torso.position)
      q.setFromEuler(angles.set(-0.11 * braking, 0.08 * turn, 0.13 * turn))
      parts.head.position.sub(joint).applyQuaternion(q).add(joint)
      parts.head.quaternion.premultiply(q)
      for (const side of ['L', 'R']) {
        joint
          .copy(joints['shoulder' + side].position)
          .applyQuaternion(parts.torso.quaternion)
          .add(parts.torso.position)
        q.setFromEuler(angles.set(0.22 * braking, 0, -0.17 * turn))
        for (const limb of ['arm', 'forearm']) {
          const part = parts[limb + side]
          part.position.sub(joint).applyQuaternion(q).add(joint)
          part.quaternion.premultiply(q)
        }
      }
    }
    // One hand braces the graze. Both arms trail the kick, then flare
    // outward during rotation. pose() restores the bind joints first.
    const reach = min(1, spin + flight * 0.64 + r.shock * 0.38 + extend + abs(graze) + abs(slide))
    if (reach > 0.005) {
      const { parts, joints } = rider
      for (const id of ['L', 'R']) {
        const dir = id === 'L' ? -1 : 1
        const brace = max(0, dir * (slide + graze))
        joint
          .copy(joints['shoulder' + id].position)
          .applyQuaternion(parts.torso.quaternion)
          .add(parts.torso.position)
        const sweep = reach * (0.61 + 0.35 * sin(time * 9 + dir)) + brace * 0.63 - extend * 1.42
        q.setFromEuler(angles.set(sweep, 0, dir * (reach * 0.9 - brace * 0.95)))
        for (const limb of ['arm', 'forearm']) {
          const part = parts[limb + id]
          part.position.sub(joint).applyQuaternion(q).add(joint)
          part.quaternion.premultiply(q)
        }
      }
    }
    const yaw = -r.yaw + graze * 0.25 - slide * 0.74
    const roll = lerp(bank + r.lean * 0.3 * (1 - abs(slide)), r.roll, flight) - 0.17 * graze - 1.08 * slide
    const pitch = lerp(grade, r.pitch, flight) + extend * 0.26 - compress * 0.11
    // Keep the bindings planted while carving. During a cartwheel the
    // unspun pose fixes the hip position, leaving the ski free to swing.
    pivot.rotation.set(pitch, yaw, roll, 'YXZ')
    axis.copy(rider.root.position).applyQuaternion(pivot.quaternion)
    pivot.position.set(r.x, r.y, -r.s).sub(axis)
    if (r.tumbling) {
      pivot.rotation.set(
        pitch - r.spin,
        yaw + 0.68 * sin(r.spin),
        roll + spin * 0.57 * cos(r.spin * 0.5),
        'YXZ',
      )
    }
    if (r.air < 1.6) {
      let rise = 0
      for (const p of contacts) rise = max(rise, clearance(p))
      if (r.tumbling || slide) {
        rise = max(
          rise,
          bodyClearance('head', 0.18),
          bodyClearance('hipL', 0.09),
          bodyClearance('hipR', 0.09),
          bodyClearance('wristL', 0.065),
          bodyClearance('wristR', 0.065),
        )
      }
      pivot.position.y += rise
    }
    silhouette.update(camera, pivot, bodyPoint('head'), rider.root.position, contacts)
    const normal = sky.toySky.snowNormal.value.set(-gx, 1, gs).normalize()
    residue.crash = r.tumbling || abs(slide) > 0.45
    residue.s = r.s
    residue.snowTrail = r.trail
    residue.tick = r.tick
    residue.air = r.air
    residue.lean = lean
    rider.snowContact(residue, time, snowAt, r.shock, r.trail.at(-1)?.snow ?? false)
    shadow.position.set(r.x, groundHeight(r.s, r.x) + 0.042, -r.s)
    shadow.quaternion.setFromUnitVectors(worldUp, normal)
    shadow.rotateY(yaw)
    shadow.rotateX(-Math.PI / 2)
    shadow.material.opacity = 0.46 / (1 + r.air * 3)
    return pivot.position
  }
}

// Read the bend from the route geometry, including the merge after each
// fork. Weight both routes near the centre so a steering correction never
// snaps the view to the other path.
function direction(x, s, preview) {
  const left = routeX(s, -1)
  const right = routeX(s, 1)
  const mid = (left + right) * 0.5
  const blend = ease(x, mid - 5, mid + 5)
  const tangent = lerp(routeX(s + 15, -1) - left, routeX(s + 15, 1) - right, blend) / 15
  if (!preview) return tangent
  const centre = (routeX(s + 46, -1) + routeX(s + 46, 1)) * 0.5
  return lerp(tangent, (centre - x) / 46, preview * (1 - ease(abs(x - mid), 4, 11)))
}

const chain = impactField()

function revealChain(cam, target, r, room, canopy, portrait) {
  const { weight, x, s } = recentImpacts(r, HZ, chain)
  // Leave a single contact to the close sweep. The skier can still steer,
  // so keep the lens behind the ski and the next turn in the upper frame.
  const open = ease(weight, 1, 3.3)
  if (!open) return
  // A chain under Bekkejuvet can lift the trailing lens through the deck.
  // Keep the wider framing. Allow 14 units for the long lens to clear
  // the crossing before restoring the extra rise and pullback.
  const ds = r.s - BRIDGE.s
  const bridge = ease(ds, -17, -3) * (1 - ease(ds, 14, 28)) * (1 - ease(abs(r.x - BRIDGE.x), 6, 12))
  const outside = 1 - max(room, canopy, bridge)
  const eye = cam.position
  const reach = open * outside
  const side = clamp(x - r.x, -4, 4)
  const back = clamp(r.s - s, -2, 6)
  eye.x += reach * (0.9 * (eye.x - r.x) - 0.45 * side)
  eye.z += open * (1.1 + outside * (2.2 + portrait))
  eye.y = max(groundHeight(-eye.z, eye.x) + 1.35, eye.y + open * (0.4 + outside * 3.4))
  target.x += open * side * (0.28 - 0.12 * portrait)
  target.z += open * back * 0.32
  cam.fov += open * (13 + room * 4)
}

const toy = new T.Vector3()
const blow = still()
const felt = { material: 'wood', force: 0, side: 1 }
// Chain reactions down the street do not reach the lens.
function describe(event) {
  if (event.secondary) return null
  felt.material = materialOf(event.kind)
  felt.force = min(1, 0.45 + OBJECTS[event.id].points / 600)
  felt.side = event.side
  return felt
}
const back = { reach: 1, clear: clearTerrain((x, s) => groundHeight(s, x), 1.35) }

function position(cam, target, r, time, phase, angle, reduced, photo, cinematic, lift) {
  const { s, x, vx } = r
  const portrait = 1 - ease(cam.aspect, 0.55, 1.3)
  const launch = phase === 'ready'
  const base = height(s, x),
    jump = min(4, max(0, r.y - base))
  let room = 0
  for (const h of HOUSES) {
    room = max(
      room,
      ease(s, h.s - 15, h.s + 1) *
        (1 - ease(s, h.s + h.d - 1, h.s + h.d + 11)) *
        (1 - ease(abs(x - h.x), h.w / 2, h.w / 2 + 4)),
    )
  }
  // What the skier runs into sets how the lens shakes (crash-camera.js).
  // A landing has no object and keeps the plain jolt.
  const hit = !reduced && knocks(blow, r, HZ, describe)
  const impact = reduced || hit ? 0 : r.shock
  const boost = reduced ? 0 : 1 - ease(time - r.kickAt / HZ, 0, 0.58)
  cam.zoom = photo?.zoom ?? 1
  if (photo) {
    const { azimuth, elevation } = photo
    const reach = 5.2 * cos(elevation)
    const z = reach * cos(azimuth) - s
    target.set(x, r.y + 0.86, -s)
    cam.position.set(
      x + reach * sin(azimuth),
      max(groundHeight(-z, x + reach * sin(azimuth)) + 0.48, target.y + 5.2 * sin(elevation)),
      z,
    )
    cam.fov = 45 + portrait * 14
  } else if (launch) {
    // Keep the skier clear of the title block in both orientations.
    const yaw = reduced ? 0 : 0.1 * sin(time * 0.36)
    cam.position.set(3.6 + yaw * 5, 3.45, 5.9)
    target.set(-1.8 + portrait * 1.53, 0.25 - portrait * 1.47, -0.77 + portrait * 0.6)
    cam.fov = 49 + portrait * 16
  } else {
    const close = angle === 'close'
    const high = angle === 'high'
    const shoulder = angle === 'left' ? -1 : angle === 'right' ? 1 : 0
    // Lift and widen on approach, before the last viable turn. Stay
    // lower through doors and at the timber bridge underpass.
    const preview = max(
      1 - ease(s, 47, 75),
      ease(s, 132, 165) * (1 - ease(s, 189, 214)),
      ease(s, 257, 281) * (1 - ease(s, 307, 332)),
    )
    const follow = !shoulder && !close && !high
    // Ease toward the debris on impact and unwind before the next turn.
    // Keep the lens inside the doorway and centre the toy above the HUD.
    const arc = cinematic && follow && !reduced ? sweep(r) : 0
    const wide = follow ? preview * (1 - room) * (1 - arc) : 0
    const distance =
      (close ? 4.15 : high ? 7.4 : shoulder ? 4.8 : 6.45) +
      portrait * 0.48 -
      room * 0.55 - arc * 1.7 +
      wide * (1.1 - portrait * 0.75)
    const heading = follow ? direction(x, s, wide) * (1 - room) : 0
    const steer = min(1.6, max(-1.6, vx * 0.085))
    const orbit = arc * (r.burstSide || 1) * lerp(3.5, 1.35, room)
    const side = shoulder * lerp(5.5, 2.45, room) + orbit - steer - heading * 2.4
    // Enter the building with the lens below the lintel, even as the
    // café ramp lifts the ski. Duck under the outdoor market canvas too.
    const canopy = ease(s, 151, 171) * (1 - ease(s, 199, 215))
    const clearance = groundHeight(s - distance, x + side) + 1.35
    const outdoor = lerp((high ? 8.8 : close ? 2.9 : 4.6) + wide * (2.05 - portrait * 0.65), 3.8, canopy)
    const eye = lerp(outdoor - arc * 1.65, 2.94 - arc * 0.85, room)
    const y = max(clearance, base + eye + jump * lerp(0.5, 0.13, max(room, canopy)))
    cam.position.set(
      x + side + impact * 0.095 * sin(time * 64),
      y + impact * 0.155 * sin(time * 50),
      distance - s,
    )
    const ahead = shoulder || close ? 0.5 : lerp(lerp(2.3 + wide * 1.85, 1.3, room), 0.2, arc)
    const aimX = x + (steer * 0.67 + heading * ahead * 0.6) * (1 - arc)
    const dip = height(s + ahead, aimX) - base
    target.set(aimX, base + 1.16 + jump * 0.75 + 0.59 * dip, -s - ahead)
    cam.fov =
      (close ? 58 : high ? 62 : 66) + portrait * 12 + wide * (1.5 + portrait * 7.5) + boost * 6 - impact * 2 - arc * 7
    if (cinematic && follow && !reduced) revealChain(cam, target, r, room, canopy, portrait)
  }
  cam.lookAt(target)
  if (!photo && !launch) cam.rotateX(-lift)
  if (!photo && !launch && !reduced) cam.rotateZ(-0.045 * r.lean + impact * 0.017 * sin(time * 47))
  cam.updateProjectionMatrix()
  // Doors and the market canvas close in on a lens that steps back.
  const indoors = max(room, ease(s, 151, 171) * (1 - ease(s, 199, 215)))
  back.reach = photo || launch ? 1 : lerp(1.6, 1.15, indoors)
  longLens(cam, toy.set(x, r.y + 0.8, -s), back)
  if (hit && !photo && !launch) applyKnock(cam, blow, 1.4)
}

export async function makeView(canvas) {
  const mobile = isCompactView({ coarse: matchMedia('(pointer:coarse)').matches, width: innerWidth })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const params = new URLSearchParams(location.search)
  const tier = compactTierIndex({
    requested: params.get('grafikk'),
    stored: storage.getItem('graphics'),
    mobile,
  })
  canvas.dataset.graphicsTier = tiers[tier]
  const weather = resolveWeatherName(params, storage.getItem('light'))
  // Renderer, timestamps, frame budget, viewport and shadow policy: the shared render host.
  const [light, host] = await Promise.all([
    illumination(weather),
    createRenderHost(canvas, {
      tier,
      mobile,
      antialias: tier === 0,
      powerPreference: 'high-performance',
    }),
  ])
  const { renderer } = host
  const camera = new T.PerspectiveCamera(60, 1, 0.08, 5700)
  const target = new T.Vector3()
  const focusAxis = new T.Vector3()
  const scene = new T.Scene()
  host.shadows(scene)
  const evening = weather === 'natt' || weather === 'blaatime'
  const preset = skyPreset(weather)
  scene.fog = new T.FogExp2(preset.haze, max(0.012, preset.density))
  const { uniforms: sky } = makeSky(renderer, {
    night: weather === 'natt',
    preset,
    direction: evening ? null : new T.Vector3(0.72, 0.69, -0.4),
  })
  sky.quality.value = tier
  const dome = horizon(scene, mobile || !tier, sky, false, true)
  const lens = compactLens(renderer, tier, dome, 'krasj')
  // Count every pass, including the scene underneath the lens quad.
  renderer.info.autoReset = false
  const atmosphere = makeAtmospherePass()
  sky.toySky.capture()
  const sun = new T.DirectionalLight(preset.light, preset.power)
  sun.castShadow = !evening || tier === 2
  sun.shadow.mapSize.setScalar(mobile || !tier ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, near: 1, far: 100 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00016
  sun.shadow.normalBias = 0.027
  applySolarPenumbra(sun, { tier, occluderDistance: 12 })
  const hemi = new T.HemisphereLight(preset.ambient, preset.bounce, preset.fill + (evening ? 0.6 : 0.27))
  balanceSunSky({ sun, hemi }, { evening })
  scene.add(sun, sun.target, hemi)
  const silhouette = sightline()
  const options = { mobile, tier, evening, reduced, sky, light, silhouette }
  const updates = await Promise.all([
    light.update,
    gulls(scene, options),
    mist(scene, options),
    hillside(scene, options),
    lodges(scene, options),
    landmarks(scene, options),
    props(scene, options),
    impacts(scene, options),
  ])
  const animate = skier(scene, sky, light, reduced, silhouette)
  await calderaReady('snow')
  // Scale the drawing buffer by frame rate. Film links, replays and photos
  // render every frame at full resolution so the same shot gives the same image.
  host.viewport(camera)
  const touch = matchMedia('(any-pointer:coarse), (max-width:850px)')
  let rivals
  function draw(r, time, phase, shot, photo, opponents, cinematic = false) {
    const { angle = 'follow' } = shot ?? {}
    renderer.info.reset()
    // Ready and result screens draw at most 30 Hz on purpose: not a GPU measure.
    host.frame(phase, {
      locked: !!shot || !!photo || phase === 'replay',
      idle: phase === 'ready' || phase === 'result',
    })
    if (opponents && !rivals) {
      // The classic mould streams in on the first rival; draw them once it has.
      const mould = classicMould()
      if (mould) rivals = rivalBatch(scene, mould)
    }
    rivals?.(r, phase === 'run' && !photo ? opponents : null)
    // Make room for both the combo and thumb controls on short screens.
    const controls = phase === 'replay' || touch.matches
    const lift = controls ? clamp(158 / innerHeight - 0.245, 0, 0.26) : 0
    position(camera, target, r, time, phase, angle, reduced.matches, photo, cinematic, lift)
    const pivot = animate(r, time, camera)
    for (const update of updates) update(r, time, camera)
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    sun.target.position.set(r.x, height(r.s + 6, r.x), -r.s - 6)
    sun.position.copy(sun.target.position).addScaledVector(sky.daylight.value, 48)
    atmosphere.capture(renderer, scene, camera)
    atmosphere.aimSun(camera, sky.solar.value, sky.night.value, sky.weather.value.x)
    const route = phase === 'run' && !shot && !photo && !r.tumbling && !r.done ? routeAhead(r.v) : 0
    // Long-lens compression moves the camera back outdoors and brings it
    // closer under lintels. Measure axial distance after those moves.
    let aperture = photo ? 0.024 : 0.015
    if (tier && !photo && !shot && (phase === 'ready' || phase === 'run')) {
      focusAxis.set(0, 0, 1).applyQuaternion(camera.quaternion)
      const focusMm = (focusAxis.dot(camera.position) - focusAxis.dot(pivot)) * METRE * 1000
      aperture = min(aperture, thinLensAperture(camera.fov, focusMm, 4))
    }
    lens.draw(camera, pivot, aperture, (frame) => {
      renderer.setRenderTarget(frame)
      atmosphere.blit(renderer, { focus: !!frame })
      renderer.autoClear = false
      try {
        renderer.render(scene, camera)
      } finally {
        renderer.autoClear = true
      }
    }, route)
  }
  // The renderer has updated camera matrices by the time the HUD is drawn.
  const point = new T.Vector3()
  function projectTarget(object) {
    point.set(object.x, object.base + object.h, -object.s).project(camera)
    if (point.z > 1 || point.z < -1 || Math.abs(point.x) > .94 || Math.abs(point.y) > .9) return null
    return point
  }
  return {
    host,
    draw,
    renderer,
    camera,
    weather,
    projectTarget,
    prewarm: (draws) => host.prewarm([scene], draws),
  }
}
