import * as T from 'three/webgpu'
import { compactLens } from '../gpu/compact-lens.js'
import { routeAhead } from '../gpu/miniature.js'
import { calderaReady } from '../gpu/caldera.js'
import { createRenderHost } from '../core/render-host.js'
import { compactTierIndex, isCompactView } from '../gpu/view-policy.js'
import { endPassFrame } from '../gpu/pass-timing.js'
import {
  applySolarPenumbra,
  balanceSunSky,
  waterBounceIntensity,
  WATER_BOUNCE_COLOR,
} from '../gpu/architectural-light.js'
import { makeSky } from '../sky.js'
import { horizon } from '../alpine.js'
import { createJumper } from '../jumper.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { resolveWeatherName, skyPreset, tiers } from '../graphics.js'
import { storage } from '../storage.js'
import { EXIT, FINISH, HZ, MAX_TICKS, courseRun, height, slope } from './physics.js'
import { pondFilm } from '../rider-contact.js'
import { landingStroke } from '../ski-motion.js'
import { framePondCamera, pondAperture } from './camera.js'
import { clearTerrain, longLens } from '../long-lens.js'
import { createArena } from './arena.js'
import { createShoreField } from './shore-field.js'
import { createShoreSurface } from './shore-surface.js'
import { createWater } from './water.js'
import { pondPoseAt, stepWithTrail } from './wake.js'
import { createSpray } from './spray.js'

const { smoothstep: ease } = T.MathUtils

export async function makeView(canvas) {
  const finishes = calderaReady('basalt', 'plaster', 'cedar', 'linen', 'pebbles')
  const mobile = isCompactView({
    coarse: matchMedia('(pointer:coarse)').matches,
    width: innerWidth,
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const prefs = new URLSearchParams(location.search)
  const tier = compactTierIndex({
    requested: prefs.get('grafikk'),
    stored: storage.getItem('graphics'),
    mobile,
  })
  canvas.dataset.graphicsTier = tiers[tier]
  const low = mobile || tier === 0
  // Renderer, timestamps, frame budget and viewport: the shared render host.
  const host = await createRenderHost(canvas, {
    tier,
    mobile,
    antialias: tier === 0,
    powerPreference: 'high-performance',
    viewZ: tier > 0,
  })
  const { renderer } = host
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(47, 1, 0.07, 5700)
  const target = new T.Vector3()
  const focus = new T.Vector3()
  const back = { reach: 1, clear: clearTerrain((x, s) => height(s), 0.9) }
  // Match park/alpine weather bootstrap so ?vaer=sol keeps winter sun on-screen.
  const skyName = resolveWeatherName(prefs, storage.getItem('light'))
  const evening = skyName === 'natt' || skyName === 'blaatime'
  const preset = skyPreset(skyName)
  const { light, power, ambient, bounce, fill, haze } = preset
  scene.fog = new T.FogExp2(haze, preset.snow ? 0.0057 : 0.0033)
  // In daylight the disc sits in the sky notch above the central ridge.
  const sky = makeSky(renderer, {
    night: skyName === 'natt',
    preset,
    direction: evening ? new T.Vector3(-0.4, 0.64, -0.67) : new T.Vector3(0.05, 0.18, -0.982),
  })
  const { uniforms } = sky
  uniforms.quality.value = tier
  uniforms.toySky.capture()
  const direction = uniforms.daylight.value
  const dome = horizon(scene, low, uniforms, true)
  const lens = compactLens(renderer, tier, dome, 'pond')
  sky.horizon = dome
  dome.children[0].renderOrder = 6
  const sun = new T.DirectionalLight(light, power)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(low ? 1024 : 2048)
  Object.assign(sun.shadow.camera, {
    left: -18,
    right: 18,
    top: 18,
    bottom: -18,
    near: 1,
    far: 95,
  })
  sun.shadow.camera.updateProjectionMatrix()
  // r187 checks LightShadow per camera. Reuse the previous map in the
  // clipped mirror, then refresh once in the first full scene draw.
  sun.shadow.autoUpdate = false
  sun.shadow.needsUpdate = true
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.021
  applySolarPenumbra(sun, { tier, occluderDistance: 10 })
  const hemi = new T.HemisphereLight(ambient, bounce, evening ? fill + 0.44 : fill)
  balanceSunSky({ sun, hemi }, { evening })
  // Diffuse water bounce onto banks / cabin undersides (LOM-13 owns specular water).
  const poolBounce = new T.HemisphereLight(WATER_BOUNCE_COLOR, 0x1a3a42, waterBounceIntensity(sun.intensity))
  scene.add(sun, sun.target, hemi, poolBounce)

  const options = { renderer, camera, sky, sun, mobile, tier, reduced, evening }
  const rider = createJumper(uniforms, { obstacles: [], water: true })
  rider.root.name = 'pondRider'
  rider.root.traverse((obj) => {
    if (obj.isMesh) obj.renderOrder = 2
  })
  scene.add(rider.root)
  // The ghost follows the stored ski pose. It never writes depth or
  // contacts water and disappears on top of the player's ski.
  const ghost = new T.Mesh(
    new T.CapsuleGeometry(0.18, 1.65, 3, 8).rotateX(Math.PI / 2).scale(1, 0.16, 1),
    new T.MeshBasicMaterial({ color: 0x14ffcd, transparent: true, opacity: 0.65, depthWrite: false }),
  )
  ghost.name = 'pondPaceSki'
  ghost.visible = false
  ghost.renderOrder = 3
  scene.add(ghost)
  // The snow shows the wash and the water drives it, so they share its state.
  const shore = createShoreSurface(createShoreField(), uniforms.toySky.value)
  const arena = createArena(scene, { ...options, shore })
  arena.light.rider(rider.root)
  const water = createWater(scene, { ...options, updateBuoys: arena.updateBuoys, arch: arena.arch, shore })
  // The overlay preserves the skier's depth. Spray needs the moving surface
  // there, while the single-pass tier already writes water depth.
  const spray = createSpray(scene, {
    ...options,
    hemi,
    snow: preset.snow,
    field: water.useSsr ? water.field : null,
  })
  await finishes
  // No compileAsync here: it built canvas-target pipelines the lens never
  // draws, which kept linking after the loading label. prewarm() below runs
  // the real lens path instead.
  let dirty = true
  function changed() {
    dirty = true
  }
  window.addEventListener('wardrobechange', changed)
  window.addEventListener('storage', changed)
  // Scale the drawing buffer by frame rate; stills and replays stay sharp.
  const viewport = host.viewport(camera)
  function draw(r, time, mode, photo, pace) {
    if (dirty && (mode === 'ready' || !r.tick || !viewport.width)) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      rider.setColor(color)
      arena.light.rider(rider.root)
      rider.root.traverse((obj) => {
        if (obj.isMesh) obj.renderOrder = 2
      })
      dirty = false
    }
    // Only play and replay draw every frame; the other phases idle at 25 Hz.
    host.frame(mode, { locked: !!photo || mode === 'replay', idle: mode !== 'play' })
    const { x, y, s, pitch, roll, yaw } = r
    ghost.visible =
      !!pace &&
      pace.phase === 'water' &&
      r.phase === 'water' &&
      (Math.abs(pace.x - x) > 0.45 || Math.abs(pace.s - s) > 2)
    if (ghost.visible) {
      ghost.material.opacity = 0.64 * (1 - ease(s - pace.s, 1, 6))
      ghost.position.set(pace.x, pace.y + 0.12, -pace.s)
      ghost.rotation.set(pace.pitch, -pace.yaw, -pace.roll, 'YXZ')
    }
    framePondCamera(camera, target, r, mode, reduced.matches, viewport.width, viewport.height, photo)
    // The start and result sheets keep their composed distance.
    const composedY = camera.position.y
    back.reach = photo ? 1 : 1 + 0.6 * ease(s, 0, 14)
    longLens(camera, focus.set(x, y + 0.58, -s), back)
    dome.position.copy(camera.position)
    dome.position.y += 305
    // Chase, replay, and result all look down the course, so the fjord stays put.
    dome.rotation.y = 0
    dome.userData.seconds.value = time
    sun.target.position.set(0.6 * x, height(s), -s - 6 + 5 * ease(s, EXIT, FINISH))
    sun.position.copy(sun.target.position).addScaledVector(direction, 46)
    uniforms.toySky.snowNormal.value.set(0, 1, slope(s)).normalize()
    // Flex on contact with the pond and the exit ramp. Keep the ski flat
    // on water and reset the pose on seeks before entry or into a splash.
    const contact = r.exitAt || r.entryAt
    const age = (r.tick - contact) / HZ
    const peak = contact && !r.crash ? (r.exitAt ? 0.48 : 0.7) : 0
    const stroke = landingStroke(peak, age)
    // Resist the ski's bank with the upper body. Compress under edge load
    // and reach forward when planing lift falls away. The trail is also
    // recorded in replay, so wrists can lag a direction change by 50 ms.
    const brace = reduced.matches ? 0 : r.crashAt ? 1 - ease((r.tick - r.crashAt) / HZ, 0, 0.21) : 1
    const bank = brace * roll
    const delay = r.phase === 'water' ? pondPoseAt(r, r.tick - 6) : null
    const pressure = brace * r.danger * 0.29
    const bend = Math.abs(bank) * 0.82 + pressure
    const reach = Math.abs(delay?.roll ?? roll) * brace * 0.72 + pressure
    rider.pose(
      -bank * 0.63,
      0,
      reduced.matches ? 0 : time,
      pressure,
      Math.min(1, stroke + bend),
      r.exitAt ? stroke : 0,
      reach + landingStroke(peak, age - 0.025),
    )
    rider.root.position.set(x, y, -s)
    rider.root.rotation.set(pitch, -yaw, -roll, 'YXZ')
    pondFilm(rider.film, r, HZ)
    rider.snowContact(r, r.tick / HZ, null, 0, !r.entryAt || !!r.exitAt)
    arena.update(r, time, camera, renderer.domElement.height)
    spray.update(r, time)
    // Frame order (Swash-inspired): sim → opaque → water/spray → blit.
    water.update(r, time, composedY)
    sun.shadow.needsUpdate = true
    focus.set(0, 0.58, 0).applyQuaternion(rider.root.quaternion).add(rider.root.position)
    const route = mode === 'play' && !photo && !r.crash ? routeAhead(r.v) : 0
    const aperture = tier ? pondAperture(camera, focus, mode, photo, r.crash) : 0
    lens.draw(camera, focus, aperture, (frame, viewZ) => water.drawPicture(renderer, frame, viewZ), route)
    endPassFrame()
  }
  function reset() {
    arena.reset()
    spray.reset()
    water.reset()
    changed()
  }
  // The first frames on the water used to compile the wake sheet, the SSR
  // opaque capture and the two-pass water overlay mid-run (a visible stall
  // on the splash). Draw the approach, entry, skim, shore and result behind
  // the loading label with the shared prewarm (hidden objects revealed).
  async function prewarm(course) {
    const r = courseRun(course)
    const draws = [() => draw(courseRun(course), 0, 'ready')]
    let next = 0
    const advance = (until) => {
      while (!r.done && !r.crash && !until() && r.tick < MAX_TICKS) {
        stepWithTrail(r, r.phase === 'snow' ? 1 : 0)
        // Keep the short wave and particle history of the splash.
        if (r.entryAt && r.tick >= next && r.tick < r.entryAt + 24) {
          next = r.tick + 8
          draw(r, r.tick / HZ, 'play')
        }
      }
      // Exercise a second exposure with the same pose and the live SSR inputs.
      for (const late of [0, 1 / 60]) draw(r, r.tick / HZ + late, r.done || r.crash ? 'result' : 'play')
    }
    draws.push(
      () => advance(() => r.s >= 42),
      () => advance(() => r.entryAt && r.tick >= r.entryAt + 24),
      () => advance(() => r.s >= EXIT - 6),
      () => advance(() => false),
    )
    try {
      await host.prewarm([scene], draws)
    } finally {
      reset()
      // Leave the start frame on the canvas.
      draw(courseRun(course), 0, 'ready')
    }
  }
  function dispose() {
    window.removeEventListener('wardrobechange', changed)
    window.removeEventListener('storage', changed)
    lens.dispose()
    water.dispose()
    shore.dispose()
    spray.dispose()
    arena.dispose()
    sun.shadow.dispose()
    sky.dispose()
    const resources = new Set()
    scene.traverse((node) => {
      if (node.geometry) resources.add(node.geometry)
      if (!node.material) return
      resources.add(node.material)
      if (node.material.map) resources.add(node.material.map)
      for (const u of Object.values(node.material.uniforms ?? {}))
        if (u.value?.isTexture) resources.add(u.value.renderTarget ?? u.value)
    })
    for (const item of resources) item.dispose()
    host.dispose()
  }
  return { host, draw, reset, prewarm, dispose }
}
