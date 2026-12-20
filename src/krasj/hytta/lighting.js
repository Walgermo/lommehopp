import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  float,
  mix,
  modelViewMatrix,
  positionGeometry,
  sin,
  smoothstep,
  texture3D,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng } from '../../alpine.js'
import { applySolarPenumbra } from '../../gpu/architectural-light.js'
import { sampleFirelight } from '../../gpu/firelight.js'
import { billboardGeometry, particleCenter, softDisc } from '../../gpu/billboards.js'
import { OBJECTS, TABLE } from './layout.js'
import { chimneyPosition, ERUPT } from './chimney.js'
import { ground, HZ, LIP, START } from './physics.js'
import { BODY_HEIGHT, SKI_HALF_WIDTH, SKI_LENGTH, SKI_TAIL, SKI_TIP } from './scale.js'

const bulbHeight = 5.35

// A single repeating 32 KiB volume. Both the bark and the turbulent
// updraft sample it in object space, so the noise stays continuous in depth.
function noiseField() {
  const random = rng(82)
  const bytes = Uint8Array.from({ length: 32 ** 3 }, () => random() * 256)
  const map = new T.Data3DTexture(bytes, 32, 32, 32)
  map.format = T.RedFormat
  map.minFilter = map.magFilter = T.LinearFilter
  map.wrapS = map.wrapT = map.wrapR = T.RepeatWrapping
  map.needsUpdate = true
  return (p) => texture3D(map, p.div(32)).r.sub(0.5)
}

// Integrate the fire volume from back to front in one draw. Individual
// slices depth-test against the wood so gaps glow through the log pile.
function flames({ scene, mobile, tier, firelight }, seconds, noise, gust) {
  const count = mobile || !tier ? 4 : 6
  const slices = Array.from({ length: count }, (_, i) =>
    new T.PlaneGeometry(3.04, 2.05).translate(0, 1.025, 0.74 * ((i + 0.5) / count - 0.5)),
  )
  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  const { x, y, z } = positionGeometry
  const rolling = noise(vec3(x.mul(1.8), y.mul(2.2).sub(seconds.mul(2.8)), z.mul(2).add(seconds.mul(0.49))))
  const drift = rolling.mul(y.add(0.15)).mul(0.54)
  const wind = x.add(drift).add(gust.mul(y).mul(0.24))
  const flow = vec3(wind.mul(7.2), y.mul(3.4).sub(seconds.mul(5.7)), z.mul(4).sub(seconds.mul(0.58)))
  const eddy = noise(flow)
  const detail = noise(flow.mul(vec3(3.8, 2.4, 2)).add(rolling.mul(3.1)))
  // Distort the fire's cross section into thin folded sheets. The hot
  // edges rise above cooler hollows, leaving the firebrick visible.
  const curl = wind.add(eddy.mul(0.26)).add(detail.mul(0.08))
  const core = curl.abs().mul(1.56)
  const left = curl.add(0.76).abs().mul(1.87).add(0.23)
  const right = curl.sub(0.78).abs().mul(2.06).add(0.29)
  const radius = core
    .min(left)
    .min(right)
    .add(z.add(eddy.mul(0.28)).abs().mul(1.13))
  const draft = mix(firelight.x, firelight.y, smoothstep(-0.55, 0.55, x))
  const heat = float(0.91)
    .sub(y.mul(0.53))
    .sub(radius)
    .add(eddy.mul(0.69))
    .add(detail.mul(0.32))
    .add(rolling.mul(0.24))
    .add(draft.sub(1).mul(0.21))
  const edge = smoothstep(1.19, 1.51, x.abs())
    .oneMinus()
    .mul(smoothstep(1.73, 2.04, y).oneMinus())
  const gold = mix(vec3(0.68, 0.012, 0.001), vec3(2.96, 0.29, 0.006), smoothstep(-0.08, 0.14, heat))
  material.colorNode = mix(gold, vec3(4.6, 1.54, 0.21), smoothstep(0.11, 0.5, heat))
  const sheet = smoothstep(0.025, 0.39, heat.sub(0.18).abs()).oneMinus()
  material.opacityNode = edge.mul(smoothstep(-0.15, 0.1, heat)).mul(sheet.mul(1.63).add(2.35).div(count))
  const mesh = new T.Mesh(mergeGeometries(slices), material)
  mesh.name = 'Hytta · peisild'
  mesh.position.set(0, 0.37, -49.32)
  scene.add(mesh)
}

function firewood({ scene, mobile, tier }, noise, flicker) {
  const parts = []
  const random = rng(317)
  function log(length, radius, x, y, z, lean, yaw) {
    const detailed = !mobile && tier > 0
    const g = new T.CylinderGeometry(radius, radius, length, detailed ? 32 : 15, detailed ? 48 : 14)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getY(i)
      const angle = Math.atan2(p.getX(i), p.getZ(i))
      const bark = Math.sin(13 * angle + u * 4) * Math.cos(29 * u)
      const r = 0.97 + 0.09 * Math.cos(angle * 5 + u) + Math.sin(11 * angle + u * 19) * 0.04 + 0.055 * bark
      p.setXYZ(i, p.getX(i) * r, u + 0.008 * bark, p.getZ(i) * r + 0.017 * Math.sin(6 * u))
    }
    g.rotateZ(lean - Math.PI / 2)
      .rotateY(yaw)
      .translate(x, y, z)
    parts.push(g)
  }
  log(2.41, 0.13, 0, 0.48, -0.17, -0.05, -0.03)
  log(2.57, 0.114, 0, 0.48, 0.22, 0.02, 0.04)
  log(1.86, 0.135, -0.26, 0.63, -0.03, 0.095, 0.1)
  log(1.35, 0.088, 0.43, 0.68, 0.12, -0.24, -0.04)
  for (let i = 0; i < 80; i++) {
    const coal = new T.IcosahedronGeometry(0.04 + random() * 0.06, !mobile && tier ? 1 : 0)
    coal.scale(1.5, 0.6, 0.84).rotateY(random() * 3.14)
    coal.translate(2.55 * (random() - 0.5), 0.349, 0.59 * (random() - 0.23))
    parts.push(coal)
  }
  const geometry = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))
  const p = positionGeometry
  const grain = noise(p.mul(vec3(6, 40, 29)))
  const crust = noise(p.mul(vec3(13, 18, 21)).add(grain.mul(0.8)))
  const char = noise(p.mul(vec3(29, 144, 122)).add(crust))
  const cracks = smoothstep(0.002, 0.039, crust.add(char.mul(0.11)).abs()).oneMinus()
  const burning = noise(p.mul(4)).add(grain.mul(0.29)).sub(p.y.mul(0.94)).add(0.62)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.92, flatShading: true })
  const ash = smoothstep(0.03, 0.46, grain.add(char.mul(0.69)))
  material.colorNode = mix(vec3(0.012, 0.008, 0.007), vec3(0.24, 0.21, 0.19), ash)
  // Cooler char radiates a dull red. Only the deep fissures and fresh
  // embers are hot enough to go gold when the skier disturbs the grate.
  const coal = smoothstep(-0.05, 0.4, burning).mul(smoothstep(0.09, 0.46, crust.add(char.mul(0.22))))
  material.emissiveNode = vec3(0.79, 0.028, 0.004)
    .mul(coal)
    .add(
      vec3(1.95, 0.27, 0.015)
        .mul(cracks)
        .mul(smoothstep(-0.1, 0.34, burning)),
    )
    .mul(flicker)
  const wood = new T.Mesh(geometry, material)
  wood.position.z = -49.29
  wood.name = 'Hytta · brennende ved'
  scene.add(wood)
}

// One additive batch for hot coals, drifting sparks and halos. The last
// component of shape is the rise rate. All particles are clock driven.
function embers(scene, seconds, flicker) {
  const random = rng(429)
  const centers = [],
    shapes = [],
    colors = []
  function glow(x, y, s, w, h, r, g, b, rate = 0) {
    centers.push(x, y, -s)
    shapes.push(w, h, rate)
    colors.push(r, g, b)
  }
  glow(0, 1.16, 48.52, 5.6, 4.6, 0.115, 0.021, 0.002)
  glow(0, bulbHeight - 0.08, 23.78, 3.3, 2.8, 0.47, 0.17, 0.035)
  for (const side of [-1, 1]) {
    glow(side * 8.5, 3.6, 17.18, 5.6, 6.4, 0.21, 0.07, 0.009)
  }
  for (let i = 0; i < 46; i++) {
    const x = (random() - 0.5) * 2.5
    glow(
      x,
      0.35 + random() * 0.07,
      48.85 + random() * 0.44,
      0.09 + random() * 0.18,
      0.07 + random() * 0.1,
      1.2,
      0.02 + random() * 0.13,
      0.005,
    )
    if (i < 28) glow(x, 0.51, 48.71 + random() * 0.45, 0.037, 0.095, 4.8, 1.23, 0.09, 0.52 + random() * 0.75)
  }
  const data = (values) => new T.InstancedBufferAttribute(new Float32Array(values), 3)
  const geometry = billboardGeometry({
    particleCenter: data(centers),
    shape: data(shapes),
    tint: data(colors),
  })
  const shape = attribute('shape', 'vec3')
  const radiance = varying(vec3(), 'emberRadiance')
  const material = new T.NodeMaterial()
  material.transparent = true
  material.blending = T.AdditiveBlending
  material.depthWrite = false
  material.vertexNode = Fn(() => {
    const age = seconds.mul(shape.z).add(particleCenter.x.mul(11)).fract().mul(shape.z.sign())
    const drift = sin(seconds.mul(6).add(particleCenter.x.mul(17)))
      .mul(age)
      .mul(0.18)
    const rise = vec3(drift, age.mul(2.1), age.mul(0.28))
    const view = modelViewMatrix.mul(vec4(particleCenter.add(rise), 1))
    const fade = smoothstep(0.4, 1.85, view.z.negate()).mul(smoothstep(0.5, 1, age).oneMinus())
    const glow = mix(float(1), flicker, smoothstep(40, 45, particleCenter.z.negate()))
    radiance.assign(attribute('tint', 'vec3').mul(fade).mul(glow))
    return cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(shape.xy), 0, 0)))
  })()
  material.fragmentNode = vec4(radiance, softDisc().pow(2))
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Hytta · glør og lampeskinn'
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  scene.add(mesh)
}

// On a direct hit, a brief puff of air lifts char and incandescent flakes
// out of the grate. Derive every trajectory from impact age for replay.
function hearthBurst({ scene, reduced, mobile }) {
  if (reduced) return () => 0
  const random = rng(103)
  const flakes = Array.from({ length: mobile ? 42 : 80 }, () => ({
    x: random() * 2 - 1,
    y: random() * 0.35 + 0.38,
    vx: random() * 4.8 - 2.4,
    vy: 1.7 + random() * 5.8,
    vz: 1.4 + random() * 2.8,
    delay: random() * 0.17,
    size: 0.006 + random() * 0.012,
  }))
  const batch = new T.InstancedMesh(new T.IcosahedronGeometry(), new T.MeshBasicMaterial(), flakes.length)
  batch.name = 'Hytta · aske'
  batch.frustumCulled = false
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const pose = new T.Object3D()
  const spark = new T.Color(6, 1.52, 0.13),
    ash = new T.Color(0.31, 0.21, 0.16)
  for (let i = 0; i < flakes.length; i++) batch.setColorAt(i, i % 3 ? spark : ash)
  scene.add(batch)
  let prepared = false
  return (r) => {
    // Compile the instanced ash in the real camera's first render pass.
    // Submit one offscreen flake, skipping the reflection probe at s=32.
    if (!prepared && r.s === START) {
      prepared = true
      batch.visible = true
      batch.count = 1
      batch.setMatrixAt(0, pose.matrix.makeTranslation(0, -100, 0))
      batch.instanceMatrix.needsUpdate = true
      return 0
    }
    const age = (r.tick - r.hearthAt) / HZ
    const proximity = r.chimneyAt ? 1 : 1 - T.MathUtils.smoothstep(Math.abs(r.x), 1.3, 2.5)
    batch.visible = !!r.hearthAt && age >= 0 && age < 1.52 && proximity > 0
    if (!batch.visible) return 0
    batch.count = flakes.length
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i]
      const t = Math.max(0, age - f.delay)
      const drift = (1 - Math.exp(-1.4 * t)) / 1.4
      const y = f.y + t * (f.vy - 5.1 * t)
      const k = y > 0 && t > 0 ? proximity * f.size * (1 - T.MathUtils.smoothstep(t, 0.5, 1.32)) : 0
      pose.position.set(f.x + drift * f.vx, y, -48.83 + drift * f.vz)
      pose.rotation.set(9 * t + i, 5 * t, 6 * t)
      pose.scale.set(k, k * 1.6, k * 0.27)
      pose.updateMatrix()
      batch.setMatrixAt(i, pose.matrix)
    }
    batch.instanceMatrix.needsUpdate = true
    return proximity * Math.min(1, age * 10) * Math.exp(-3.7 * age)
  }
}

// Keep the shadow map aligned to whole texels in the light's view as the
// skier moves. This preserves the edges of tableware and small flying parts.
function keyLight({ scene, mobile, tier, rider }) {
  const sun = new T.DirectionalLight()
  sun.castShadow = true
  const size = mobile || !tier ? 1024 : 2048
  // At macro distance the 33 mm deck needs several shadow texels.
  // Follow the rider with a tighter projection at the same map size.
  const span = 6
  const texel = (2 * span) / size
  sun.shadow.mapSize.setScalar(size)
  Object.assign(sun.shadow.camera, { left: -span, right: span, bottom: -span, top: span, near: 1, far: 72 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = texel * 0.85
  sun.shadow.bias = -0.00003
  applySolarPenumbra(sun, { tier, occluderDistance: 0.9 })
  const direction = new T.Vector3(-1, 0.86, -0.5).normalize()
  const right = new T.Vector3().crossVectors(sun.up, direction).normalize()
  const up = new T.Vector3().crossVectors(direction, right)
  const target = sun.target.position
  function snap(axis) {
    const d = target.dot(axis)
    target.addScaledVector(axis, Math.round(d / texel) * texel - d)
  }
  const hemi = new T.HemisphereLight()
  scene.add(sun, sun.target, hemi)
  const dusk = new T.Color(0xffd9cb),
    amber = new T.Color(0xffe6cc)
  const sky = new T.Color(0x96baff),
    ceiling = new T.Color(0xc0d7ff)
  const snow = new T.Color(0xb3caff),
    timber = new T.Color(0xffb279)
  return (r, roof) => {
    if (roof) target.copy(rider.position)
    else target.set(r.x, r.y, -r.s - 1.25)
    snap(right)
    snap(up)
    sun.position.copy(target).addScaledVector(direction, 36)
    if (roof) {
      sun.color.set(0xd4e5ff)
      sun.intensity = 1.85
      hemi.color.set(0xadcfff)
      hemi.groundColor.copy(snow)
      hemi.intensity = 1.95
      return
    }
    const inside = T.MathUtils.smoothstep(r.s, 13, 23)
    sun.color.lerpColors(dusk, amber, inside)
    sun.intensity = 1.54 + 0.56 * inside
    hemi.color.lerpColors(sky, ceiling, inside)
    hemi.groundColor.lerpColors(snow, timber, inside)
    hemi.intensity = 1.8 - 0.97 * inside
  }
}

// The diffuse contact patch hugs the curved lip even when the ski turns.
function skiContact({ scene, rider }) {
  const material = new T.MeshBasicNodeMaterial({ color: 0x170f21, transparent: true, depthWrite: false })
  const opacity = uniform(0)
  material.opacityNode = softDisc().mul(opacity)
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1, 1, 6).rotateX(-Math.PI / 2), material)
  mesh.name = 'Hytta · skiskygge'
  const positions = mesh.geometry.attributes.position.setUsage(T.DynamicDrawUsage)
  // When the toy tumbles, project two separate contact patches onto the
  // floor. The binding and torso no longer share the same centre or yaw.
  const torsoOpacity = uniform(0)
  const shade = new T.MeshBasicNodeMaterial({ color: 0x100717, transparent: true, depthWrite: false })
  shade.opacityNode = softDisc().mul(torsoOpacity)
  const body = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade)
  body.name = 'Hytta · kroppsskygge'
  const axis = new T.Vector3()
  const deck = new T.Vector3()
  let flat = true
  scene.add(mesh, body)
  return (r, roof) => {
    const snow = r.s < LIP
    mesh.visible = body.visible = false
    if (roof || (!snow && r.s < 18)) return
    axis.set(0, 0, 1).applyQuaternion(rider.quaternion)
    deck
      .copy(rider.children[0].position)
      .multiply(rider.scale)
      .applyQuaternion(rider.quaternion)
      .add(rider.position)
      .addScaledVector(axis, (SKI_TAIL - SKI_TIP) / 2)
    // The woven rugs sit 3 mm above the floorboards.
    let y = snow ? ground(-deck.z, deck.x) : 0.003
    let weight = snow ? 1 - T.MathUtils.smoothstep(r.s, LIP - SKI_LENGTH, LIP) : 1
    // Only fade at an exposed edge. Intact bays share a continuous top.
    if (!snow) {
      for (let i = 0; i < TABLE.length; i++) {
        const bay = TABLE[i]
        if (r.broken[bay.id] || deck.y < bay.y + bay.h - SKI_HALF_WIDTH) continue
        const along = -deck.z - bay.s
        let margin = bay.w / 2 - Math.abs(deck.x - bay.x)
        if (margin <= 0 || Math.abs(along) > bay.d / 2) continue
        const adjacent = TABLE[i + Math.sign(along)]
        if (!adjacent || r.broken[adjacent.id]) margin = Math.min(margin, bay.d / 2 - Math.abs(along))
        y = bay.y + bay.h
        weight = T.MathUtils.smoothstep(margin, 0, SKI_LENGTH * 0.65)
        break
      }
    }
    const contact = Math.max(0, deck.y - y)
    const spread = Math.min(contact, SKI_LENGTH) * 0.75
    opacity.value = (0.57 * weight) / (1 + contact / (SKI_HALF_WIDTH * 1.75)) ** 2
    mesh.visible = opacity.value > 0.012
    mesh.position.set(deck.x, y + (snow ? 0.002 : 0.0005), deck.z)
    mesh.rotation.y = Math.atan2(axis.x, axis.z)
    const width = SKI_HALF_WIDTH * 4.5
    mesh.scale.set(width + spread, 1, width + SKI_LENGTH * Math.hypot(axis.x, axis.z) + spread)
    if (!snow) {
      axis.set(0, 1, 0).applyQuaternion(rider.quaternion)
      body.position.set(rider.position.x, y + 0.0005, rider.position.z)
      body.rotation.y = Math.atan2(axis.x, axis.z)
      body.scale.set(width, 1, width + BODY_HEIGHT * Math.hypot(axis.x, axis.z))
      torsoOpacity.value =
        0.77 * weight * (1 - T.MathUtils.smoothstep(rider.position.y - y, 0.012, BODY_HEIGHT))
      body.visible = torsoOpacity.value > 0.012
    }
    if (!mesh.visible || (!snow && flat)) return
    flat = !snow
    const sinYaw = Math.sin(mesh.rotation.y),
      cosYaw = Math.cos(mesh.rotation.y)
    for (let i = 0; i < positions.count; i++) {
      const dx = positions.getX(i) * mesh.scale.x
      const dz = positions.getZ(i) * mesh.scale.z
      const s = -deck.z + dx * sinYaw - dz * cosYaw
      const x = deck.x + dx * cosYaw + dz * sinYaw
      positions.setY(i, snow ? ground(s, x) - y : 0)
    }
    positions.needsUpdate = true
  }
}

export function lighting(ctx) {
  const { scene, reduced } = ctx
  const key = keyLight(ctx)
  const contact = skiContact(ctx)
  const seconds = uniform(0)
  const flicker = uniform(1),
    gust = uniform(0)
  const noise = noiseField()
  const firelight = uniform(new T.Vector2(1, 1))
  ctx.firelight = firelight
  const burst = hearthBurst(ctx)
  flames(ctx, seconds, noise, gust)
  firewood(ctx, noise, flicker)
  embers(scene, seconds, flicker)
  const pendant = new T.PointLight(0xffc285, 39, 10)
  pendant.position.set(0, bulbHeight - 0.17, -24)
  const chandelier = OBJECTS.find((o) => o.kind === 'chandelier')
  const candles = new T.PointLight(0xffbf70, 26, 10)
  candles.position.set(chandelier.x, chandelier.y + 0.48, -chandelier.s)
  const coal = new T.Color(0xff8429),
    flare = new T.Color(0xffc076)
  const fire = new T.PointLight(coal, 17, 8)
  scene.add(pendant, candles, fire)
  return (r, time) => {
    const roof = r.chimneyAt > 0 && ctx.camera.position.y > 9
    key(r, roof)
    contact(r, roof)
    ctx.updateRoomLight?.(r.broken)
    candles.intensity = r.broken[chandelier.id] ? 0 : 26
    seconds.value = reduced ? time * 0.3 : time
    gust.value = burst(r)
    const lobes = sampleFirelight(firelight.value, time, gust.value, reduced)
    flicker.value = (lobes.x + lobes.y) * 0.5
    // Reuse the fire light outside. Heat spills over the lip as the
    // chimney erupts, then gives way to the colder sky and snow bounce.
    if (roof) {
      const age = (r.tick - r.chimneyAt) / HZ - ERUPT
      const heat = reduced ? 0 : T.MathUtils.smoothstep(age, -0.13, 0.04) * Math.exp(-Math.max(age, 0) * 5)
      chimneyPosition(ERUPT, fire.position)
      fire.position.y += 0.28
      fire.position.z += 0.46
      fire.color.lerpColors(coal, flare, heat)
      fire.intensity = 0.32 + 4.8 * heat
      return
    }
    // Pull the light into the grate as the toy reaches it. Backlight the
    // red shell instead of passing a point light through the rider.
    const close = T.MathUtils.smoothstep(r.s, 45.6, 48.2)
    const sway = (lobes.y - lobes.x) * 0.5
    fire.color.lerpColors(coal, flare, T.MathUtils.clamp(0.14 + 0.57 * (flicker.value - 1), 0, 1))
    fire.position.x = sway + 0.76 * close
    fire.position.y = 1.08 + 0.28 * (flicker.value - 1) - 0.17 * close
    fire.position.z = -48.16 - 1.32 * close
    fire.intensity = (17 - 9 * close) * flicker.value
  }
}
