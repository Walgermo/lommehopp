import * as T from 'three/webgpu'
import { createGameRenderer, warmCompile } from '../gpu/renderer.js'
import {
  compactPixelRatio,
  compactTierIndex,
  isCompactView,
  softPointsFromBackend,
} from '../gpu/view-policy.js'
import { hideSkyDomeAtmosphere } from '../gpu/atmosphere-pass.js'
import { attachGpuTimestamps, timePass, endPassFrame } from '../gpu/pass-timing.js'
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
import { resolveWeatherName, skyPreset } from '../graphics.js'
import { storage } from '../storage.js'
import { HZ, ENTRY, EXIT, FINISH, GATES, HALF_WIDTH, height, slope } from './physics.js'
import { createArena } from './arena.js'
import { createWater } from './water.js'
import { createSpray } from './spray.js'

const { sin, cos, max, abs } = Math
const { smoothstep: ease, lerp, clamp } = T.MathUtils

// Derive the shot from the run itself so pausing or seeking a replay doesn't
// change where the camera is. Measure lens height from the slope at the eye,
// never from the sinking ski or the rapidly changing pitch at the shore.
function frame(camera, target, r, mode, reduced, width, heightPx, photo) {
  const { x, s, tick } = r
  const portrait = 1 - ease(width / heightPx, 0.52, 1.16)
  const stacked = width < 760 && heightPx > width
  const film = mode === 'replay' && !reduced
  const start = 1 - ease(s, 0, 14)
  const finish = ease(s, EXIT + 2, FINISH)
  const fall = r.crashAt ? ease((tick - r.crashAt) / HZ, 0, 1.35) : 0
  const panel = mode === 'replay' ? 0 : mode === 'result' || mode === 'ready' ? 1 : start
  const speed = ease(r.v, 9, 21)
  const water = ease(s, ENTRY - 18, ENTRY + 2)
  let range = lerp(6.65, 7.2, portrait) - lerp(3.15, 2.45, portrait) * start - 1.65 * fall - 0.7 * finish
  let azimuth = lerp(0.14, -0.09, portrait) * start + 0.025 * x - 0.4 * r.yaw
  let lift = lerp(2.11 + 0.78 * portrait + 0.6 * water, 1.1, start) - 1.18 * finish - fall
  let bank = reduced ? 0 : 0.09 * r.roll
  let fov = lerp(47 + 11 * start, 71, portrait) + (reduced ? 0 : speed * 4)
  if (film) {
    // Swoop in from high over the ramp. Skim the wake, then crane
    // over each buoy pair as it passes between the rider and the lens.
    const dive = ease(s, 8, ENTRY)
    let crane = 0
    for (const gate of GATES) {
      const d = abs(s - gate.s - 3)
      crane = max(crane, (1 - ease(d, 3, 9)) * (1 - ease(abs(x - gate.x), 3, 6)))
    }
    range = 7.8 - 4.1 * dive + 0.84 * portrait + 0.94 * crane
    azimuth = 0.63 * cos(s * 0.072) - 0.18 * r.yaw
    lift = 4.8 - 3.64 * dive + 1.45 * crane + 0.48 * sin(0.105 * s) + fall * 0.68
    bank = 0.086 * r.roll + 0.035 * sin(s * 0.072)
    fov = lerp(51, 67, portrait)
  }
  if (!reduced) {
    azimuth += 0.51 * finish - 0.57 * fall
    if (r.entryAt) {
      const t = (tick - r.entryAt) / HZ
      lift += 0.14 * sin(25 * t) * Math.exp(-7 * t)
    }
  }
  if (mode === 'result' && r.success) {
    range = 3.96 + 0.82 * portrait
    azimuth = Math.PI - 0.29
    lift = 1.27
    fov = lerp(45, 67, portrait)
    bank = 0
  }
  if (photo) {
    const d = max(4.6, (2.4 * heightPx) / width) / photo.zoom
    range = d * cos(photo.elevation)
    azimuth = photo.azimuth
    lift = max(0.18, height(s) + 0.76 + d * sin(photo.elevation) - height(s - range * cos(azimuth)))
    fov = 46
    bank = 0
  }
  const eye = camera.position
  // Keep a constant viewing distance even when a carve against the
  // bank prevents the lens from completing the full lateral sweep.
  const limit = HALF_WIDTH - 0.65
  eye.x = clamp(x + range * sin(azimuth), -limit, limit)
  eye.z = -s + Math.sign(cos(azimuth)) * Math.sqrt(range * range - (eye.x - x) ** 2)
  eye.y = height(-eye.z) + lift
  target.set(x, height(s) + 0.76 - fall * 0.51, -s)
  camera.lookAt(target)
  // Original chase looks down the pitch. Lift enough that the world sun sits
  // in the sky band on lobby / approach and stays on-film through mid-run.
  if (!photo) camera.rotateX(((start * 17 + (1 - start) * 22) * Math.PI) / 180)
  camera.rotateZ(bank)
  camera.fov = fov
  // Shift the optical centre independently of the pose to make room
  // for the side sheet, touch controls or a stacked mobile scorecard.
  const cx = stacked || photo ? 0 : 0.16 * panel
  const resultOffset = mode !== 'result' ? 0.16 : r.success ? 0.26 : 0.34
  const cy = photo
    ? 0
    : lerp(film ? -0.035 : lerp(-0.105, -0.03, portrait), stacked ? resultOffset : -0.015, panel)
  camera.setViewOffset(width, heightPx, cx * width, cy * heightPx, width, heightPx)
  camera.updateMatrixWorld()
}

export async function makeView(canvas) {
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
  const low = mobile || tier === 0
  const { renderer, backend } = await createGameRenderer(canvas, { antialias: true, powerPreference: 'high-performance' })
  attachGpuTimestamps(renderer)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(47, 1, 0.07, 5700)
  const target = new T.Vector3()
  // Match park/alpine weather bootstrap so ?vaer=sol keeps winter sun on-screen.
  const skyName = resolveWeatherName(prefs, storage.getItem('light'))
  const evening = skyName === 'natt' || skyName === 'blaatime'
  const { index: skyIndex, light, power, ambient, bounce, fill, haze, cloud, dusk, snow } = skyPreset(skyName)
  scene.fog = new T.FogExp2(haze, 0.0033)
  const sky = makeSky(renderer)
  const { uniforms, setNight } = sky
  setNight(skyName === 'natt', skyIndex)
  uniforms.quality.value = tier
  uniforms.weather.value.set(cloud, dusk, snow)
  // Evening: custom low disc. Clear-day sun sits down the valley; sky.json
  // azimuth is behind the left ridge from this camera.
  if (evening) {
    uniforms.daylight.value.set(-0.4, 0.64, -0.67).normalize()
  } else {
    // Lobby disc sits in the sky notch above the central ridge. A higher
    // winter sun leaves the top of the lobby film, and the halo reads as a
    // bloom behind the peaks with no disc.
    uniforms.daylight.value.set(0.05, 0.18, -0.982).normalize()
  }
  uniforms.solar.value.copy(uniforms.daylight.value)
  uniforms.toySky.capture()
  const direction = uniforms.daylight.value
  const dome = horizon(scene, low, uniforms, true)
  sky.horizon = dome
  // Open the solar quarter toward the valley skim (park uses ~1.66 on its dome).
  dome.rotation.y = 0.42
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
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.021
  applySolarPenumbra(sun, { tier, occluderDistance: 10 })
  const hemi = new T.HemisphereLight(ambient, bounce, evening ? fill + 0.44 : fill)
  balanceSunSky({ sun, hemi }, { evening })
  // Diffuse water bounce onto banks / cabin undersides (LOM-13 owns specular water).
  const poolBounce = new T.HemisphereLight(WATER_BOUNCE_COLOR, 0x1a3a42, waterBounceIntensity(sun.intensity))
  scene.add(sun, sun.target, hemi, poolBounce)

  // Soft discs need gl_PointCoord — WebGL only. Native WebGPU PointsNodeMaterial
  // rejects pointUV/gl_PointCoord (Mac Metal recheck on c6402d0).
  const options = { renderer, camera, sky, sun, mobile, tier, reduced, softPoints: softPointsFromBackend(backend) }
  const rider = createJumper(uniforms, { obstacles: [] })
  rider.root.name = 'pondRider'
  rider.root.traverse((obj) => {
    if (obj.isMesh) obj.renderOrder = 2
  })
  scene.add(rider.root)
  const arena = createArena(scene, options)
  const spray = createSpray(scene, options)
  const water = createWater(scene, options)
  // Sky dome stays off warmCompile; depthStencil format is patched at renderer init.
  hideSkyDomeAtmosphere(scene)
  // r187 parallel pipeline compile — non-blocking; first frames may still hitch slightly.
  void warmCompile(renderer, scene, camera)
  let dirty = true
  function changed() {
    dirty = true
  }
  window.addEventListener('wardrobechange', changed)
  window.addEventListener('storage', changed)
  let width, heightPx
  function draw(r, time, mode, photo) {
    if (dirty && (mode === 'ready' || !r.tick || !width)) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      rider.setColor(color)
      rider.root.traverse((obj) => {
        if (obj.isMesh) obj.renderOrder = 2
      })
      dirty = false
    }
    if (width !== innerWidth || heightPx !== innerHeight) {
      width = innerWidth
      heightPx = innerHeight
      renderer.setPixelRatio(
        compactPixelRatio({
          dpr: devicePixelRatio,
          width,
          height: heightPx,
          tier,
          mobile,
        }),
      )
      renderer.setSize(width, heightPx, false)
    }
    const { x, y, s, pitch, roll, yaw } = r
    frame(camera, target, r, mode, reduced.matches, width, heightPx, photo)
    dome.position.copy(camera.position)
    dome.position.y += 305
    // The fjord mesh spans a half circle. Face it into the reverse finish shot.
    dome.rotation.y = mode === 'result' && r.success ? Math.PI : 0
    dome.userData.seconds.value = time
    if (!evening) uniforms.solar.value.copy(uniforms.daylight.value)
    sun.target.position.set(0.6 * x, height(s), -s - 6 + 5 * ease(s, EXIT, FINISH))
    sun.position.copy(sun.target.position).addScaledVector(direction, 46)
    uniforms.toySky.snowNormal.value.set(0, 1, slope(s)).normalize()
    // Keep the skistua mould and ski locked together, including underwater.
    rider.pose(0, 0, reduced.matches ? 0 : time, 0)
    rider.root.position.set(x, y, -s)
    rider.root.rotation.set(pitch, -yaw, -roll, 'YXZ')
    arena.update(r, time)
    spray.update(r, time)
    // Frame order (Swash-inspired): sim → opaque → water/spray → blit.
    water.update(r, time)
    if (water.drawPicture) water.drawPicture(renderer)
    else timePass('picture', () => renderer.render(scene, camera))
    endPassFrame()
  }
  function reset() {
    arena.reset()
    spray.reset()
    water.reset()
    changed()
  }
  function dispose() {
    window.removeEventListener('wardrobechange', changed)
    window.removeEventListener('storage', changed)
    water.dispose()
    spray.dispose()
    arena.dispose()
    sun.shadow.dispose()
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
    renderer.dispose()
  }
  return { draw, reset, dispose }
}
