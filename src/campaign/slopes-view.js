import * as T from 'three/webgpu'
import { parcel as mailCrate, envelope } from './parcel.js'
import { stoneRadius } from './slopes.js'
import { pennants } from './pennants.js'
import { positionView, positionWorld, smoothstep, uniform } from 'three/tsl'
import { postalFinish } from './finish.js'
import { keepSightline } from '../forest.js'
import { assets } from '../core/assets.js'
import { calderaReady } from '../gpu/caldera.js'
import { snowClump, clumpMaterial } from '../snow-clump.js'
import { trailSnow, woodland, lanternGate } from './woodland.js'
import { createRenderHost } from '../core/render-host.js'
import { makeSky } from '../sky.js'
import { skyPreset } from '../graphics.js'
import { horizon, rng } from '../alpine.js'
import { createJumper } from '../jumper.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { METRE, SECOND } from '../physics.js'

const U = 1 / METRE,
  timber = 0x7f4938,
  ice = 0xf0f7ff,
  red = 0xe52d22,
  ink = 0x18304b
const { sin, cos, abs, max, min } = Math

// One draw per shape, including the moving mail and signal lamps.
function batch(
  scene,
  geometry,
  capacity,
  material = new T.MeshLambertMaterial({ flatShading: true }),
  depth = null,
) {
  const mesh = new T.InstancedMesh(geometry, material, capacity)
  if (depth) mesh.customDepthMaterial = depth
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = !material.isMeshBasicMaterial
  scene.add(mesh)
  const obj = new T.Object3D(),
    color = new T.Color()
  function put(tint, x, y, z, w, h, d, roll = 0, yaw = 0, pitch = 0) {
    obj.position.set(x, y, z)
    obj.rotation.set(pitch, yaw, roll)
    obj.scale.set(w, h, d)
    obj.updateMatrix()
    mesh.setMatrixAt(mesh.count, obj.matrix)
    mesh.setColorAt(mesh.count++, color.set(tint))
  }
  put.clear = () => {
    mesh.count = 0
  }
  put.update = () => {
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
  return put
}

function landscape(scene, night, snow, trail, mobile, surface) {
  const rnd = rng(night ? 457 : 159)
  const rows = 480,
    across = 80
  const ground = new T.PlaneGeometry(1, 1, across, rows)
  const pos = ground.attributes.position
  const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)

  function level(a, s) {
    const bank = max(0, abs(a) - 12)
    const fold = sin(s * 1.8 + a * 0.32) + cos(s * 0.67 - a * 0.43)
    return (
      snow(s) * U +
      min(bank, 8) * (0.42 + 0.162 * fold + 0.058 * sin(s * 6 + a * 0.7)) -
      max(0, bank - 9) * (night ? -0.13 : 0.86 + 0.21 * fold)
    )
  }
  for (let j = 0; j <= rows; j++) {
    const s = 78 * (1 - j / rows) - 4
    for (let i = 0; i <= across; i++) {
      const a = i - across / 2,
        k = i + j * (across + 1)
      pos.setXYZ(k, a + U * trail(s), level(a, s), -U * s)
      const edge = abs(a)
      // The alpine shader expects ice, powder and rut, not a tint.
      const bank = T.MathUtils.smoothstep(edge, 9, 15)
      colors.setXYZ(k, 0.17 * (1 - bank), 0.13 + bank * (0.62 + 0.19 * rnd()), 0)
    }
  }
  ground.setAttribute('color', colors)
  ground.computeVertexNormals()
  const piste = new T.Mesh(ground, surface.material)
  piste.receiveShadow = true
  scene.add(piste)
  const woods = woodland(scene, mobile, night)
  const stick = batch(scene, new T.BoxGeometry(), 1400)
  for (let side of [-1, 1]) {
    for (let s = -1; s < 69; s += 0.95) {
      const x = trail(s) * U + side * 12.45,
        y = snow(s) * U,
        z = -s * U
      stick(ink, x, y + 0.53, z, 0.12, 1.32, 0.12)
      stick(night ? 0xffb35d : red, x, y + 1.1, z, 0.18, 0.46, 0.18)
    }
    for (let i = 0; i < (night ? (mobile ? 308 : 450) : 175); i++) {
      const s = rnd() * 73 - 3,
        // Leave room outside the edge poles for the widest snow cap
        // and the chase camera cutting across a bend behind the skier.
        a = side * (18.5 + rnd() * (night ? 17 : 7)),
        x = trail(s) * U + a,
        y = level(a, s)
      const h = (night ? 6 : 3) + rnd() * (night ? 9 : 5)
      if (rnd() < (night ? 0.83 : 0.33)) {
        woods.tree(x, y - 0.48, s * U, h)
      } else woods.stone(x, y - 0.3, s * U, 0.6 + rnd() * 2.6)
    }
  }
  return { animate: woods.finish(), rock: woods.rock, kit: woods.kit }
}

function halo() {
  const c = document.createElement('canvas')
  c.width = c.height = 96
  const ctx = c.getContext('2d')
  const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  for (const [i, a] of [
    [0, 1],
    [0.15, 0.67],
    [0.36, 0.27],
    [0.7, 0.075],
    [1, 0],
  ])
    gradient.addColorStop(i, 'rgba(255,255,255,' + a + ')')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 96, 96)
  return new T.CanvasTexture(c)
}

function markers(scene, night, snow, trail, hearth, forest) {
  // Match the full width available at the edge of the trail. The arch
  // belongs to the course, so a retry can keep its static geometry.
  const finish = postalFinish(scene, 13, 4.48)
  // Thin out the nearest pieces if the camera catches a crossbar.
  const rider = uniform(new T.Vector2())
  const passed = smoothstep(0.2, 2.35, positionWorld.z.sub(rider.y))
  const across = smoothstep(0.56, 1.15, positionWorld.x.sub(rider.x).abs())
  const coverage = smoothstep(2.5, 5.4, positionView.z.negate()).mul(passed.mul(across.oneMinus()).oneMinus())
  function gateBatch(
    parent,
    geometry,
    count,
    material = new T.MeshLambertNodeMaterial({ flatShading: true }),
    depth = null,
  ) {
    keepSightline(material, coverage)
    return batch(parent, geometry, count, material, depth)
  }
  const lantern = night ? lanternGate(scene, hearth, gateBatch) : null
  const box = gateBatch(scene, new T.BoxGeometry(), 280)
  const rock = night ? null : gateBatch(scene, forest.rock, 16, forest.kit.granite, forest.kit.rockDepth)
  const flags = night ? null : pennants(scene, 5, coverage)
  const mail = []
  if (!night) {
    const original = envelope()
    for (let i = 0; i < 5; i++) mail.push(original.clone())
    scene.add(...mail)
  }
  const lamp = gateBatch(scene, new T.BoxGeometry(), 160, new T.MeshBasicNodeMaterial())
  const glow = batch(
    scene,
    new T.PlaneGeometry(),
    40,
    new T.MeshBasicMaterial({
      map: halo(),
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  const batches = [box, lamp, glow, ...(rock ? [rock] : []), ...(lantern?.batches ?? [])]
  return (r, drift) => {
    rider.value.set(r.x * U, -r.s * U)
    for (const b of batches) b.clear()
    for (const letter of mail) letter.visible = false
    if (lantern) for (const light of lantern.lights) light.intensity = 0
    // Posts are solid scenery. Keep the last pair behind the skier
    // until the chase camera has gone through, including on a miss.
    for (let i = max(0, r.index - 1); i < r.gates.length; i++) {
      const g = r.gates[i]
      if (g.s - r.s > 13) break
      const behind = (r.s - g.s) * U
      if (behind > 14) continue
      const x = drift(g, r.time) * U,
        y = snow(g.s) * U,
        z = -g.s * U,
        w = U * g.radius
      // The wind can carry an envelope right up to the boundary. Paint
      // only the portion of its pickup zone the skier can actually reach.
      const lane = trail(g.s) * U
      const left = g.mail ? max(x - w, lane - U) : x - w
      const right = g.mail ? min(x + w, lane + U) : x + w
      for (let d of [-1, 1]) {
        const a = d < 0 ? left : right
        if (g.mail) {
          // Keep the pickup boundary attached to the drifting envelope.
          lamp(0x1271bf, a, y + 0.08, z, 0.17, 0.13, 1.32)
          continue
        }
        if (night) {
          lantern.post(a, y, z, d, (g.s - r.s) * U)
          const size = 1 - T.MathUtils.smoothstep(behind, 1, 6)
          if (size > 0) glow(0xff8e28, a, y + 3.43, z + 0.34, 4.25 * size, 4.25 * size, 1)
          glow(0xff982d, a, y + 0.09, z, 8, 8, 1, 0, 0, -1.7)
        } else {
          if (r.n === 2) {
            rock(
              0xffffff,
              g.rocks[d < 0 ? 0 : 1] * U,
              y,
              z,
              stoneRadius * U,
              3.78,
              stoneRadius * U,
              0,
              d * g.s,
            )
            lamp(0xffd761, a, y + 1.05, z, 0.16, 2.1, 0.16)
            continue
          }
          box(ink, a, y + 1.88, z, 0.11, 3.91, 0.11)
          flags.place(a, y + 3, z, d, r.time)
        }
      }
      if (g.mail) {
        const letter = mail[i % mail.length]
        const near = T.MathUtils.smoothstep(behind, -11, -1)
        const fade = T.MathUtils.smoothstep(behind, 0, r.hit ? 2.4 : 5.8)
        letter.visible = fade < 1
        letter.position.set(x, y + 1.68 + 0.32 * cos(r.time * 4 + g.s) + near * 1.04, z)
        letter.scale.setScalar((1 - 0.34 * near) * (1 - fade))
        letter.rotation.z = 0.11 * sin(r.time * 1.8 + g.s)
      }
      if (night) {
        if (g.type !== 'J') box(timber, x, y + 2.47, z, w * 2, 0.18, 0.23)
        if (g.type === 'J' || g.type === 'D') {
          const up = g.type === 'J'
          const h = y + (up ? 0.33 : 1.76)
          lantern.obstacle(x, h, z, w, up)
          for (const side of [-1, 1]) {
            for (const d of [-1, 1])
              lamp(
                up ? 0x90ffdb : 0xffbb64,
                x + side * w * 0.57 + d * 0.27,
                h,
                z + 0.35,
                0.75,
                0.18,
                0.1,
                (up ? -1 : 1) * d * 0.55,
              )
          }
        }
      }
      const step = (right - left) / 10
      for (let d = 1; d <= 9; d++)
        lamp(night ? 0xffbd54 : 0x39a8d5, left + d * step, y + 0.035, z, step * 0.58, 0.04, 0.21)
    }
    finish.visible = r.length - r.s < 22
    finish.position.set(trail(r.length) * U, snow(r.length) * U, -r.length * U)
    flags?.finish()
    for (const b of batches) b.update()
  }
}

export async function slopesView(canvas, night, snow, trail) {
  const mobile = innerWidth < 640
  const [host, hearth] = await Promise.all([
    createRenderHost(canvas, {
      tier: 1,
      mobile,
      antialias: true,
      powerPreference: 'high-performance',
    }),
    night ? assets.model('/hytta/hearth.glb', { priority: 'high' }) : null,
    calderaReady('snow', 'basalt', 'cedar', 'linen', 'steel'),
  ])
  const { renderer } = host,
    scene = new T.Scene(),
    cam = new T.PerspectiveCamera(53, 1, 0.08, 5800)
  host.viewport(cam)
  cam.layers.enableAll()
  const preset = skyPreset(night ? 'natt' : 'morgen')
  const { uniforms } = makeSky(renderer, {
    night,
    preset,
    direction: night ? null : new T.Vector3(-0.68, 0.54, -0.5),
  })
  uniforms.quality.value = 1
  const dome = horizon(scene, true, uniforms, !night)
  uniforms.toySky.capture()
  scene.fog = new T.FogExp2(preset.haze, night ? 0.016 : 0.009)
  const sun = new T.DirectionalLight(preset.light, preset.power)
  renderer.shadowMap.enabled = true
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  Object.assign(sun.shadow.camera, {
    left: -28,
    right: 28,
    top: 28,
    bottom: -28,
    near: 1,
    far: 120,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.025
  sun.shadow.bias = -0.00025
  scene.add(sun, sun.target, new T.HemisphereLight(preset.ambient, preset.bounce, preset.fill + 0.3))
  const headlight = new T.PointLight(0xffd89b, 24, 11)
  if (night) scene.add(headlight)
  const surface = trailSnow(uniforms)
  const forest = landscape(scene, night, snow, trail, mobile, surface)
  const mark = markers(scene, night, snow, trail, hearth, forest)
  const rider = createJumper(uniforms, { obstacles: [] })
  const { model, color, outfit } = playableWardrobe()
  rider.setType(model, outfit)
  rider.setColor(color)
  rider.band.visible = night
  scene.add(rider.root)
  const lid = new T.MeshStandardMaterial({ color: 0xf5af4f })
  const parcel = mailCrate(lid, lid)
  const badge = envelope()
  badge.scale.setScalar(0.44)
  badge.position.set(0, 0.58, 0.78)
  parcel.add(badge)
  parcel.scale.set(0.43, 0.41, 0.26)
  rider.root.add(parcel)
  const tuck = { shoulders: 0, gaze: 0, turn: 0, spread: 0, correct: 0 }
  const loose = batch(scene, snowClump(1), 96, clumpMaterial())
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function draw(r, phase, time, dt, drift) {
    host.frame(phase, { idle: phase !== 'run' })
    cam.fov = cam.aspect < 0.76 ? 58 : 53
    cam.updateProjectionMatrix()
    const x = r.x * U,
      z = -r.s * U,
      y = snow(r.s) * U,
      air = r.air * U,
      lean = r.vx
    const pitch = Math.atan((snow(r.s + 0.02) - snow(r.s - 0.02)) / 0.04)
    rider.root.position.set(x, y + air, z)
    rider.root.rotation.set(pitch, -Math.atan2(lean, r.v), -lean * 0.14, 'YXZ')
    // Bend the knees and fold over the hips, keeping the helmet rigid.
    tuck.shoulders = -2.36 * r.duck
    rider.pose(lean, air, time, 0, r.duck, 0, r.duck, tuck)
    parcel.visible = r.n === 5
    if (parcel.visible) {
      parcel.position.set(0, 0.65 - r.duck * 0.12, 0.32 - r.duck * 0.15)
      parcel.rotation.x = -0.65 * r.duck
      const damage = r.index - r.points
      lid.color.set(damage >= 4 ? 0xe73a2c : damage >= 2 ? 0xf47a28 : 0xf5af4f)
      parcel.rotation.z = 0.045 * damage * sin(9 * r.time)
    }
    surface.carve(x, -z, rider.root.rotation.y, air)
    forest.animate(-z, phase === 'ready' ? time : r.time * 2, r.n)
    mark(r, drift)
    loose.clear()
    const miss = r.feedback && !r.hit
    // Drift from the loaded ski along the last traverse. Scale lateral
    // spray with the carve and drop grains back onto the local slope.
    for (let j = 0; j < 96 && !reduced.matches && !air && r.s > 0.04; j++) {
      const age = (r.time * 2 + j * 0.382) % 0.29
      const side = j % 2 ? 1 : -1
      const load = 0.35 + max(0, -side * lean)
      const lift = (1.45 + sin(j * 24.6)) * load
      const height = (lift - 4.905 * age) * age
      if (height <= 0) continue
      const size = (0.017 + 0.026 * cos(j) ** 4) * (1 - age / 0.32)
      const tail = 0.95 + age * r.v * U * 0.37
      loose(
        miss ? 0xff8352 : ice,
        x + side * (0.16 + age * (1.2 + sin(j)) * load) - (lean * tail) / r.v,
        snow(r.s - tail / U) * U + height + 0.024,
        z + tail,
        size,
        size,
        size * 1.44,
        age * 8,
        j,
      )
    }
    loose.update()
    const depth = max(8.4, min(11.2, 6.9 / cam.aspect))
    cam.position.set(x * 0.95 + trail(r.s) * U * 0.05, y + depth * 0.5 + 0.35 * air, z + depth)
    cam.lookAt(x * 0.9 + trail(r.s + 1) * U * 0.1, y + 0.1 + air * 0.15, z - 7.8)
    dome.position.copy(cam.position)
    dome.userData.seconds.value = time
    sun.target.position.set(x, y, z - 15)
    sun.position.copy(sun.target.position).addScaledVector(uniforms.daylight.value, 59)
    headlight.position.set(x, y + 2.45, z - 2.6)
    renderer.render(scene, cam)
  }
  const mountain = { trees: [], exposure: () => (night ? 0.2 : 0.82) }
  function ambience(r, sound) {
    const speed = SECOND / METRE
    sound.ambience(
      {
        x: r.x * U,
        s: r.s * U,
        v: r.v * speed,
        vx: r.vx * speed,
        vy: r.vy * speed,
        deep: 0.1,
        lean: r.vx,
        air: r.air * U,
        load: 1,
        hard: 0.3,
        shock: 0,
        sink: 0,
        tick: Math.round(r.time * 240),
      },
      false,
      mountain,
    )
  }
  return { draw, ambience }
}
