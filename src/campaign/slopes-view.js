import * as T from 'three/webgpu'
import { createRenderHost } from '../core/render-host.js'
import { makeSky } from '../sky.js'
import { skyPreset } from '../graphics.js'
import { horizon, rng } from '../alpine.js'
import { createJumper } from '../jumper.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { METRE, SECOND } from '../physics.js'

const U = 1 / METRE,
  fir = 0x285464,
  timber = 0x7f4938,
  ice = 0xf0f7ff,
  red = 0xe52d22,
  ink = 0x18304b
const { sin, cos, abs, max, min } = Math

// One draw per shape, including the moving mail and signal lamps.
function batch(scene, geometry, capacity, material = new T.MeshLambertMaterial({ flatShading: true })) {
  const mesh = new T.InstancedMesh(geometry, material, capacity)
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

function landscape(scene, night, snow, trail) {
  const rnd = rng(night ? 457 : 159)
  const rows = 480,
    across = 80
  const ground = new T.PlaneGeometry(1, 1, across, rows)
  const pos = ground.attributes.position
  const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)
  const tint = new T.Color()
  function level(a, s) {
    const bank = max(0, abs(a) - 12)
    const fold = sin(s * 1.8 + a * 0.32) + cos(s * 0.67 - a * 0.43)
    return (
      snow(s) * U +
      min(bank, 8) * (0.31 + 0.119 * fold) -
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
      tint.set(edge === 12 ? 0x98bcdb : edge > 12 ? 0xd8eafc : ice)
      tint.multiplyScalar(0.93 + rnd() * 0.074 + 0.04 * cos(a * 2.8 + s * 0.06))
      colors.setXYZ(k, tint.r, tint.g, tint.b)
    }
  }
  ground.setAttribute('color', colors)
  ground.computeVertexNormals()
  const piste = new T.Mesh(ground, new T.MeshLambertMaterial({ vertexColors: true }))
  piste.receiveShadow = true
  scene.add(piste)
  const rock = batch(scene, new T.DodecahedronGeometry(1), 1600)
  const tree = batch(scene, new T.ConeGeometry(1, 1, 8), 6000)
  const stick = batch(scene, new T.BoxGeometry(), 1400)
  for (let side of [-1, 1]) {
    for (let s = -1; s < 69; s += 0.95) {
      const x = trail(s) * U + side * 12.45,
        y = snow(s) * U,
        z = -s * U
      stick(ink, x, y + 0.53, z, 0.12, 1.32, 0.12)
      stick(night ? 0xffb35d : red, x, y + 1.1, z, 0.18, 0.46, 0.18)
    }
    for (let i = 0; i < (night ? 450 : 195); i++) {
      const s = rnd() * 73 - 3,
        // Leave room outside the edge poles for the widest snow cap
        // and the chase camera cutting across a bend behind the skier.
        a = side * (18.5 + rnd() * (night ? 17 : 7)),
        x = trail(s) * U + a,
        y = level(a, s),
        z = -s * U
      const h = (night ? 5 : 3) + rnd() * (night ? 6 : 4)
      if (rnd() < (night ? 0.83 : 0.33)) {
        stick(timber, x, y + h * 0.23, z, 0.27, h * 0.74, 0.27)
        for (let l = 0; l < 3; l++) {
          const w = h * (0.25 - l * 0.045),
            mid = y + h * (0.37 + l * 0.211)
          tree(fir, x, mid, z, w, h * 0.48, w, 0, l)
          tree(ice, x, mid + h * 0.044, z, w * 0.92, h * 0.454, w * 0.92, 0, l)
        }
      } else {
        const w = 0.3 + rnd() * 2.6
        rock(0x535e74, x, y, z, w, w * 0.88, w * 1.37, 0.1, s)
        rock(ice, x, y + w * 0.47, z, w * 0.92, w * 0.58, w * 1.3, 0.1, s)
      }
    }
  }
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

function markers(scene, night, snow, trail) {
  const box = batch(scene, new T.BoxGeometry(), 280)
  const rock = batch(scene, new T.DodecahedronGeometry(1), 48)
  const lamp = batch(scene, new T.BoxGeometry(), 160, new T.MeshBasicMaterial())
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
  const batches = [box, rock, lamp, glow]
  return (r, drift) => {
    for (const b of batches) b.clear()
    for (let i = r.index; i < r.gates.length; i++) {
      const g = r.gates[i]
      if (g.s - r.s > 13) break
      const x = drift(g, r.time) * U,
        y = snow(g.s) * U,
        z = -g.s * U,
        w = U * g.radius
      for (let d of [-1, 1]) {
        const a = x + d * w
        if (g.mail) {
          // Keep the pickup boundary attached to the drifting envelope.
          lamp(0x1271bf, a, y + 0.08, z, 0.17, 0.13, 1.32)
          continue
        }
        if (night) {
          box(timber, a, y + 1.45, z, 0.27, 3.13, 0.27)
          box(ink, a, y + 2.7, z, 0.79, 0.18, 0.79)
          lamp(0xffdb87, a, y + 3.19, z, 0.59, 0.9, 0.59)
          box(ink, a, y + 3.73, z, 0.98, 0.2, 0.98)
          box(ice, a, y + 3.89, z, 0.98, 0.13, 0.98)
          glow(0xff8e28, a, y + 3.1, z + 0.54, 5, 5, 1)
          glow(0xff982d, a, y + 0.09, z, 8, 8, 1, 0, 0, -1.7)
        } else {
          if (r.n === 2) {
            rock(0x424f68, a + d * 2.7, y, z, 2.68, 3.82, 2.45, 0.1 * d, d)
            rock(ice, a + d * 2.7, y + 2.64, z, 2.14, 1.52, 2.04, 0.1 * d, d)
            lamp(0xffd761, a, y + 1.05, z, 0.16, 2.1, 0.16)
            continue
          }
          box(ink, a, y + 1.88, z, 0.11, 3.91, 0.11)
          box(red, a + d * 0.85, y + 3, z + 0.06, 1.87, 1.42, 0.1)
          for (let sign of [-1, 1])
            lamp(0xfff7dc, a + d * 0.81, y + 3 + sign * 0.19, z + 0.13, 0.69, 0.16, 0.02, d * sign * 0.56)
        }
      }
      if (g.mail) {
        const h = y + 1.68 + 0.32 * cos(r.time * 4 + g.s)
        box(0xffffde, x, h, z, 2.8, 1.72, 0.28)
        for (let d of [-1, 1]) box(red, x + d * 0.65, h + 0.21, z + 0.16, 1.55, 0.14, 0.05, d * 0.63)
        box(red, x, h - 0.21, z + 0.18, 0.42, 0.42, 0.06, 0.78)
      }
      if (night) {
        if (g.type !== 'J') box(timber, x, y + 2.47, z, w * 2, 0.18, 0.23)
        if (g.type === 'J' || g.type === 'D') {
          const up = g.type === 'J'
          const h = y + (up ? 0.33 : 1.76)
          box(timber, x, h, z, w * 2, up ? 0.66 : 0.48, 0.57)
          box(ice, x, h + (up ? 0.34 : 0.27), z, w * 2, 0.1, 0.57)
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
      for (let d = -4; d <= 4; d++)
        lamp(night ? 0xffbd54 : 0x39a8d5, x + (d * w) / 5, y + 0.035, z, w * 0.116, 0.04, 0.21)
    }
    if (r.length - r.s < 15) {
      const x = trail(r.length) * U,
        y = snow(r.length) * U,
        z = -r.length * U
      for (let d of [-1, 1]) box(red, x + d * 12, y + 3, z, 0.46, 6, 0.46)
      for (let i = 0; i < 24; i++)
        for (let j = 0; j < 2; j++) lamp((i + j) % 2 ? ice : ink, x + i - 11.5, y + 4.8 + j, z, 1, 1, 0.25)
    }
    for (const b of batches) b.update()
  }
}

export async function slopesView(canvas, night, snow, trail) {
  const mobile = innerWidth < 640
  const host = await createRenderHost(canvas, {
    tier: 1,
    mobile,
    antialias: true,
    powerPreference: 'high-performance',
  })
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
  landscape(scene, night, snow, trail)
  const mark = markers(scene, night, snow, trail)
  const rider = createJumper(uniforms, { obstacles: [] })
  const { model, color, outfit } = playableWardrobe()
  rider.setType(model, outfit)
  rider.setColor(color)
  rider.band.visible = night
  scene.add(rider.root)
  const parcel = new T.Mesh(
    new T.BoxGeometry(0.89, 0.56, 0.42),
    new T.MeshLambertMaterial({ color: 0xf5af4f }),
  )
  parcel.position.set(0, 0.91, 0.32)
  rider.root.add(parcel)
  const ribbon = new T.Mesh(new T.BoxGeometry(0.16, 0.58, 0.44), new T.MeshLambertMaterial({ color: red }))
  parcel.add(ribbon)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(2.18, 4),
    new T.MeshBasicMaterial({
      map: halo(),
      transparent: true,
      depthWrite: false,
      color: ink,
    }),
  )
  scene.add(shadow)
  const tuck = { shoulders: 0, gaze: 0, turn: 0, spread: 0, correct: 0 }
  const loose = batch(scene, new T.IcosahedronGeometry(1, 0), 48, new T.MeshBasicMaterial())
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
    tuck.shoulders = -2.72 * r.duck
    rider.pose(lean, air, time, 0, r.duck, 0, r.duck, tuck)
    parcel.visible = r.n === 5
    if (parcel.visible) {
      parcel.position.set(0, 0.91 - r.duck * 0.12, 0.32 - r.duck * 0.15)
      parcel.rotation.x = -0.65 * r.duck
      const damage = r.index - r.points
      parcel.material.color.set(damage >= 4 ? 0xe73a2c : damage >= 2 ? 0xf47a28 : 0xf5af4f)
      parcel.rotation.z = 0.045 * damage * sin(9 * r.time)
    }
    shadow.position.set(x, y + 0.032, z)
    shadow.rotation.x = pitch - Math.PI / 2
    shadow.material.opacity = 0.63 / (1 + air)
    mark(r, drift)
    loose.clear()
    const miss = r.feedback && !r.hit
    for (let j = 0; j < 40 && !air && r.s > 0.04; j++) {
      const t = (r.time * 3 + j * 0.382) % 1
      const a = (j % 2 ? 1 : -1) * (0.35 + t * (0.7 + 0.52 * sin(j)))
      const size = (1 - t) * (0.048 + abs(lean) * 0.086)
      loose(
        miss ? 0xff8352 : night ? 0x9ab5df : ice,
        x + a - lean * t * 3,
        y + 0.14 + t * 0.5 + t * (1 - t) * (1 + abs(lean) * 3),
        z + 1 + t * 3,
        size,
        size,
        size,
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
