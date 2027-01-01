import { calderaReady } from './gpu/caldera.js'
import { jumpGhost } from './jump-ghost.js'
import { frameShowcase } from './showcase.js'
import { positionReplay } from './replay-camera.js'
import { frameFreeride, freerideImpact } from './freeride-camera.js'
import { readCamera, skiView } from './ski-camera.js'
import { clearTerrain, longLens } from './long-lens.js'
import { storage } from './storage.js'
import { edgeCamera } from './edge.js'
import { powderClouds } from './drift.js'
import { pageSearch, renderFeatures, skyPreset, tiers } from './graphics.js'
import { attachSunCascades, sunShadowPlan } from './gpu/sun-shadow.js'
import { stadiumLight } from './gi/stadium-light.js'
import { giEnabled } from './gi/enabled.js'
import { makeTracedLight, SNOW_ALBEDO } from './gpu/traced-light/index.js'
import { makeSky } from './sky.js'
import { makeLens } from './lens.js'
import { crashLensFocus } from './crash-focus.js'
import {
  applyKnock,
  clearHit,
  crashKind,
  crashShot,
  directCrash,
  fallClock,
  knock,
  materialOf,
  still,
} from './crash-camera.js'
import { landingMesh } from './landing.js'
import { tracks } from './tracks.js'
import { rockSnow } from './rock-snow.js'
import { powderFX } from './spray.js'
import * as T from 'three/webgpu'
import { createGameRenderer } from './gpu/renderer.js'
import { attachGpuTimestamps } from './gpu/pass-timing.js'
import { frameBudget } from './gpu/frame-budget.js'
import { prewarm } from './gpu/prewarm.js'
import { routeAhead } from './gpu/miniature.js'
import { shadowPolicy } from './gpu/shadow-policy.js'
import {
  alpinePixelRatio,
  nativeRequested,
  defaultQualityName,
  isCompactView,
  rushTierIndex,
} from './gpu/view-policy.js'
import { applySolarPenumbra, balanceSunSky } from './gpu/architectural-light.js'
import { skiContact } from './ski-contact.js'
import { alpineLight } from './alpine-light.js'
import { coastWindow, horizon, piste } from './alpine.js'
import { pisteWindow } from './terrain-stream.js'
import { scenery } from './forest.js'
import { boardingX, dropFrame, dropTail } from './drop.js'
import { createJumper } from './jumper.js'
import { packFall } from './rider-contact.js'
import {
  compression,
  landingStroke,
  powderPlunge,
  skiLoad,
  traverseRoll,
  landingPitch,
  landingClearance,
  approachPitch,
  landingMotion,
  jumpGlide,
  jumpSettle,
  landingFlex,
  rattle,
  takeoffFlex,
} from './ski-motion.js'
import { collision, beginFall, fallHeight } from './fall.js'
import { EDGE, HILL, styleMarks } from './jump.js'
import { finishAzimuth } from './finish-camera.js'
import { skateTime, slideAt, runoutTime } from './finish.js'
import { clamp, DT, SECOND } from './physics.js'
import {
  attachSoloDressing,
  isAlpineCourse,
  soloCourseLength,
  soloTerrain,
} from './solo-course.js'
const { min, max, sin, cos } = Math
// Shared default for frame states without recorded frames (never written).
const NO_FRAMES = Object.freeze([])

/**
 * Everything scene.draw() needs for one frame (scene.frame() hands out the
 * pooled instance).
 * @typedef {object} SceneFrame
 * @property {object} run The run state (or an interpolated/recorded frame) to draw.
 * @property {string} mode ready, countdown, run, coast, result, paused or showcase.
 * @property {number} time Seconds of game time (sky, snow, idle motion).
 * @property {number} post Seconds since the run ended (crash camera, runout).
 * @property {boolean} replay A replay or broadcast, not the live run.
 * @property {readonly object[]} frames Recorded frames of the run (tracks, spray, landing).
 * @property {string} shot Replay camera shot.
 * @property {number} orbit Result orbit time.
 * @property {number} intro Start pull-back, 1 at rest.
 * @property {object | null} photo Photo-mode camera.
 * @property {object | null} launch Gondola drop frame (src/drop.js).
 * @property {object | null} demo Welcome-screen showcase.
 */
const ease = (x) => ((x = clamp(x)), x * x * (3 - 2 * x))
export async function makeScene(canvas, jump = false, mountain, { clearBranches = false } = {}) {
  const LENGTH = soloCourseLength(mountain)
  const terrain = soloTerrain(jump, mountain),
    { height, slope } = terrain
  let tumble = null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const mobile = isCompactView({
    coarse: matchMedia('(pointer: coarse)').matches,
    width: innerWidth,
    height: innerHeight,
    minSide: 570,
  })
  const surfaces = calderaReady('snow', 'basalt', 'linen')
  // Canvas MSAA only helps ytelse's direct path. Higher tiers draw through
  // the lens target, which resolves its own MSAA.
  // Same resolution as graphics.js. A later switch down to ytelse keeps the
  // canvas it started with until the next load.
  let startProfile = new URLSearchParams(location.search).get('grafikk') || storage.getItem('graphics')
  if (!tiers.includes(startProfile)) startProfile = defaultQualityName(mobile, navigator.hardwareConcurrency)
  const { renderer } = await createGameRenderer(canvas, {
    antialias: startProfile === tiers[0],
    alpha: false,
    powerPreference: 'high-performance',
  })
  // ?gpuStamp=1 benches read GPU render time through __LOMMEHOPP_PASS__.
  attachGpuTimestamps(renderer)
  const impact = {}
  const lens = makeLens(renderer, mobile, terrain, true)
  const settings = {
    camera: readCamera(),
    blur:
      storage.getItem('shutter') === 'yes' ||
      (!mobile && !reduced.matches && storage.getItem('shutter') !== 'no'),
  }
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(50, 1, 0.08, 5700)
  const sun = new T.DirectionalLight(0xffebce, 3.92)
  // --- Sun shadow resolution and coverage -------------------------------
  // One forward-biased ortho map on ytelse; kvalitet/ultra replace it with
  // cascades (src/gpu/sun-shadow.js) chosen from the starting tier. A later
  // tier switch resizes the maps; the cascade count holds until reload, as
  // the canvas MSAA does.
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  // Wide forward-biased ortho so tree/finish shadows ahead do not pop in.
  Object.assign(sun.shadow.camera, {
    left: -38,
    right: 38,
    top: 38,
    bottom: -38,
    near: 2,
    far: 148,
  })
  sun.shadow.bias = -0.00028
  sun.shadow.normalBias = 0.035
  applySolarPenumbra(sun, { tier: mobile ? 0 : 1, occluderDistance: 22 })
  const sunCascades = attachSunCascades(
    sun,
    camera,
    renderer,
    sunShadowPlan(renderFeatures(startProfile, { mobile, search: pageSearch() })),
  )
  const sunMapSize = (tier) =>
    sunCascades && tier > 0
      ? renderFeatures(tier, { mobile }).sunMapSize
      : [1024, mobile ? 1536 : 2048, 3072][tier]
  // --- end sun shadow ------------------------------------------------------
  // Traced light takes the sun over where its shadow maps end
  // (src/gpu/traced-light). Created and dropped with the tier, like screen AO.
  let traced = null,
    tracedSettings = null
  const shadowMapsEnd = () => sunCascades?.plan.maxFar ?? sun.shadow.camera.right * 0.8
  function syncTracedLight(settings) {
    const key = JSON.stringify(settings)
    if (key === tracedSettings) return
    tracedSettings = key
    traced?.dispose()
    traced = settings
      ? makeTracedLight(renderer, terrain, {
          sun,
          settings,
          shadowFar: shadowMapsEnd(),
          snow: jump ? stadiumLight(height, hemi, giEnabled(pageSearch(), tiers[tier]), SNOW_ALBEDO) : undefined,
        })
      : null
    if (typeof window !== 'undefined') window.__LOMMEHOPP_TRACED__ = traced?.stats ?? null
  }
  // Keep the sun low over the fall line, clear of the gondola and ridge.
  const winterSun = new T.Vector3(-0.22, 0.145, -0.965)
  const sky = makeSky(renderer, { direction: winterSun }),
    skyUniforms = sky.uniforms
  const hemi = new T.HemisphereLight(0xa7caff, 0xd7e4ff, 1.91)
  const lamp = new T.SpotLight(0xfff3db, 0, 55, 0.585, 0.74, 2)
  lamp.shadow.mapSize.setScalar(mobile ? 512 : 1024)
  lamp.shadow.camera.near = 0.056
  lamp.shadow.camera.far = 55
  lamp.shadow.bias = -0.000035
  lamp.shadow.normalBias = 0.009
  lamp.shadow.radius = 1.45
  scene.add(sun, sun.target, hemi, lamp, lamp.target)
  let tier = -1,
    skyName,
    selectedSky
  const budget = frameBudget({ mobile })
  // Re-render the sun and lamp maps only when a caster or the light moved.
  shadowPolicy(scene, { tier: () => Math.max(0, tier) })
  function adapt(seconds) {
    // Native ultra captures stay at full resolution. The player's selected
    // effects are kept; only the drawing buffer scales (frame-budget.js).
    if (budget.sample(seconds, { locked: nativeRequested && !mobile && tier === 2 })) resize()
  }
  function environment(name, profile) {
    const next = tiers.indexOf(profile)
    if (tier !== next) {
      tier = next
      canvas.dataset.graphicsTier = tiers[tier]
      skyUniforms.quality.value = tier
      for (const [l, n] of [
        [sun, sunMapSize(tier)],
        [lamp, [512, 1024, 1536][tier]],
      ]) {
        if (l.shadow.mapSize.x !== n) {
          l.shadow.map?.dispose()
          l.shadow.map = null
          l.shadow.mapSize.setScalar(n)
        }
      }
      applySolarPenumbra(sun, { tier, occluderDistance: 22 })
      sunCascades?.sync(sunMapSize(tier))
      // The explicit GI debug override needs a source visibility chart on ytelse.
      const search = pageSearch()
      const lightTier = jump && !tier && giEnabled(search, tiers[tier]) ? 1 : tier
      syncTracedLight(renderFeatures(lightTier, { mobile, search }).tracedLight ?? null)
      budget.reset(tier)
      resize()
    }
    selectedSky = name
    setSky(name)
  }
  function setSky(name) {
    if (name === skyName) return
    skyName = name
    const preset = skyPreset(name)
    const { light, power, ambient, bounce, fill, haze, density } = preset
    const n = name === 'natt'
    sky.setLighting({ night: n, preset, direction: n || name === 'blaatime' ? null : winterSun })
    skyUniforms.toySky.capture()
    sun.color.setHex(light)
    sun.intensity = power
    hemi.color.setHex(ambient)
    hemi.groundColor.setHex(bounce)
    hemi.intensity = fill
    balanceSunSky({ sun, hemi }, { evening: n || name === 'blaatime' })
    applySolarPenumbra(sun, { tier: Math.max(0, tier), occluderDistance: 22 })
    sunCascades?.sync(sunMapSize(Math.max(0, tier)))
    scene.fog.color.setHex(haze)
    scene.fog.density = density * (mountain ? 0.76 : 1)
    // 0.64 cd centre intensity expressed in the 8 cm simulation frame.
    lamp.intensity = n ? 0.64 / (0.08 * 0.08) : 0
    lamp.castShadow = n
    lamp.visible = n
    jumper.band.visible = n
  }
  scene.fog = new T.FogExp2(0xb5cee8, 0.0098)
  const alpine = isAlpineCourse(terrain)
  const race = !jump && !mountain
  const clippedPiste = terrain.endless || race ? pisteWindow(scene) : null
  const dome = horizon(scene, mobile, skyUniforms, alpine),
    { parts, nx, ny, contactPoint, bed, syncBed, stream, trackRows } = piste(
      clippedPiste?.group ?? scene, mobile, terrain, skyUniforms,
    ),
    caps = rockSnow(terrain),
    lighting = alpineLight(scene, terrain, {
      mobile,
      reduced,
      tier: rushTierIndex({
        requested: new URLSearchParams(location.search).get('grafikk'),
        stored: storage.getItem('graphics'),
        mobile,
        cores: navigator.hardwareConcurrency,
      }),
    }),
    forest = scenery(scene, mobile, terrain, caps, lighting, clearBranches),
    { flags, scaleProps, keepsakes, gondola, line, crossing, shoots } = attachSoloDressing(scene, {
      sky: skyUniforms,
      lighting,
      jump,
      mountain,
      alpine,
      height,
      length: LENGTH,
      mobile,
      terrain,
    })
  if (alpine) {
    const { coast, coastGrid } = dome.userData
    const select = coastWindow(coast.geometry, coastGrid.columns, coastGrid.bands)
    coast.onBeforeRender = (_, __, view) => select(view, coast.matrixWorld)
  }
  const crystals = edgeCamera(scene, terrain)
  const drift = powderClouds(scene, terrain, skyUniforms)
  const jumper = createJumper(skyUniforms, terrain)
  scene.add(jumper.root)
  const ghost = jump && jumpGhost(scene)
  // Every piste strip, including streamed replacements and the crash
  // inset, shares one material. Apply the radiance field exactly once.
  lighting.apply(parts[0].material)
  function lightRider() {
    lighting.rider(jumper.root)
    if (jump) {
      jumper.root.traverse(({ material }) => {
        if (material?.isMeshStandardNodeMaterial) material.userData.stadium = true
      })
    }
  }
  lightRider()
  const landing = landingMesh(scene, parts, nx, ny, terrain, mobile)
  const imprint = tracks(parts, nx, ny, terrain, trackRows),
    spray = powderFX(
      scene,
      terrain,
      mobile,
      skyUniforms.night,
      lamp,
      skyUniforms.weather,
      skyUniforms.quality,
      caps,
      skyUniforms.daylight,
    ),
    target = new T.Vector3()
  // Per-frame scratch for draw(): no Vector3 is allocated on the steady path.
  const focusAt = new T.Vector3(),
    centreAt = new T.Vector3(),
    headAt = new T.Vector3(),
    lensAt = new T.Vector3(),
    chestAt = new T.Vector3(),
    scratchA = new T.Vector3(),
    scratchB = new T.Vector3(),
    lensOptions = {},
    lensFocus = { tumbled: false, chestCancelled: false },
    lensMove = { reach: 1.8, clear: clearTerrain((x, s) => height(x, s)) },
    softJoints = {},
    crashView = crashShot(),
    blow = still(),
    lensSnow = { left: 0, right: 0, age: 0 },
    // A crash shot is composed close and low already: only a short step back.
    crashMove = { reach: 1.3, clear: clearTerrain((x, s) => height(x, s), 0.5) }
  const SUN_AIM = new T.Vector3(0, -1.6, -16)
  let density
  function resize() {
    if (innerWidth <= 0 || innerHeight <= 0) return
    density = devicePixelRatio
    camera.aspect = innerWidth / innerHeight
    renderer.setDrawingBufferSize(
      innerWidth,
      innerHeight,
      alpinePixelRatio({
        dpr: density,
        webgpu: renderer.backend.isWebGPUBackend,
        width: innerWidth,
        height: innerHeight,
        tier,
        mobile,
        scale: budget.scale,
      }),
    )
  }
  addEventListener('resize', resize)
  resize()
  // One frame state per draw instead of 12 positional parameters. The
  // object is pooled (no allocation per frame): frame() resets it to the
  // defaults, the caller sets what differs, then calls draw(state).
  const state = {
    run: null,
    mode: 'ready',
    time: 0,
    post: 0,
    replay: false,
    frames: NO_FRAMES,
    shot: '',
    orbit: 0,
    intro: 0,
    photo: null,
    launch: null,
    demo: null,
  }
  /** @returns {SceneFrame} */
  function frame(run, mode, time) {
    state.run = run
    state.mode = mode
    state.time = time
    state.post = state.orbit = state.intro = 0
    state.replay = false
    state.frames = NO_FRAMES
    state.shot = ''
    state.photo = state.launch = state.demo = null
    return state
  }
  /** @param {SceneFrame} frameState */
  const draw = (frameState) => {
    let { run: r, launch } = frameState
    const { mode, time, post, replay, frames, shot, orbit, intro, photo, demo } = frameState
    if (density !== devicePixelRatio) resize()
    renderer.info.reset()
    setSky(demo?.sky ?? selectedSky)
    camera.clearViewOffset()
    const paused = mode === 'paused'
    const result = paused || mode === 'result'
    terrain.focus?.(r.x, r.s)
    stream(r.x, r.s)
    const crash = r.status === 'crash',
      won = r.status === 'finished' && !terrain.endless
    if (tumble && (tumble.source.tick !== r.tick || tumble.source.x !== r.x || post < tumble.last)) {
      caps.reset()
      tumble.restore()
      landing(r, false)
      tumble = null
    }
    if (!crash && bed.active) bed.reset()
    if (!crash) landing(r, false)
    const contact = collision(r, terrain),
      hard = contact?.dynamic
    const hitKind = crashKind(r, contact)
    const fallen = hard ? fallClock(post, hitKind, reduced.matches) : 0
    const extra = hard ? fallen : won ? (jump ? runoutTime(post) : skateTime(post)) : post
    if (won) r = slideAt(frames.at(-1), extra, terrain)
    const ready = mode === 'ready'
    if (ready && gondola) launch = dropFrame(0, 2.65, reduced.matches, true)
    if (line) line.structure.visible = r.s < 45
    // Pause/photo must freeze spray and powder at the simulated tick. The
    // pause-orbit clock is only for the camera; aging FX with it clears ski
    // spray before photo mode can capture the frame.
    const fxOrbit = paused || photo ? 0 : orbit
    imprint(r, frames, extra)
    const { x, y, s, yaw, air, lean, pitch, roll, tick, shock } = r
    const weatherTime = reduced.matches
      ? 0
      : ready
        ? time
        : (r.windTime ?? frames[tick - 1]?.windTime ?? time) + extra * 0.55 + fxOrbit
    spray.update(frames, r, extra, canvas.height, contact?.hit, weatherTime, fxOrbit)
    crossing?.(s, tick / 120 + extra, height, reduced.matches)
    lighting.update(weatherTime, x, s, skyName === 'natt' || skyName === 'blaatime')
    const portrait = camera.aspect < 0.85
    const ground = height(x, s)
    // The gondola shot already moves into the chase view. Pulling back to
    // show the full gate again would lose skiers at the edges on phones.
    const chasing = !jump && !replay && (mode === 'run' || demo || launch)
    // Følge and the follow segments of Auto have no explicit replay shot.
    // Share their framing with live play without enabling the live ski mount.
    const cut = ease((s - LENGTH + 17) / 16)
    const followShot = chasing || (!jump && replay && mode === 'run' && !shot)
    const freeride = !!mountain && followShot && cut === 0 && !demo && !photo && !tumble && !crash && !won
    const f = followShot ? 1 : ready ? 0 : ease((tick / 120 - 0.15) / (jump ? 2 : 2.46))
    // Keep the deck above the deformed piste under the runners so groove
    // walls and eject berms cannot cut through the ski tops in photo mode.
    let skiY = ready ? ground + 0.008 : hard ? fallHeight(r) : y + 0.028 - r.sink * 0.48
    if (launch && gondola) skiY = ground + 0.496 + gondola.update(launch, x, ground, line)
    else {
      if (!replay && !demo && (mode === 'run' || paused)) gondola?.depart(tick * DT * SECOND * 2, line)
      else gondola?.update(null)
      if (chasing && air && !hard) skiY += dropTail(tick / 120)
    }
    let skiPitch = pitch * (launch?.tilt ?? 1)
    if (!ready && air === 0 && !hard && !(jump && !r.took)) {
      const ahead = cos(pitch) * 0.94
      const nose = height(x + sin(yaw) * ahead, s + cos(yaw) * ahead)
      const heel = height(x - sin(yaw) * ahead, s - cos(yaw) * ahead)
      skiPitch = 0.16 * pitch + 0.84 * Math.atan2(nose - heel, 2 * ahead)
      if (!jump) skiPitch += 0.19 * r.trim
      skiY += min(0.085, max(0, 0.5 * (nose + heel) - ground))
    }
    const [slopeX, slopeS] = slope(x, s)
    skyUniforms.toySky.snowNormal.value.set(-slopeX, 1, slopeS).normalize()
    if (jump && r.took && s > EDGE + 2 && !crash && (air || (won && extra < 0.09))) {
      // Keep the pitch that is scored. Raise the low end instead of easing
      // the ski flat before touchdown, then pivot onto the snow in runout.
      const incline = Math.atan(slopeS)
      skiPitch = landingPitch(pitch, incline, r.error, won ? extra : null)
      skiY = max(skiY, ground + landingClearance(skiPitch, incline) + 0.005)
    }
    const fall = crash && !hard ? ease(post * 2.9) : 0

    // Tip over into the bank and come to rest along it, not out in the air.
    const topple = slopeX > 0.12 ? Math.atan(slopeX) - 1.52 : 1.52 + Math.atan(min(0, slopeX))

    if (ghost) ghost(r, mode, replay)
    jumper.polish(r, frames, post)
    // Loose steel on hard snow. Still at the start, in the air and in a crash.
    const loose =
      reduced.matches || ready || crash || air || launch || won
        ? null
        : rattle(tick / 120 + extra, r.v, r.sink)
    jumper.root.position.set(launch ? boardingX(x, launch) : x, skiY + (loose?.lift ?? 0), -s)
    jumper.root.rotation.set(
      skiPitch + (loose?.pitch ?? 0),
      -yaw + fall * 0.5,
      roll + (r.snowRoll || 0) * 0.31 + fall * topple + (loose?.roll ?? 0),
      'YXZ',
    )
    // Share the contact search with the camera. A skipped draw or replay
    // seek must sample the same compression as playing through the landing.
    let touchdown
    if (!ready && !tumble) {
      for (let i = tick - 1; i >= Math.max(0, tick - 52); i--) {
        if (frames[i]?.snowContact !== 'landing') continue
        touchdown = frames[i]
        break
      }
    }
    // Keep the chase and shadow cameras on the surface. Only the model
    // follows the binding down into the freshly compacted snow.
    let focus = focusAt.copy(jumper.root.position)
    let approach = 0
    if (!tumble) {
      let stroke = 0
      let reach = 0
      const hit = won && jump ? frames.at(-1) : touchdown
      const elapsed = hit ? (tick - hit.tick) / 120 + extra : Infinity
      if (!ready && !crash && !air && !launch) {
        // The arms peak three ticks after the knees. Keep edge pressure
        // through a landing and release it gradually in the jump runout.
        if (hit) {
          const plunge = jump || won || !r.sink ? 0 : powderPlunge(hit, elapsed, frames[hit.tick - 2]?.flight)
          jumper.root.position.y -= plunge
          // The bed keeps giving as the initial shock wears off. Hold the
          // bent knees a little longer, without exceeding the rig's range.
          const hold = reduced.matches ? 0 : plunge * 3
          const edge = won ? 0 : 0.21 * Math.abs(lean)
          stroke = clamp(edge + landingStroke(hit.shock, elapsed) + hold)
          reach = clamp(edge + landingStroke(hit.shock, elapsed - 0.025) + hold * 0.5)
        } else stroke = reach = compression(r)
      }
      // Sweep back as the ski unloads, then reach forward into the
      // landing. A climb or bank on the free slope opens the arms sooner.
      if (air && !ready && !launch && !crash && s > (jump ? EDGE : 2)) {
        const descent = ease(-r.vy / max(2, r.v * 0.7))
        const balance = jump ? 0.23 * Math.abs(r.angle) : 0.38 * Math.abs(lean)
        reach = ease(air / 0.9) * (-0.78 + descent * 1.15 + balance)
      }
      let motion = null
      let impact = shock
      let flex = crash || ready || launch ? 0 : skiLoad(r, stroke)
      if (!reduced.matches && !ready && !crash && !launch && (air || elapsed < 0.4)) {
        if (air && jump && r.took) flex = takeoffFlex(r.airSteps / 120, r.quality)
        // Ramp out incidental surface chatter. The frame just before
        // contact still has the airborne distance, in course units.
        const distance = air ? r.flight : frames[hit.tick - 2]?.flight ?? 0
        const weight = ease((distance - 0.5) / 2)
        if (weight) {
          const closing = slopeS * r.v + slopeX * r.vx - r.vy
          motion = landingMotion(air, closing, elapsed, weight)
          approach = motion.camera
          stroke = clamp(stroke + motion.knees)
          reach += 0.28 * motion.shoulders
          if (!air) {
            flex = landingFlex(hit.shock, elapsed, flex, weight)
            impact += (landingStroke(hit.shock, elapsed) - shock) * weight * (1 - ease(elapsed / 0.4))
          }
        }
      }
      if (jump && won && !reduced.matches && elapsed < 0.84)
        motion = jumpSettle(motion, elapsed, styleMarks(hit).landing, hit.error)
      let bodyAir = ready && !launch ? 0 : clamp(air * 1.6)
      if (jump && r.took && air && !reduced.matches && !crash) {
        // Air clearance jumps at the edge of the table. Use time since
        // release for the body instead, then open up to spot the landing.
        const seconds = r.airSteps / 120
        const release = ease(seconds / 0.15)
        bodyAir *= release
        reach *= release
        if (motion) {
          motion.glide = jumpGlide(seconds, air, approach)
          reach *= 1 - motion.glide
        }
      }
      jumper.pose(
        lean - (r.snowRoll || 0) * 1.75 + (loose?.body ?? 0),
        bodyAir,
        hard ? tick / 120 : time,
        impact,
        stroke,
        flex,
        reach,
        motion,
      )
    }
    if (hard && !tumble) {
      bed.reset(x, -s)
      function strike(hit, point, normal, velocity, radius, metal) {
        const burst = caps.strike(hit, point, normal, velocity, radius, metal)
        if (burst) spray.rockBurst(burst, tick / 120 + (tumble?.physics.time ?? 0))
      }
      if (contact.point)
        strike(contact.hit, contact.point, contact.normal, new T.Vector3(r.vx, r.vy, -r.v), 0.066, true)
      tumble = {
        strike,
        ...beginFall(jumper, contact, r, terrain, bed),
        snow: new T.Vector4(0, 0, 0, 0),
        source: r,
        last: 0,
      }
    }
    let chestCancelled = false
    if (tumble) {
      const p = tumble.physics
      tumble.last = post
      tumble.impact = 0
      while (!p.settled && p.time + 1 / 120 <= fallen) {
        p.step(tumble.strike)
        packFall(tumble.snow, p.by)
        bed.follow(p.by.belly.pos)
        bed.step(p.by, (joint, volume) => spray.bounce(joint, volume, tick / 120 + p.time))
        if (p.knock > tumble.impact) {
          tumble.impact = p.knock
          const hit = Object.values(p.by).reduce((a, b) => (a.impact > b.impact ? a : b))
          const { x, z } = hit.pos
          tumble.point = {
            metal: hit.metal,
            dx: x - p.by.belly.pos.x,
            hard: terrain.ice(x, -z),
            deep: terrain.powder(x, -z),
            speed: hit.v.length(),
          }
        }
      }
      focus = tumble.draw()
    }
    if (crash && !hard && !paused) {
      if (!bed.active) bed.reset(x, -s)
      // An attached tip-over has no independent ragdoll. Sample the
      // articulated model instead, rejecting joints still clear of the bed.
      // Pooled joint records: the bed only reads them during this call.
      const by = {}
      for (const name in jumper.joints) {
        const joint = (softJoints[name] ??= {
          pos: new T.Vector3(),
          n: new T.Vector3(),
          radius: name === 'head' ? 0.19 : 0.105,
          metal: false,
          contact: true,
          v: new T.Vector3(),
          inv: 1,
          impact: 1.2,
        })
        const { pos, n, radius } = joint
        // spray.bounce keeps a grain remainder on the record; a fresh one had none.
        joint.grains = 0
        jumper.joints[name].getWorldPosition(pos)
        const [dx, ds] = slope(pos.x, -pos.z)
        n.set(-dx, 1, ds).normalize()
        if ((pos.y - height(pos.x, -pos.z)) * n.y > radius) continue
        by[name] = joint
      }
      bed.step(by, (joint, volume) => spray.bounce(joint, volume, tick / 120 + post))
    }
    jumper.snowContact(r, tick / 120 + extra, height, r.shock, true, tumble?.snow)
    // Capture the signed fall pose and all snow contacts before changing
    // the model. Keep the bank through impact, including a frozen hit shot.
    const release = hard ? fallen : crash || won ? extra : 0
    const traverse = jump || ready || launch ? 0 : traverseRoll(yaw, skiPitch, air, slopeX, slopeS, release)
    if (traverse) jumper.root.rotation.z += traverse
    if (air && !jump && !ready && !launch && !crash && !won) {
      const adjustment = approachPitch(r, slopeX, slopeS)
      if (adjustment) jumper.root.rotation.x += adjustment
    }
    spray.drawCrumbs()
    // Wait until touchdown to refine the mesh under a long airborne fall.
    if (tumble) {
      let touching = false
      for (const name in tumble.physics.by) {
        const joint = tumble.physics.by[name]
        if (!joint.metal && joint.contact) touching = true
      }
      if (touching) landing({ x: focus.x, s: -focus.z }, true)
    } else if (crash) landing(r, true)
    syncBed()
    // Fit the full 1.44 m release line at any aspect ratio. The eye
    // stays on the centreline until the zoom into the chosen chute.
    const wideFov = 63 + 22 * clamp((1.6 - camera.aspect) / 1.1)
    const radius = max(10.6, 10.85 / (camera.aspect * Math.tan((wideFov * Math.PI) / 360)))
    const startZ = radius * 0.73
    const startY = radius * (alpine ? (portrait ? 0.55 : 0.47) : 0.684)
    const nearX = -x
    // A finite, exponentially damped history follows the slope, not each bump.
    // Sample simulation time so replay seeks and uneven frame rates agree.
    const close = settings.camera !== 'wide' && !jump
    let heading = yaw,
      bank = lean,
      velocity = r.v
    for (let k = 36; k >= 0; k -= 3) {
      const a = frames[tick - 1 - k]
      if (!a) continue
      heading += 0.24 * (a.yaw - heading)
      bank += 0.28 * (a.lean - bank)
      velocity += 0.17 * (a.v - velocity)
    }
    const fast = ease((velocity - 3) / 24)
    const back = close ? (portrait ? 5.18 : 4.45) + 0.65 * fast : 6.22 + fast
    const first = settings.camera === 'first' && chasing && mode === 'run' &&
      !launch && !demo && !tumble && !crash && !won && !photo
    // Follow the skier's smoothed heading through turns and over crests.
    const direction = heading * 0.61
    const playZ = back * cos(direction)
    const carveOffset = terrain.alpine && !reduced.matches ? bank * fast * 0.33 : 0
    const followX = x - back * sin(direction) - carveOffset
    const uphill =
      0.5 * height(followX, s - playZ) +
      0.25 * (height(followX, s - playZ - 1.6) + height(followX, s - playZ + 1.6))
    const playY = close
      ? max(y + 1.68, uphill + 1.61, y + 2.24 - air * 0.25)
      : max(ground + 3.34 + min(air, 0.95), uphill + 2.18, y + 2.32)
    const side = replay && !followShot ? 1.45 * sin(s * 0.051) : 0
    camera.position.set(
      x + nearX * (1 - f) + f * (side + followX - x),
      (ground + startY) * (1 - f) + (playY + (alpine ? (freeride ? 0.44 : 1.62) : 0)) * f,
      s * -1 + startZ * (1 - f) + playZ * f,
    )
    const look = close ? 6 + fast * 3.1 : 7
    const ahead = x + look * sin(heading * 0.64)
    const fallLine =
      (height(ahead, s + look - 3) + 2 * height(ahead, s + look) + height(ahead, s + look + 3)) * 0.25
    const aim = close
      ? max(y - 4.7, min(y + 0.22, fallLine + 1.42 + air * 0.52))
      : max(ground + air * 0.5 - 1.45, fallLine + 0.94)
    target.set(ahead * f, (ground + 1.42) * (1 - f) + aim * f, -s - 2.12 * (1 - f) - look * f)
    const snowHit = freeride && !launch && !reduced.matches ? freerideImpact(impact, frames, tick) : null
    if (alpine && !freeride) target.y += (portrait ? 1.35 : 2.55) * f - (1 - f) * 0.12
    // Tie the camera side to a recorded frame so seeks and replays match.
    const finishSide = cut > 0 && frames.find((sample) => sample.s >= LENGTH - 17)?.x > 0 ? -1 : 1
    let finishZoom = 11
    if (cut > 0) {
      const follow = ease(post / 1.95)
      const radius = portrait ? 4.1 : 6.1
      // Move past the ski during braking to reveal the broadside stop and the furrow behind it.
      const orbit = reduced.matches ? 0 : follow
      const setback = Math.hypot(radius, 4.6)
      const distance = setback * (1 - follow) + (portrait ? 4.86 : 5.28) * follow
      const desired = Math.atan2(radius, 4.6)
      const atGate = won ? frames.at(-1) : r
      const azimuth = race ? finishAzimuth(atGate.x, atGate.s, finishSide, setback, desired) : desired
      finishZoom -= min(9, 12 * (desired - azimuth)) * (1 - follow)
      const angle = (Math.PI / 2 - azimuth) * (1 - orbit) - 1.08 * orbit
      camera.position.lerp(
        scratchA.set(x + finishSide * distance * cos(angle), ground + 1.49 + 0.81 * follow, -s + distance * sin(angle)),
        cut,
      )
      const pan = race ? clamp((terrain.gate - x) * 0.18, -1.2, 1.2) * ease((camera.aspect - 1) / 0.6) : 0
      const aimX = x + finishSide * 0.36 * follow + pan * (1 - follow)
      target.lerp(scratchA.set(aimX, y + 0.58, -s - 1 + follow), cut)
    }
    if (jump) {
      // Ease from the inrun to a side-on flight camera so the pitch is legible.
      const flight = ease((s - EDGE + 17 * HILL) / (30 * HILL))
      const bx = portrait ? 1.18 : 1.56
      camera.position.set(
        (1 - f) * bx + f * 0.41,
        (1 - f) * (ground + (portrait ? 4.7 : 3.86)) + f * max(y + 2.8, height(0, s - 6.2) + 1.87),
        -s + (1 - f) * (portrait ? 5.4 : 4.1) + f * 6.2,
      )
      target.set(0, (ground + 0.68) * (1 - f) + f * (y - 2.4), -s - 0.13 - 5.7 * f)
      const offset = (portrait ? 5.1 : 5.94) + 1.8 * sin(flight * 3.14)
      // Guard the tail in portrait, including the closer replay and
      // the camera's pass across the fall line during the runout.
      const side = max((replay ? 0.73 : 1) * offset, portrait ? 3.55 / camera.aspect : 0)
      const lead = portrait ? 0.45 + 0.8 * ease((camera.aspect - 0.48) / 0.37) : 2.4
      camera.position.lerp(scratchA.set(side, y + (replay ? 3.22 : 2.6), -s + 4.7 - post * 2.15), flight)
      target.lerp(scratchA.set(0, y + 0.34, -s - lead), flight)
      target.y -= 0.47 * approach
      target.z -= (portrait ? 0.18 : 0.61) * approach
    }
    let clearance = 1.15
    let directed = 0
    let hitSide = 1
    if (hitKind) {
      // Each kind of obstacle has its own shot (src/crash-camera.js).
      // A blow cuts to it within a few frames; loose snow eases in.
      directed = ease(post / (hard ? 0.24 : 0.9))
      // Without an obstacle, film from the side where the ground falls away.
      hitSide = (contact?.hit ? contact.normal.x >= 0 : height(r.x + 2.5, r.s) <= height(r.x - 2.5, r.s)) ? 1 : -1
      if (jump && replay) hitSide *= -1
      const shot = directCrash(crashView, hitKind, post, reduced.matches)
      const aim = scratchA.copy(focus)
      if (!hard) aim.y += 0.45
      if (contact?.hit && shot.hold) {
        // Stay with the point of contact, but never let the toy leave the frame.
        const at = contact.point ?? scratchB.set(contact.hit[0], focus.y, -contact.hit[1])
        const gap = Math.hypot(at.x - focus.x, at.z - focus.z)
        const pull = shot.hold * min(1, (portrait ? 1 : 2.2) / max(0.01, gap))
        aim.x += (at.x - focus.x) * pull
        aim.z += (at.z - focus.z) * pull
      }
      const radius = shot.radius * (portrait ? 1.5 : 1)
      const eye = scratchB.set(
        aim.x + hitSide * radius * sin(shot.azimuth),
        aim.y + shot.height,
        aim.z + radius * cos(shot.azimuth),
      )
      if (contact?.hit) clearHit(eye, focus, contact.hit, hitSide)
      aim.y += shot.look
      camera.position.lerp(eye, directed)
      target.lerp(aim, directed)
      clearance = T.MathUtils.lerp(clearance, shot.clear, directed)
    }
    // Check both the camera and the segment to the ski against ridges.
    // The offset must be applied after the replay and slow-motion blend.
    const eye = camera.position
    for (let i = 1; i <= 10; i++) {
      const u = i / 10
      const surface = height(focus.x + (eye.x - focus.x) * u, -focus.z - (eye.z - focus.z) * u)
      eye.y = max(eye.y, focus.y + (surface - focus.y - 0.04) / u + clearance)
    }
    // Stay side-on through scored contact, then look down over the binding.
    // This separates the outstretched arms from the measuring boards.
    if (jump && won && !reduced.matches) eye.y += (portrait ? 3.1 : 2.1) * ease(post / 0.57)
    camera.fov =
      (portrait ? 55 : 50) +
      (jump ? 0 : wideFov - (portrait ? 55 : 50)) * (1 - f) +
      f * (jump ? 5 + min(10, r.v * 0.4) : reduced.matches ? 8 : 4 + 11 * fast) -
      cut * finishZoom -
      (jump ? 11 * ease((s - EDGE + 12 * HILL) / (28 * HILL)) : 0) +
      directed * crashView.field
    if (alpine) camera.fov += portrait ? 5 * f : freeride ? 8 : 5
    camera.updateProjectionMatrix()
    // A short damped spring responds to normal impact, including replay seeks.
    if (!reduced.matches && !tumble && touchdown?.shock > 0.15) {
      const elapsed = (tick - touchdown.tick) / 120 + post * (won ? 0.25 : 1)
      const kick = 0.13 * touchdown.shock * Math.exp(-12 * elapsed) * sin(34 * elapsed)
      camera.position.y -= kick
      target.y -= kick * 1.7
    }
    if (!reduced.matches && !ready && !crash && !won && !jump) {
      // Filtered chatter follows travelled distance. Airborne silence and
      // the same motion during a replay, regardless of rendering speed.
      const grit = fast * (1 - cut) * Math.max(0, 1 - air * 14) * (0.006 + 0.009 * r.hard + 0.14 * r.sink)
      eye.y += grit * (sin(s * 2.85) + 0.3 * sin(s * 4.7))
      // Anticipate close passes, with a gentle pan to keep the escape line visible.
      let clearance = 0
      for (const [tx, ts, , radius] of terrain.obstacles) {
        const ds = ts - s
        if (ds < -2 || ds > 9) continue
        const lateral = x + ds * sin(heading) - tx
        const gap = Math.abs(lateral) - radius
        if (gap > 2.6) continue
        clearance += Math.tanh(lateral) * ease((2.6 - gap) / 2.1) * ease((ds + 2) / 4) * ease((9 - ds) / 6)
      }
      target.x += 0.37 * clamp(clearance, -1, 1) * fast
      const event = r.brushes?.at(-1)
      if (event && tick - event.tick < 96) {
        const pulse = Math.sin((Math.PI * (tick - event.tick)) / 96)
        target.x += event.side * 0.49 * pulse * event.force
      }
      if (air > 0) target.y -= 0.42 * ease(air) * ease((0.25 - r.vy) / 4)
    }
    if (freeride) frameFreeride(eye, target, x, skiY, s, camera.fov, close, air)
    else if (!jump && !tumble && !crash && !portrait) target.y += (1 - cut) * (0.64 + 0.93 * f)
    camera.lookAt(target)
    // Only the race chase needs the extra sky framing.
    let launchPitch = 0
    const releasing = mode === 'countdown' && launch && settings.camera !== 'first' && !reduced.matches
    if (!freeride && !jump && (mode === 'run' || releasing) && !crash && !tumble && cut < 0.2) {
      let lift = (portrait ? 0.08 : 0.128) * (1 - cut)
      // On a steep release the sky tilt can push the binding below the
      // frame. Ease the pitch down before the ski reaches the bottom edge.
      if (followShot && (!launch || releasing) && !demo && !photo && !first) {
        const slope = Math.atan2(eye.y - skiY, Math.hypot(eye.x - x, eye.z + s))
        const aim = Math.atan2(eye.y - target.y, Math.hypot(eye.x - target.x, eye.z - target.z))
        const margin = Math.atan(0.58 * Math.tan(camera.fov * Math.PI / 360))
        const excess = slope - aim + lift - margin
        lift -= excess * ease(excess / 0.07) * (1 - ease(cut / 0.2))
      }
      if (releasing) launchPitch = lift
      else camera.rotateX(lift)
    }
    if (!reduced.matches)
      camera.rotateZ(((close ? 0.059 : 0.024) * bank + 0.05 * carveOffset) * f * (1 - cut) * (1 - directed))
    if (directed) camera.rotateZ(hitSide * directed * crashView.roll)
    const macro = shot === 'macro' && !crash && !r.air
    crystals(frames, r, macro, 1)
    const mounted = shot === 'action' || shot === 'drone'
    if (mounted && !tumble) {
      positionReplay(camera, r, height, shot, heading, bank, reduced.matches)
    } else if (macro) {
      const mark = jumper.root.localToWorld(scratchA.set(0.19, 0.051, -0.02))
      camera.position.copy(jumper.root.localToWorld(scratchB.set(jump ? 0.84 : 1.21, jump ? 0.48 : 0.33, 0.86)))
      camera.position.y = max(camera.position.y, height(camera.position.x, -camera.position.z) + 0.23)
      camera.lookAt(mark)
      camera.fov = portrait ? 52 : 39
      camera.updateProjectionMatrix()
      focus.copy(mark)
      focus.y -= 0.58
      chestCancelled = true
    } else if (shot === 'flight' || shot === 'close' || shot === 'sluff') {
      const powder = shot === 'sluff'
      const sign = powder ? r.slide?.side || 1 : 1
      const d = powder ? 4.3 : portrait ? 7 : 5.4
      const xx = x + sign * d,
        ss = s + (powder ? 3.8 : -1.75)
      camera.position.set(xx, max(y + (powder ? 3.3 : 1.64), height(xx, ss) + 1.8), -ss)
      if (powder && r.slide && !r.slide.edge) {
        const t = (r.tick - r.slide.tick) / 120
        const sx = r.slide.x + r.slide.vx * t * 0.47,
          ss = r.slide.s - 0.64 + r.slide.v * t * 0.4
        const sy = height(sx, ss)
        const pan = ease(t / 0.47)
        const centre = scratchA.set(x, y + 0.6, -s).lerp(scratchB.set(sx, sy + 0.28, -ss), pan)
        camera.position.set(centre.x + sign * 3.54, centre.y + 2.25, centre.z - 2.92)
        camera.lookAt(centre)
        focus.copy(centre)
        focus.y -= 0.58
        chestCancelled = true
      } else camera.lookAt(x, y + 0.81, -s)
      camera.fov = powder ? 51 : 46
      camera.updateProjectionMatrix()
    }
    const snowcam = shot === 'snowcam'
    const broadcast = shot === 'jumpcam' || snowcam
    if (result) {
      const stacked = !photo && (paused
        ? innerWidth <= 560 || (innerWidth <= 700 && innerHeight >= innerWidth)
        : innerWidth < 820 && innerHeight > innerWidth)
      // The athlete and race clock stay at rest. Only the camera and
      // airborne snow advance while the results remain on screen.
      const arc = ((2 * Math.PI) / 44) * (orbit - 0.65 * (1 - Math.exp(-orbit / 0.65)))
      const angle = paused
        ? yaw + 1.78 + arc + (photo?.azimuth ?? 0)
        : jump && won ? 1.25 + arc : yaw + (crash ? -1.12 : yaw > 0 ? 1.04 : -1.04) + arc
      // The wider mode grid leaves a smaller portrait area than the pause panel.
      const menu = paused && !photo && innerWidth >= 900 && innerHeight > 540 && document.getElementById('gameMenu')
      const portraitWidth = menu?.open ? menu.offsetLeft : 0
      const d = photo
        ? max(5.1, 4.25 / camera.aspect) / photo.zoom
        : stacked
          ? paused ? max(6.2, 3.1 / camera.aspect) : max(9.1, 4.1 / camera.aspect)
          : portraitWidth ? max(5.1, 4.5 * innerHeight / portraitWidth) : max(5.1, 8.1 / camera.aspect)
      const centre = centreAt.copy(focus)
      if (!tumble) {
        const helmet = jumper.joints.head.getWorldPosition(scratchA)
        centre.lerp(helmet, 0.44)
        centre.y += 0.13
      }
      const horizontal = photo ? d * cos(photo.elevation) : d
      const vertical = photo ? d * sin(photo.elevation) : d * (paused ? 0.16 : 0.25)
      camera.position.set(centre.x + horizontal * sin(angle), centre.y + vertical, centre.z - horizontal * cos(angle))
      if (broadcast) {
        // Side tracking through takeoff, then a camera planted just downhill of
        // the recorded landing. Pan the lens as the ski passes the snowbank.
        const end = frames.at(-1)
        const offset = stacked ? 1.55 : Math.max(1, 1.54 / camera.aspect)
        if (snowcam) {
          const distance = end.s + 2.4
          const side = end.x + 4.15 * offset
          camera.position.set(side, height(side, distance) + 0.38, -distance)
        } else {
          const side = x + 8.25 * offset
          camera.position.set(side, Math.max(y + 0.72, height(side, s + 2) + 0.45), -s - 2)
        }
      }
      const eye = camera.position
      for (let i = 1; i <= 8; i++) {
        const u = i / 8
        const sample = scratchA.copy(centre).lerp(eye, u)
        eye.y += max(0, (height(sample.x, -sample.z) + 0.24 - sample.y) / u)
      }
      camera.fov = broadcast ? (snowcam ? 56 : 41) : stacked ? 50 : 42
      camera.lookAt(centre)
      const panel = portraitWidth ? innerWidth - portraitWidth : Math.min(390, innerWidth * 0.45) + innerWidth * 0.04
      const left = stacked || photo ? 0 : paused ? panel / 2 : Math.min(300, innerWidth * 0.268)
      camera.setViewOffset(
        innerWidth,
        innerHeight,
        left,
        stacked ? innerHeight * (paused ? 0.19 : 0.32) : 0,
        innerWidth,
        innerHeight,
      )
      focus = focusAt.copy(centre)
      focus.y -= 0.58
      chestCancelled = true
    }
    if (intro > 0 && ready && !launch) {
      // A slow shoulder-level opening shot that pulls back to the real gate.
      const weight = ease(intro)
      const drift = reduced.matches ? 0 : 0.18 * sin(0.31 * time)
      const distance = portrait ? 5.45 : 4.65
      const angle = (jump ? 0.21 : alpine ? 0.14 : -0.55) + drift
      const hero = scratchA.set(x + distance * sin(angle), ground + 2.19, -s + distance * cos(angle))
      hero.y = max(hero.y, height(hero.x, -hero.z) + 1.03)
      camera.position.lerp(hero, weight)
      target.lerp(scratchB.set(x, ground + 0.94, -s - 0.3), weight)
      camera.lookAt(target)
      camera.fov += ((portrait ? 50 : 44) - camera.fov) * weight
      camera.updateProjectionMatrix()
    }
    if (demo) frameShowcase(camera, focus, height, demo)
    else if (launch && !paused) {
      // Frame the cabin from below, then settle into the exact release shot.
      const blend = reduced.matches ? 1 : ease(launch.left / 0.91)
      const angle = (reduced.matches ? .36 : .66 + .06 * Math.min(2, launch.left)) - x * .069
      const distance = portrait ? 8.8 : 8.2
      const carX = boardingX(x, launch)
      const station = line.base + line.rise(carX)
      const eye = scratchA.set(carX + distance * sin(angle), station + 3.4, -s + distance * cos(angle))
      eye.y = max(eye.y, height(eye.x, -eye.z) + 1.2)
      camera.position.lerp(eye, blend)
      target.lerp(scratchB.set(carX, station + (reduced.matches ? 3.95 : 4.55), -s), blend)
      camera.lookAt(target)
      // lookAt resets the pitch. Ease in the same margin-limited chase tilt before release.
      if (launchPitch) camera.rotateX(launchPitch * (1 - blend))
      camera.fov += ((portrait ? 58 : 52) - camera.fov) * blend
      camera.updateProjectionMatrix()
    }
    // Keep the near plane close to read steep snow banks and the ski tip.
    jumper.skiOnly(first)
    if (first) {
      const grade = Math.atan2(fallLine - ground, look)
      skiView(camera, x, skiY, s, yaw, skiPitch, grade, heading, bank, fast, reduced.matches)
      camera.updateProjectionMatrix()
    }
    if (snowHit && !replay) {
      camera.rotateX(-snowHit.pitch * (first ? 0.52 : 1))
      camera.rotateZ(snowHit.roll * (first ? 0.52 : 1))
    }
    // The ski-mounted shot stays wide, and results already use a long lens.
    if (hitKind && !result) {
      longLens(camera, chestAt.copy(focus), crashMove)
      if (!reduced.matches) {
        const force = contact ? 0.45 + 0.55 * clamp((contact.impact || contact.speed) / 14) : 0.6
        applyKnock(camera, knock(blow, materialOf(hitKind), post, force, hitSide))
      }
    } else if (!first && !result && !macro && shot !== 'action')
      // In the air, hold a point between the toy and the snow: both stay framed.
      longLens(
        camera,
        chestAt.copy(focus).setY(focus.y + (chestCancelled ? 0.58 : 0.72) - 0.5 * Math.min(air, 3)),
        lensMove,
      )
    dome.position.copy(camera.position)
    dome.userData.seconds.value = weatherTime
    const front =
      0.5 + 0.32 * sin(0.17 * weatherTime + 0.008 * s) + 0.18 * sin(0.51 * weatherTime + 0.032 * x)
    const cloud = skyUniforms.weather.value.x
    const weather = skyPreset(skyName)
    scene.fog.density =
      weather.density * (mountain ? 0.68 : 1) * (0.89 + 0.26 * front + 0.22 * front * cloud)
    sun.intensity = weather.power * (1 - (0.08 + 0.15 * cloud) * front)
    // Spread the existing ski penumbra with actual clearance over the slope.
    const contactStrength = terrain.free ? skiContact(air) : clamp(1 - air * 3)
    contactPoint.value.set(focus.x, focus.z, yaw, launch ? 0 : tumble ? 0.32 : ready ? 1 : contactStrength)
    // Aim the shadow volume further down-slope so ahead-of-skier casters stay lit.
    sun.target.position.copy(focus).add(SUN_AIM)
    sun.position.copy(sun.target.position).addScaledVector(skyUniforms.daylight.value, 72)
    sunCascades?.update()
    traced?.update(focus, skyUniforms.daylight.value)
    if (lamp.intensity) {
      // Beam originates in the Blender lens. Both axes follow the actual
      // head transform even when the ragdoll separates from the binding.
      jumper.emitter.getWorldPosition(lamp.position)
      lamp.target.position.set(0, 0, -1)
      jumper.emitter.localToWorld(lamp.target.position)
      spray.aim(r, ready || tumble || post || paused || photo, settings.blur && !reduced.matches)
    }
    if (clippedPiste) clippedPiste.reveal(parts, nx, ny, s, mobile && crash)
    else {
      const reach = mobile && crash ? 116 : 184
      for (let i = 0; i < parts.length; i++)
        if (i in parts) parts[i].visible = (i - 1) * 42 - s < reach && (i - 1) * 42 - s > -55
    }
    forest(
      s,
      demo || paused || tumble || mounted || (close && f > 0.9) ? camera.position.distanceTo(focus) - 0.32 : 0,
      weatherTime,
      tier,
      x,
      r,
      tick / 120 + extra,
    )
    const head =
      r.slide && (mode === 'run' || mode === 'coast')
        ? (tumble?.physics.by.head.pos ?? jumper.joints.head.getWorldPosition(headAt))
        : null
    const snowMix = drift(r, weatherTime, extra + fxOrbit, tier, canvas.height, tumble?.physics.flow, head)
    shoots?.(r, hard ? fallen : post)
    flags(weatherTime)
    if (scaleProps) scaleProps.visible = s < 6
    keepsakes?.(s)
    if (first) camera.getWorldDirection(focus).multiplyScalar(9).add(camera.position)
    lensFocus.tumbled = !!tumble
    lensFocus.chestCancelled = chestCancelled
    const lensSubject = crashLensFocus(focus, lensFocus, lensAt)
    // One reused options object: lens() only reads it during the call.
    const o = lensOptions
    o.tier = tier
    o.tunnelSpeed = !jump && mode === 'run' && !replay && !tumble ? velocity : 0
    o.firstPerson = first
    o.snowHit = snowHit
    if (hitKind && !result && crashView.powder > 0) {
      // More on the side the snow came from.
      lensSnow.left = crashView.powder * (hitSide > 0 ? 0.75 : 1)
      lensSnow.right = crashView.powder * (hitSide > 0 ? 1 : 0.75)
      lensSnow.age = crashView.powderAge
      o.snowHit = lensSnow
    }
    o.sprayFrames = frames
    o.sprayRider =
      followShot && !jump && mode === 'run' && !demo && !launch && !tumble && !crash && !won && !photo && !reduced.matches
        ? r
        : null
    o.sun = sun
    o.lamp = lamp
    o.sky = skyUniforms
    o.windTime = weatherTime
    o.clock = tick / 120 + post
    o.paused = paused
    // Keep the whole landing line legible in first-person and action
    // shots. In chase, widen the aperture gently into a replay cut.
    o.macro = first ? 0
      : paused || macro || result ? 0.022
      : mounted ? (shot === 'action' ? 0.011 : 0.016)
      : reduced.matches ? 0.012
      : hitKind ? crashView.iris
      : tumble || replay || won ? 0.022
      : ready || demo ? 0.019
      // Close the iris a little at speed, so the line ahead stays readable.
      : (alpine ? 0.015 : 0.017) * (1 - 0.25 * fast * (1 - cut)) + 0.005 * cut
    // Hold the course in focus only while the player steers from behind.
    o.ahead = mode === 'run' && !replay && !first && !shot && !crash && !tumble ? routeAhead(velocity) : 0
    o.chaseFocus = !jump && o.ahead && !photo && !demo && !launch ? 1 - cut : 0
    o.splash =
      snowcam && won
        ? Math.min(1, post * 12) * Math.exp(-1.85 * post)
        : ready || result || macro
          ? 0
          : clamp(0.58 * shock + (crash ? 0.82 * Math.exp(-0.58 * post) : 0) + skyUniforms.weather.value.z * 0.33)
    lens(
      scene,
      camera,
      lensSubject,
      time,
      settings.blur && !ready && !result && !shot && !reduced.matches
        ? (tumble?.physics ? 0.12 : jump ? 0.47 : first ? 0.46 : 1) * fast * (1 - cut)
        : 0,
      o,
    )
    return snowMix
  }
  return {
    ready: Promise.all([gondola?.ready, surfaces, calderaReady()]),
    mountGuide: (obj) => scene.add(obj),
    draw,
    frame,
    // Finish the light trace for the scene just placed (src/gpu/traced-light).
    settleLight: () => traced?.settle(),
    // Each entry is a partial frame state (src/effect-warmup.js).
    prewarm: (states) =>
      prewarm(renderer, {
        scenes: [scene],
        // A slow phone starts with some effects left to compile rather than not at all.
        ...(mobile && { budget: 10000, timeout: renderer.backend.isWebGLBackend ? 15000 : undefined }),
        draws: states.map((s) => () => draw(Object.assign(frame(s.run, s.mode, s.time), s))),
      }),
    drawShowcase(demo, time) {
      const f = frame(demo.frame, 'showcase', time)
      f.frames = demo.frames
      f.launch = demo.launch
      f.demo = demo
      return draw(f)
    },
    renderer,
    settings,
    environment,
    adapt,
    defaultTier: defaultQualityName(mobile, navigator.hardwareConcurrency),
    setColor: jumper.setColor,
    setType(type, outfit) {
      caps.reset()
      tumble?.restore()
      tumble = null
      jumper.setType(type, outfit)
      lightRider()
    },
    openingSpan() {
      const origin = new T.Vector3(0, height(0, 0), 0).project(camera)
      return 2 / (new T.Vector3(1, height(0, 0), 0).project(camera).x - origin.x)
    },
    get fall() {
      return tumble?.physics
    },
    get impactPoint() {
      return tumble?.point
    },
    get impact() {
      return tumble?.impact
    },
  }
}
