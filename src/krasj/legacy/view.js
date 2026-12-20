import * as T from 'three/webgpu'
import { createGameRenderer } from '../../gpu/renderer.js'
import { compactPixelRatio, compactTierIndex, isCompactView } from '../../gpu/view-policy.js'
import { applySolarPenumbra, balanceSunSky } from '../../gpu/architectural-light.js'
import { hideSkyDomeAtmosphere, makeAtmospherePass } from '../../gpu/atmosphere-pass.js'
import { resolveWeatherName, skyPreset, tiers } from '../../graphics.js'
import { storage } from '../../storage.js'
import { makeSky } from '../../sky.js'
import { horizon } from '../../alpine.js'
import { createJumper } from '../../jumper.js'
import { playableWardrobe } from '../../wardrobe-play.js'
import { height, slope, HOUSES } from './layout.js'
import { HZ } from './physics.js'
import { hillside } from './hillside.js'
import { lodges } from './lodges.js'
import { props } from './props.js'
import { impacts } from './impacts.js'

const { smoothstep: ease, lerp } = T.MathUtils
const { sin, cos, max, min } = Math

function skier(scene, sky) {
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
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  )
  scene.add(shadow)
  // The rigid toy revolves around the hips. Keep the helmet and both ends
  // of the ski clear of the snow throughout a cartwheel, including on seeks.
  const contacts = [
    [0, 0, -1.31],
    [0, 0, 1.18],
    [0, 1.52, -0.41],
    [0, 0.86, 0],
  ].map((p) => new T.Vector3(...p).add(rider.root.position))
  const axis = new T.Vector3(),
    joint = new T.Vector3()
  const q = new T.Quaternion(),
    angles = new T.Euler()
  let dirty = true
  window.addEventListener('wardrobechange', () => {
    dirty = true
  })
  return (r, time) => {
    if (dirty) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      rider.setColor(color)
      dirty = false
    }
    const grade = Math.atan(slope(r.s))
    const flight = ease(r.air, 0, 1.1)
    const spin = Math.sin(r.spin * 0.5) ** 2
    const bend = min(1, r.shock + 0.24 * Math.abs(r.lean) + (r.lastMask & 1 ? 0.45 : 0))
    rider.pose(r.lean, flight, time, r.shock, bend, bend)
    // Let the arms lag under angular acceleration instead of spinning the
    // entire toy as one rigid piece. pose() restores the bind joints first.
    const reach = min(1, spin + flight * 0.64 + r.shock * 0.38)
    if (reach > 0.005) {
      const { parts, joints } = rider
      for (const id of ['L', 'R']) {
        const side = id === 'L' ? -1 : 1
        joint
          .copy(joints['shoulder' + id].position)
          .applyQuaternion(parts.torso.quaternion)
          .add(parts.torso.position)
        q.setFromEuler(angles.set(reach * (0.79 + 0.44 * sin(time * 9 + side)), 0, side * reach))
        for (const limb of ['arm', 'forearm']) {
          const part = parts[limb + id]
          part.position.sub(joint).applyQuaternion(q).add(joint)
          part.quaternion.premultiply(q)
        }
      }
    }
    // Twist the skis across the picture as they come up over the head.
    pivot.rotation.set(
      r.pitch - r.spin,
      -r.yaw + 0.68 * sin(r.spin),
      r.roll + spin * 0.57 * cos(r.spin * 0.5),
      'YXZ',
    )
    pivot.position.set(
      r.x,
      r.y + 0.8 * cos(grade) + 0.24 * sin(grade),
      -r.s + 0.8 * sin(grade) - 0.24 * cos(grade),
    )
    if (r.air < 1.6) {
      let rise = 0
      for (const p of contacts) {
        axis.copy(p).applyQuaternion(pivot.quaternion).add(pivot.position)
        rise = max(rise, height(-axis.z) - axis.y)
      }
      pivot.position.y += rise
    }
    sky.toySky.snowNormal.value.set(0, cos(grade), sin(grade))
    rider.snowContact(r, time, (_, s) => height(s))
    shadow.position.set(r.x, height(r.s) + 0.037, -r.s)
    shadow.rotation.x = grade - Math.PI / 2
    shadow.material.opacity = 0.46 / (1 + r.air * 3)
  }
}

function position(cam, target, r, time, phase, angle, reduced, photo) {
  const { s, x, vx } = r
  const portrait = 1 - ease(cam.aspect, 0.55, 1.3)
  const launch = phase === 'ready'
  const base = height(s),
    jump = min(4, max(0, r.y - base))
  let room = 0
  for (const h of HOUSES) {
    room = max(
      room,
      ease(s, h.s - 15, h.s + 1) * (1 - ease(s, h.s + 18, h.s + 30)) * (1 - ease(Math.abs(x - h.x), 5, 9)),
    )
  }
  const impact = reduced ? 0 : r.shock
  const boost = reduced ? 0 : 1 - ease(time - r.kickAt / HZ, 0, 0.58)
  cam.zoom = photo?.zoom ?? 1
  if (photo) {
    const { azimuth, elevation } = photo
    const reach = 5.2 * cos(elevation)
    const z = reach * cos(azimuth) - s
    target.set(x, r.y + 0.86, -s)
    cam.position.set(x + reach * sin(azimuth), max(height(-z) + 0.48, target.y + 5.2 * sin(elevation)), z)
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
    const distance = (close ? 4.15 : high ? 7.4 : shoulder ? 4.8 : 6.45) + portrait * 0.9 - room * 0.55
    const side = shoulder * lerp(5.5, 2.45, room) - min(1.7, max(-1.7, vx * 0.107))
    const y =
      max(height(s - distance) + 1.25, base + lerp(high ? 8.8 : close ? 2.9 : 4.3, 3.55, room)) + jump * 0.55
    cam.position.set(
      x + side + impact * 0.095 * sin(time * 64),
      y + impact * 0.155 * sin(time * 50),
      distance - s,
    )
    const ahead = shoulder || close ? 0.5 : lerp(3.1, 1.55, room)
    target.set(x + vx * 0.064, base + 1.16 + jump * 0.75 + 0.46 * (height(s + ahead) - base), -s - ahead)
    cam.fov = (close ? 58 : high ? 62 : 66) + portrait * 12 + boost * 6 - impact * 2
  }
  cam.lookAt(target)
  if (!photo && !launch && !reduced) cam.rotateZ(-0.045 * r.lean + impact * 0.017 * sin(time * 47))
  cam.updateProjectionMatrix()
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
  const { renderer } = await createGameRenderer(canvas, {
    antialias: true,
    powerPreference: 'high-performance',
  })
  const camera = new T.PerspectiveCamera(60, 1, 0.08, 5700)
  const target = new T.Vector3()
  const scene = new T.Scene()
  const weather = resolveWeatherName(params, storage.getItem('light'))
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
  const options = { mobile, tier, evening, reduced, sky }
  const updates = await Promise.all([
    hillside(scene, options),
    lodges(scene, options),
    props(scene, options),
    impacts(scene, options),
  ])
  const animate = skier(scene, sky)
  let width, heightPx
  function draw(r, time, phase, { angle = 'follow' } = {}, photo) {
    if (width !== innerWidth || heightPx !== innerHeight) {
      width = innerWidth
      heightPx = innerHeight
      camera.aspect = width / heightPx
      renderer.setPixelRatio(
        compactPixelRatio({ dpr: devicePixelRatio, width, height: heightPx, tier, mobile }),
      )
      renderer.setSize(width, heightPx, false)
    }
    animate(r, time)
    position(camera, target, r, time, phase, angle, reduced.matches, photo)
    for (const update of updates) update(r, time, camera)
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    sun.target.position.set(r.x, height(r.s + 6), -r.s - 6)
    sun.position.copy(sun.target.position).addScaledVector(sky.daylight.value, 48)
    atmosphere.capture(renderer, scene, camera)
    atmosphere.aimSun(camera, sky.solar.value, sky.night.value, sky.weather.value.x)
    hideSkyDomeAtmosphere(scene)
    renderer.setRenderTarget(null)
    atmosphere.blit(renderer, { clear: true })
    renderer.autoClear = false
    try {
      renderer.render(scene, camera)
    } finally {
      renderer.autoClear = true
    }
  }
  return { draw, renderer, camera, weather }
}
