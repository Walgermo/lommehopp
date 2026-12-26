import * as T from 'three/webgpu'
import { createRenderHost } from '../core/render-host.js'
import { withReveal } from '../gpu/prewarm.js'
import { METRE } from '../physics.js'
import { routeAhead, thinLensAperture } from '../gpu/miniature.js'
import { calderaReady } from '../gpu/caldera.js'
import { alpinePixelRatio, isCompactView, rushTierIndex } from '../gpu/view-policy.js'
import { readCamera, skiView } from '../ski-camera.js'
import { makeLens } from '../lens.js'
import { clearTerrain, longLens } from '../long-lens.js'
import { applyKnock, clearHit, crashShot, directCrash, knock, materialOf, still } from '../crash-camera.js'
import { FALL, struck } from './crash-kind.js'
import { storage } from '../storage.js'
import { sceneryReady } from './banks.js'
import { createWorld } from './world.js'
import { createRiders, skiSide } from './riders.js'
import { waterline } from './buoyancy.js'
import { drift } from './waves.js'
import { createIce } from './ice.js'
import { createWater } from './water.js'
import { villageLift } from '../crossing.js'
import { boardingX, gondolaGlass, cableway, crossingLift, createDrop, dropFrame } from '../drop.js'

const { min, max, cos, sin } = Math
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export async function makeView(canvas, tags, ownId = () => 'preview') {
  const mobile = isCompactView({
    coarse: matchMedia('(pointer: coarse)').matches,
    width: innerWidth,
  })
  const tier = rushTierIndex({
    requested: new URLSearchParams(location.search).get('grafikk'),
    stored: storage.getItem('graphics'),
    mobile,
    cores: navigator.hardwareConcurrency,
  })
  // The shared render host (renderer, timestamps, frame budget, shadow
  // policy). Keep canvas MSAA on every tier: split screen draws both halves
  // straight to the canvas (lens tier 0) even when the solo view uses the
  // lens target, so this view sizes its own buffer (alpine policy, split
  // halves) instead of the compact viewport.
  const host = await createRenderHost(canvas, {
    tier,
    mobile,
    antialias: true,
    powerPreference: 'high-performance',
  })
  const { renderer } = host
  // Share the scene and renderer, never the spring state between cameras.
  const views = [0, 1].map(() => ({
    // The sky dome is centred a kilometre downhill, beyond the start camera.
    cam: new T.PerspectiveCamera(56, 1, 0.08, 6600),
    previous: -100,
    lastTime: 0,
    heading: 0,
    bank: 0,
    grade: 0,
    soar: 0,
    railShot: 0,
    hit: null,
    tagNodes: [],
  }))
  const scene = new T.Scene(),
    target = new T.Vector3(),
    label = new T.Vector3()
  host.shadows(scene)
  let cameraMode = readCamera()
  const shutter = storage.getItem('shutter')
  const blur = shutter === 'yes' || (!mobile && shutter !== 'no')
  // The lens owns render targets. Reuse them when voting in a new mountain.
  const glass = gondolaGlass()
  const drops = [createDrop(scene, glass)]
  const crossing = crossingLift(scene, villageLift, glass)
  const subject = new T.Vector3()
  const chest = new T.Vector3()
  // Follow the drop beyond the pier. Extending its lip over the ice
  // magnifies a false obstruction eightfold at the first clearance probe.
  const back = { reach: 1, clear: clearTerrain((x, s) => max(course.height(x, s), course.iceY)) }
  const lens = makeLens(renderer, mobile, { height: (x, s) => course.height(x, s) }, true)
  const crashView = crashShot(),
    blow = still(),
    lensSnow = { left: 0, right: 0, age: 0 },
    crashEye = new T.Vector3(),
    crashAim = new T.Vector3()
  const lamp = { visible: false }
  let line,
    world,
    water,
    ice,
    models,
    course,
    rightWidth,
    density,
    split = false,
    film = storage.getItem('rush-film') !== 'off'
  // Scale the drawing buffer by frame rate (frame-budget.js, as solo).
  const scaler = host.budget
  // Once per frame, before any viewport is set: resize() resets it.
  function adapt(mode, clip) {
    // The entry and lobby preview draws at most 25 Hz on purpose. A native
    // capture pins full resolution except in split screen.
    const idle = mode === 'entry' || mode === 'lobby'
    if (host.frame(mode, { locked: !!clip, idle, native: !split })) resize()
  }
  function resize() {
    if (innerWidth <= 0 || innerHeight <= 0) return
    density = devicePixelRatio
    const pixelRatio = alpinePixelRatio({
      dpr: split ? 1 : density,
      webgpu: renderer.backend.isWebGPUBackend,
      split,
      width: innerWidth,
      height: innerHeight,
      tier,
      mobile,
      scale: scaler.scale,
    })
    renderer.setDrawingBufferSize(innerWidth, innerHeight, pixelRatio)
    // Three floors the origin and width separately in physical pixels.
    // Round the right view up on odd buffers so the last column is painted.
    rightWidth = innerWidth / 2 + (canvas.width % 2 ? 0.5 / pixelRatio : 0)
  }
  // Lightweight tier renders straight to the canvas, without a lens pass.
  function setFilm(value) {
    film = value
    canvas.classList.toggle('film-light', film && (tier === 0 || split))
  }
  setFilm(film)
  window.addEventListener('resize', resize)
  resize()
  function setCourse(next) {
    if (course === next) return
    models?.dispose()
    water?.dispose()
    ice?.dispose()
    world?.dispose()
    for (const view of views) view.previous = -100
    course = next
    line ??= cableway(scene, course.height, 44, course.length)
    world = createWorld(scene, course, renderer, tier, reduced)
    glass.setSky(world.sky)
    water = createWater(scene, course, world.sky.daylight, tier)
    ice = createIce(scene, course, water.reflectBank)
    models = createRiders(scene, course, world.sky, world.lighting, reduced)
    // The next frame draws with every hidden effect shown (src/gpu/prewarm.js),
    // so a new course compiles in the lobby, not at the first crash or spray.
    warm = true
  }
  function drawSplit(state) {
    if (!split) {
      split = true
      setFilm(film)
      resize()
    }
    adapt(state.phase, null)
    const half = innerWidth / 2
    renderer.setScissorTest(true)
    try {
      for (let i = 0; i < 2; i++) {
        const width = i === 0 ? half : rightWidth
        renderer.setViewport(i * half, 0, width, innerHeight)
        renderer.setScissor(i * half, 0, width, innerHeight)
        draw(state, state.riders[i].id, state.phase, null, false, i)
      }
    } finally {
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, innerWidth, innerHeight)
    }
  }
  let warm = false
  function draw(state, focusId, mode, clip, shift = false, index = 0) {
    if (warm) {
      // Draw once with hidden effects shown, then the real frame over it in
      // the same task, so only the real frame reaches the screen.
      warm = false
      withReveal(renderer, [scene], () => draw(state, focusId, mode, clip, shift, index))
    }
    // A shared finish replay uses the full canvas between split draws.
    if (split && clip) {
      water.releaseMirrors()
      split = false
      setFilm(film)
      resize()
    }
    if (!split && density !== devicePixelRatio) resize()
    // drawSplit measures once for both halves. Shared finish replays stay at
    // full resolution.
    if (!split) adapt(mode, clip)
    // Include bank captures and both halves of a split draw in frame stats.
    if (index === 0) renderer.info.reset()
    const { cam, tagNodes, lastId, lastTime, previous } = views[index]
    let { heading, bank, grade, soar, railShot } = views[index]
    const width = split ? innerWidth / 2 : innerWidth
    const ratio = width / innerHeight
    cam.aspect = ratio
    const { time, riders, slides } = state
    const r = riders.find((p) => p.id === focusId) ?? riders[0]
    if (!r) return
    const { x, y } = r
    const wet = r.finish != null,
      age = wet ? time - r.finish / 1000 : 0
    const s = wet ? r.finishS + drift(r, age) : r.s
    const close = cameraMode !== 'wide'
    const far = ratio < 0.8
    const preview = mode === 'entry' || mode === 'lobby'
    const scout = preview && (state.shot === 'ridge' || state.shot === 'finish')
    const portrait = preview && width <= 820 && ratio <= 1
    const launch = scout ? null : preview ? dropFrame(0, 3, reduced.matches) : state.launch
    crossing(s, time, course.height, reduced.matches)
    line.structure.visible = !scout && s < 65
    const fast = r.joints ? 0 : T.MathUtils.smoothstep(r.v, 9, 34)
    const cut = r.id !== lastId || Math.abs(s - previous) > 7 || time < lastTime - 0.12
    const follow = cut ? 1 : 1 - Math.exp(-15 * max(0, time - lastTime))
    const fov = preview ? 46 : wet ? 58 : (far ? 62 : 57) + (reduced.matches ? 6 : 12 * fast)
    const rival = clip?.rivalId && riders.find((p) => p.id === clip.rivalId)
    const lift =
      reduced.matches || wet || preview || r.fall || rival ? 0 : T.MathUtils.smoothstep(r.air, 1.15, 5)
    const ease = cut ? 1 : 1 - Math.exp(-(lift > soar ? 6 : 9) * max(0, time - lastTime))
    soar += (lift - soar) * ease
    // Brief lens expansion follows the actual gate crossing in race time.
    const boostAge = r.event?.kind === 'gate' || r.event?.kind === 'glade' ? time - r.event.time : -1
    const pulse = !reduced.matches && !wet && !preview && boostAge >= 0 && boostAge < 0.68
      ? Math.sin(Math.PI * Math.sqrt(boostAge / 0.68)) : 0
    cam.fov = fov + 5 * soar + 4 * pulse
    let bias = 0,
      pitchSea = 0,
      rollSea = 0
    let area = s
    let directed = 0
    if (preview) {
      bias = portrait ? 0 : min(0.24, max(0.13, 200 / width))
      if (scout) {
        // Look down the day's actual route, including its ramps and ice edge.
        const ice = state.shot === 'finish'
        area = ice ? course.length - 24 : course.drops[1].s
        const angle = (state.angle ?? 0) * 0.85
        const height = course.height(0, area)
        cam.position.set(45 * sin(angle), height + (ice ? 23 : 42), -area + 26 * cos(angle))
        target.set(0, ice ? course.iceY : height - 18, -area - (ice ? 34 : 32))
        cam.fov = portrait ? 68 : 56
      }
    } else if (rival) {
      // Track the pair through both contacts, even when the room stops
      // sending positions on the exact tick of the second splash.
      const otherS = rival.finish == null ? rival.s : rival.finishS + drift(rival, time - rival.finish / 1000)
      const span = Math.hypot(x - rival.x, s - otherS)
      const framing = shift ? (far ? 0.76 : 0.53) : 0.86
      const distance = max(6, (span * 0.5 + 1.9) / (min(1, ratio) * framing))
      const angle = reduced.matches ? 0.35 : 0.55 - 0.4 * T.MathUtils.smoothstep(time - clip.start, 0, 2)
      cam.fov = 55
      target.set((x + rival.x) * 0.5, max(0.58, (y + rival.y) * 0.5 + 0.58), -(s + otherS) * 0.5)
      cam.position.set(
        target.x + sin(angle) * distance,
        target.y + distance * 0.42,
        target.z - cos(angle) * distance,
      )
    } else if (wet) {
      // Hold the wide shot for other incoming racers instead of diving
      // below the surface just as the chasing pack reaches the water.
      let left = x,
        right = x,
        near = s,
        deep = s
      for (const other of riders) {
        if (other === r || other.dnf || Math.abs(other.x - x) > 13) continue
        if (
          other.finish != null
            ? Math.abs(other.finish - r.finish) > 1000
            : other.s < course.length || Math.abs(other.s - s) > 14 || age > 1
        )
          continue
        left = min(left, other.x)
        right = max(right, other.x)
        near = min(near, other.s)
        deep = max(deep, other.s)
      }
      const spread = Math.hypot(right - left, deep - near)
      const t = reduced.matches ? 2 : age
      if (spread > 0) {
        const d = max(7, (spread * 0.5 + 1.75) / min(0.84, ratio * 0.8))
        const a = reduced.matches ? 0 : 0.32 * cos(t * 0.7)
        target.set((left + right) / 2, 0.45, -(near + deep) / 2)
        cam.position.set(target.x + d * sin(a), 0.82 + d * 0.48, target.z - d * cos(a))
      } else if (t >= 0.32 && t < 0.92) {
        // Look across the swimmer toward the sinking ski. Leave room for
        // the feet at entry and the horizontal body as it floats back up.
        const back = max(1, 0.62 / ratio)
        cam.position.set(x - skiSide(r) * 1.85 * back, -2.16, -s - 2.2 * back)
        target.set(x, -1.18 + 0.58 * T.MathUtils.smoothstep(t, 0.4, 0.92), -s)
      } else {
        const a = 1.1 + min(3, max(0, t - 1) * 0.33)
        cam.position.set(x + cos(a) * 6, 1.4 + min(1.5, t * 0.6), -s - sin(a) * 6)
        target.set(x, 0.42, -s)
        if (!reduced.matches) {
          // A wide virtual hull damps ripples and takes the surge after
          // re-emerging. Keep the skier in frame even during a group finish.
          const sea = waterline(cam.position.x, -cam.position.z, a + Math.PI / 2, 1.6, 0.9, time, riders)
          const buoyancy = T.MathUtils.smoothstep(t, 0.92, 1.55)
          cam.position.y += buoyancy * sea.height
          pitchSea = buoyancy * sea.pitch * 0.16
          rollSea = buoyancy * sea.roll * 0.32
        }
      }
    } else if (state.coverage?.angle === 'drone') {
      // Keep the chase visible even when the two skiers pick opposite
      // sides of the ridge. Ease back towards a single subject as they split.
      const other = riders.find((p) => p.id === state.coverage.partner && !p.dnf)
      const dx = other ? other.x - x : 0
      const ds = other ? other.s - s : 0
      const span = Math.hypot(dx, ds)
      const weight = 0.5 * (1 - T.MathUtils.smoothstep(span, 24, 43))
      const midX = x + dx * weight
      const midS = s + ds * weight
      const midY = y + (other ? (other.y - y) * weight : 0)
      const back = 10 + (4 + span * weight) / min(1, ratio)
      const swing = reduced.matches ? 0 : 0.35 * sin(time * 0.53)
      const floor = course.height(midX + back * swing, midS - back)
      cam.fov = 65
      cam.position.set(midX + back * swing, max(midY + back * 1.16, floor + 5), -midS + back)
      target.set(midX, midY + 0.65, -midS - 2)
    } else if (clip?.kind === 'finish' && s > course.length - 55) {
      const side = clip.marginMs != null ? 10 : 6
      cam.position.set(x + side, max(y + 1.2, 3), -s - 5)
      target.set(x, y + 0.7, -s)
    } else {
      // Aim into the turn and sample the landing slope, so the horizon
      // follows a ridge without tracking every contact of the ski.
      const aim = r.joints ? 0 : Math.atan2(r.vx, max(6, r.v)) * 0.62
      heading += follow * (aim - heading)
      bank += follow * (r.lean - bank)
      const action = state.coverage?.angle === 'action'
      if (action) cam.fov = 78
      const pullback = action ? (far ? 3.45 : 2.65) : close ? (far ? 5.1 : 4.15) + 0.46 * fast : 6.6
      // Pre-frame the lip only when lined up. Track the steel from a low
      // rear quarter on contact, then ease out independently per viewport.
      const rail = !reduced.matches && !action && !clip && !r.fall &&
        course.decks.find(d => d.rail && s >= d.s - 19 && s <= d.s + d.length)
      const approach = rail && s <= rail.s + 6
        ? T.MathUtils.smoothstep(s - rail.s, -19, -1)
          * (1 - T.MathUtils.smoothstep(Math.abs(x - rail.x), 0.55, 1.65))
          * (1 - T.MathUtils.smoothstep(s - rail.s, 1, 6)) * 0.48
        : 0
      const weight = rail && r.grind ? 1 : approach
      const glide = cut ? 1 : 1 - Math.exp(-(weight > railShot ? 14 : 7) * max(0, time - lastTime))
      railShot = reduced.matches || action || clip ? 0 : railShot + (weight - railShot) * glide
      cam.fov -= railShot * 4
      // Ease closer and higher behind the rider between rail and jump shots.
      const chase = action || clip
        ? 0
        : T.MathUtils.smoothstep(s, 0, 16) * (1 - railShot) * (1 - soar)
      const d = (pullback - chase * (close ? 0.19 : 0.69)) * (1 - railShot * (far ? 0.14 : 0.29)) + (r.fall ? 1.6 : 0) + 1.45 * soar
      const side =
        clip?.kind === 'fall'
          ? 4
          : railShot * (far ? 1.28 : 2.05) - d * sin(heading) - (reduced.matches ? 0 : bank * 0.27 + soar * (far ? 0.45 : 1.1))
      const back = d * cos(heading)
      const here = course.height(x, min(s, course.length))
      const ahead = course.height(x + 14 * sin(heading), min(course.length, s + 14))
      grade += follow * ((here - ahead) / 14 - grade)
      // Ease over the exposed bank without dropping the camera four metres in a frame.
      let ground = T.MathUtils.lerp(
        course.height(x + side, min(s - back, course.length)),
        course.iceY,
        T.MathUtils.smoothstep(s - back - course.length, 0, 12),
      )
      // Keep the trailing lens above the ruler as the rider drops off its end.
      for (const deck of course.decks) {
        const along = s - back - deck.s
        if (!deck.rail || along < -back || along > deck.length + 5) continue
        const top = deck.levels[0] + along * (deck.levels[1] - deck.levels[0])
        const fade = (1 - T.MathUtils.smoothstep(Math.abs(x + side - deck.x), 0.7, 3))
          * (1 - T.MathUtils.smoothstep(along - deck.length, 0, 5))
        ground += max(0, top - ground) * fade
      }
      const chatter = reduced.matches || r.air || r.fall ? 0 : fast * 0.01 * sin(s * 1.8)
      const eye =
        max(y + (action ? 1.65 : close ? 2.15 : 3.1), ground + (action ? 1.3 : close ? 1.51 : 1.94)) +
        chatter + chase * (close ? 0.41 : 0.69) + 0.53 * soar - railShot * 0.64
      cam.position.set(x + side, eye, -s + back)
      const look = action ? 3 : (6 + 2.3 * fast) * (1 - 0.74 * railShot)
      target.set(
        x - 0.52 * railShot + look * sin(heading) + soar * (far ? 0.42 : 0.95),
        y + 0.93 - 0.42 * railShot + min(0.65, grade) - look * grade - min(1.3, r.air * 0.3),
        -s - look,
      )
      // At low speed the ski reaches the ice while the camera is still
      // above the pier. Reserve the lower part of the frame for the tail.
      if (!action && !clip && s > course.length - 14) {
        const drop = Math.atan2(eye - y, Math.hypot(side, back))
        const margin = Math.atan(0.4 * Math.tan(cam.fov * Math.PI / 360))
        const reach = Math.hypot(target.x - cam.position.x, back + look)
        const limit = eye - reach * Math.tan(drop - margin)
        target.y -= max(0, target.y - limit) * T.MathUtils.smoothstep(s, course.length - 14, course.length - 2)
      }
      // A fall gets the shot of whatever stopped it, then hands the chase
      // back before the skier is on the ski again (src/crash-camera.js).
      const view = views[index]
      const fallAge = r.fall ? FALL - r.fall : 0
      if (!r.fall || s >= course.length) view.hit = null
      else if (!action) {
        const onset = time - fallAge
        if (!view.hit || view.hit.id !== r.id || Math.abs(view.hit.onset - onset) > 0.25)
          view.hit = { id: r.id, onset, ...struck(r, state, course, onset) }
        const { hit } = view
        directed = T.MathUtils.smoothstep(fallAge, 0, 0.17) * (1 - T.MathUtils.smoothstep(fallAge, 1.35, FALL - 0.05))
        // Two seconds hold a shot that runs for about four in the solo modes.
        const shot = directCrash(crashView, hit.kind, fallAge * 2, reduced.matches)
        crashAim.set(x, y + 0.1, -s)
        const other = hit.rival && riders.find((p) => p.id === hit.rival)
        const atX = other?.x ?? hit.x,
          atS = other?.s ?? hit.s
        const pull = shot.hold * min(1, (far ? 1.2 : 2.4) / max(0.01, Math.hypot(atX - x, atS - s)))
        crashAim.x += (atX - x) * pull
        crashAim.z -= (atS - s) * pull
        const radius = shot.radius * (far ? 1.45 : 1)
        // Stay on the uphill half, so the course below is in view all the way.
        const azimuth = min(1.15, shot.azimuth)
        crashEye.set(
          crashAim.x + hit.side * radius * sin(azimuth),
          crashAim.y + shot.height,
          crashAim.z + radius * cos(azimuth),
        )
        if (hit.collider) clearHit(crashEye, subject.set(x, y, -s), hit.collider, hit.side)
        for (let i = 1; i <= 6; i++) {
          const u = i / 6
          const floor = course.height(x + (crashEye.x - x) * u, min(course.length, s - (crashEye.z + s) * u))
          crashEye.y = max(crashEye.y, y + (floor - y - 0.04) / u + shot.clear)
        }
        crashAim.y += shot.look
        cam.position.lerp(crashEye, directed)
        target.lerp(crashAim, directed)
        cam.fov += directed * shot.field
      }
    }
    // Frame the cable car and pull back to the exact chase camera before
    // the gate opens. Share a single gantry and never change simulation poses.
    let cars = 0
    let visible = riders
    let boarding = 0
    if (launch) {
      const carX = boardingX(x, launch)
      const station = line.base + line.rise(carX)
      const shot = reduced.matches ? 1 : 1 - T.MathUtils.smoothstep(launch.t, -0.54, 0.38)
      boarding = shot
      // View outside lanes in profile. In a packed row, pull in behind
      // the skier so neither the camera nor its sightline hits another car.
      const left = riders.some((p) => p.x < x && p.x > x - 10)
      const right = riders.some((p) => p.x > x && p.x < x + 10)
      const packed = left && right
      let side = packed ? 1.6 : (right || (!left && x < 0) ? -1 : 1) * (far ? 9.7 : 9)
      let back = packed ? 4.1 : 3.2
      if (preview) {
        const angle = (packed ? 0 : Math.sign(side) * 0.85) + (state.angle ?? 0)
        const radius = (portrait ? (innerHeight < 650 ? 19 : 17) : 9) + 0.7 * sin(time * 0.39)
        side = radius * sin(angle)
        back = radius * cos(angle)
      }
      const floor = course.height(carX + side, s - back)
      const eye = preview ? max(floor + 1.25, station + 5.4 + 0.55 * sin(time * 0.35)) : floor + 0.65
      cam.fov = T.MathUtils.lerp(cam.fov, preview ? (portrait ? 58 : 49) : packed ? 86 : far ? 56 : 53, shot)
      cam.position.lerp(subject.set(carX + side, eye, -s + back), shot)
      target.lerp(subject.set(carX, station + (preview ? (portrait ? 4.65 : 4.26) : 3.85), -s), shot)
      visible = riders.map((other) => {
        const car = (drops[cars++] ??= createDrop(scene, glass))
        const lift = car.update(launch, other.x, other.y, line)
        return {
          ...other,
          y: other.y + lift,
          x: boardingX(other.x, launch),
          air: launch.lift,
          shock: launch.shock,
          dropTilt: launch.tilt,
        }
      })
    }
    for (let i = cars; i < drops.length; i++) {
      if (!launch && mode === 'race' && !clip) drops[i].depart(time, line)
      else drops[i].update(null)
    }
    Object.assign(views[index], {
      lastId: r.id,
      lastTime: time,
      previous: preview ? -100 : s,
      heading,
      bank,
      grade,
      soar,
      railShot,
    })
    if (shift) bias = far ? 0 : 0.18
    cam.lookAt(target)
    if (pitchSea || rollSea) cam.rotateX(pitchSea).rotateZ(rollSea)
    if (!reduced.matches && !preview && !wet && !clip && state.coverage?.angle !== 'drone') cam.rotateZ(bank * 0.068 * fast - 0.035 * railShot)
    if (directed) cam.rotateZ(views[index].hit.side * directed * crashView.roll)
    cam.clearViewOffset()
    if (portrait || (far && shift))
      cam.setViewOffset(
        innerWidth,
        innerHeight,
        0,
        innerHeight * (shift ? 0.235 : innerHeight < 650 ? 0.31 : 0.29),
        innerWidth,
        innerHeight,
      )
    else if (bias) cam.setViewOffset(innerWidth, innerHeight, innerWidth * bias, 0, innerWidth, innerHeight)
    const first = cameraMode === 'first' && mode === 'race' && !clip && !state.coverage &&
      !launch && !wet && !r.fall && !r.joints && (split || r.id === ownId())
    if (first) {
      const yaw = r.yaw ?? Math.atan2(r.vx, max(2, r.v))
      skiView(cam, x, y, s, yaw, r.tilt, -Math.atan(grade), heading / 0.62, bank, fast, reduced.matches)
    }
    cam.updateProjectionMatrix()
    // The lobby, the splash and the ski-mounted shot keep their distance.
    back.reach = first || preview || wet || state.coverage?.angle === 'action' ? 1 : 1.8 - 0.7 * boarding
    // A crash shot is already close and low.
    back.reach = T.MathUtils.lerp(back.reach, 1.2, directed)
    longLens(cam, subject.set(x, y + 0.72 - 0.6 * directed, -s), back)
    if (directed && !reduced.matches) {
      const { kind, side } = views[index].hit
      applyKnock(cam, knock(blow, materialOf(kind), FALL - r.fall, 0.45 + 0.55 * min(1, (r.shock ?? 0) + 0.5), side))
    }
    lensSnow.left = lensSnow.right = directed * crashView.powder
    lensSnow.age = crashView.powderAge
    if (scout) world.update(area, time, 0, course.height(0, area), [], index)
    else world.update(s, time, x, y, riders, index, state.spill)
    models.update(visible, slides, time, r.id, split ? 'left' : ownId(), state.looks, first)
    water.update(riders, time, renderer, cam)
    const racing = !state.coverage && !wet && !preview && !clip && mode === 'race'
    const moving = racing && !cut && !reduced.matches
    const surface = moving && !split && s < course.length ? course.surface(x, s) : null
    const focal = launch ? visible[riders.indexOf(r)] : r
    if (first) cam.getWorldDirection(subject).multiplyScalar(9).add(cam.position)
    // The lens offsets a standing rider to chest height. Scout and paired
    // cameras already aim at the subject centre, including the finish drift.
    else if (scout || rival || state.coverage?.angle === 'drone') subject.copy(target).y -= 0.58
    else if (wet) subject.set(x, -0.58, -s)
    else subject.set(focal.x, focal.y, -s)
    const motion = !split && blur && moving ? fast * (first ? 0.46 : 1) : 0
    // Use the final long-lens projection and the same chest plane as the
    // focus pass. Retain the authored speed cap and all directed shots.
    let aperture = 0.018 * (1 - 0.25 * fast)
    if (tier && !split && racing && !first && !launch && !r.fall && !r.joints && r.id === ownId()) {
      chest.copy(subject).y += 0.58
      const focusMm = -chest.applyMatrix4(cam.matrixWorldInverse).z * METRE * 1000
      aperture = min(aperture, thinLensAperture(cam.fov, focusMm, 4))
    }
    lens(scene, cam, subject, time, motion, {
      tier: split ? 0 : tier,
      tunnelSpeed: moving && !r.fall ? r.v : 0,
      firstPerson: first,
      snowHit: directed && crashView.powder ? lensSnow : null,
      fieldCurve: first || rival || scout || wet || clip || preview ? 0 : 0.43,
      sprayRider: surface === 'snow' || surface === 'powder' ? r : null,
      fjordFilm: film && tier > 0,
      lamp,
      sun: world.sun,
      sky: world.sky,
      windTime: time,
      clock: time,
      macro: first ? 0
        : rival || state.coverage?.angle === 'action' ? 0.011
        : wet || preview || clip ? 0.019
        : directed > 0.5 ? crashView.iris
        : aperture,
      ahead: racing && !first && !rival && !scout && !r.fall ? routeAhead(r.v) : 0,
      splash: wet && !rival && age < 2 ? 1 - age * 0.5 : 0,
    })
    let used = 0
    if (!clip && !preview && !launch?.lift) {
      for (const other of riders) {
        if (other === r || other.dnf || Math.abs(other.s - s) > 78 || other.finish != null) continue
        label.set(other.x, other.y + 2.25, -other.s).project(cam)
        if (label.z < 0 || label.z >= 1 || Math.abs(label.x) > 0.95 || Math.abs(label.y) > 0.9) continue
        if (split && (1 - Math.abs(label.x)) * width < 160) continue
        let node = tagNodes[used++]
        if (!node) {
          node = document.createElement('span')
          tags.append(node)
          tagNodes.push(node)
        }
        const streak = state.players.find((p) => p.id === other.id)?.streak
        node.classList.toggle('champion', !!streak)
        const title = (streak > 1 ? streak + ' · ' : '') + other.name
        if (node.textContent !== title) node.textContent = title
        node.hidden = false
        node.style.setProperty('--dye', other.color)
        node.style.transform =
          'translate(' +
          (index + (label.x + 1) / 2) * width +
          'px,' +
          ((1 - label.y) * innerHeight) / 2 +
          'px) translate(-50%,-100%)'
      }
    }
    for (let i = used; i < tagNodes.length; i++) tagNodes[i].hidden = true
  }
  return {
    host,
    // Courses are built synchronously after readiness, including the
    // reduced-motion lobby that can stop rendering after its second frame.
    ready: Promise.all([
      drops[0].ready,
      sceneryReady,
      calderaReady('snow', 'plaster', 'linen', 'wetrock', 'basalt', 'steel', 'walnut'),
    ]),
    setCourse,
    draw,
    drawSplit,
    get camera() {
      return cameraMode
    },
    get pose() {
      return views[0].cam
    },
    get renderer() {
      return renderer
    },
    get tier() {
      return tier
    },
    set camera(value) {
      cameraMode = value
    },
    get film() {
      return film
    },
    set film(value) {
      setFilm(value)
    },
  }
}
