import * as T from 'three/webgpu'
import { createRenderHost } from '../core/render-host.js'
import { assets } from '../core/assets.js'
import { blocks as b, bridges, deliveryRadius } from './rounds.js'
import { makeSky } from '../sky.js'
import { skyPreset } from '../graphics.js'
import { createJumper } from '../jumper.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { calderaReady } from '../gpu/caldera.js'
import { towPose } from './tow.js'
import { villageSnow } from './village-snow.js'
import { parcel, envelope } from './parcel.js'

export async function createView(canvas, area) {
  const mobile = innerWidth < 760
  const [host, scenery, props] = await Promise.all([
    createRenderHost(canvas, { mobile, tier: 1, antialias: true }),
    assets.model('/fjordrush.glb'),
    assets.model('/krasj.glb'),
    calderaReady('cedar', 'snow', 'basalt'),
  ])
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(45, 1, 0.2, 175)
  host.viewport(camera)
  const preset = skyPreset(['sol', 'morgen', 'blaatime'][area])
  const direction = new T.Vector3(-0.59, 0.83, -0.52)
  const { uniforms } = makeSky(host.renderer, { preset, direction })
  uniforms.toySky.capture()
  const sun = new T.DirectionalLight(preset.light, area === 2 ? 1.85 : preset.power * 0.76)
  host.renderer.shadowMap.enabled = true
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 170 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.028
  sun.shadow.bias = -0.00025
  scene.add(sun, sun.target, new T.HemisphereLight(preset.ambient, preset.bounce, preset.fill + 0.32))
  scene.fog = new T.FogExp2(preset.haze, 0.004)
  const animate = villageSnow(scene, area, scenery.scene, mobile)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const rider = new T.Group()
  scene.add(rider)
  const skier = createJumper(uniforms, { obstacles: [] })
  const { model, color, outfit } = playableWardrobe()
  skier.setType(model, outfit)
  skier.setColor(color)
  skier.root.scale.setScalar(1.8)
  rider.add(skier.root)
  const sled = new T.Group()
  const wood = new T.MeshStandardMaterial({ vertexColors: true })
  for (const name of ['sled_planks', 'sled_runners']) {
    const part = new T.Mesh(props.scene.getObjectByName(name).geometry, wood)
    part.castShadow = part.receiveShadow = true
    sled.add(part)
  }
  sled.scale.setScalar(1.7)
  scene.add(sled)
  const pose = towPose()
  function surface(z) {
    return area === 1 ? 0.21 * (1 - T.MathUtils.smoothstep(Math.abs(z - 60), 9.5, 11)) : area === 2 ? 0.04 : 0
  }
  const cord = new T.MeshStandardMaterial({ color: 0x734428 })
  const strand = new T.CylinderGeometry(0.036, 0.036, 1, 6)
  const up = new T.Vector3(0, 1, 0)
  const lines = [-1, 1].map((side) => {
    const tow = new T.Mesh(strand, cord)
    scene.add(tow)
    const start = new T.Vector3(),
      end = new T.Vector3()
    return () => {
      rider.localToWorld(start.set(side * 0.32, 1.4, 0.05))
      sled.localToWorld(end.set(-side * 0.35, 0.46, 0.94))
      tow.position.lerpVectors(start, end, 0.5)
      tow.scale.y = end.sub(start).length()
      tow.quaternion.setFromUnitVectors(up, end.normalize())
    }
  })
  const cargo = parcel()
  cargo.position.set(0, 0.53, -0.12)
  cargo.scale.set(0.53, 0.64, 0.78)
  sled.add(cargo)
  const mail = envelope()
  mail.rotation.x = -Math.PI / 2
  mail.position.y = 1.32
  mail.scale.setScalar(0.46)
  cargo.add(mail)
  const ring = new T.Mesh(
    new T.RingGeometry(deliveryRadius - 0.14, deliveryRadius + 0.14, 64),
    new T.MeshStandardMaterial({ color: 0xf04319, emissive: 0x982408 }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.065
  const marks = Array.from({ length: 3 }, () => {
    const mark = new T.Group()
    const pin = mail.clone()
    pin.rotation.x = -0.89
    mark.add(ring.clone(), pin)
    scene.add(mark)
    return { mark, pin }
  })
  const map = document.createElement('canvas')
  map.width = map.height = 244
  map.className = 'townPlan'
  map.setAttribute('aria-hidden', 'true')
  document.body.append(map)
  const ctx = map.getContext('2d')
  return {
    draw(r, targets, goal, phase, time) {
      host.frame(phase)
      camera.updateProjectionMatrix()
      const hitch = pose(r)
      sun.target.position.set(r.x, 0, r.z)
      sun.position.copy(sun.target.position).addScaledVector(direction, 70)
      const seconds = phase === 'ready' ? time : r.tick / 120
      animate(reduced.matches ? 0 : seconds)
      rider.position.set(hitch.x, surface(r.z), r.z)
      rider.rotation.y = hitch.yaw
      const front = surface(hitch.rearZ - 1.6 * Math.cos(hitch.angle))
      const back = surface(hitch.rearZ + 1.6 * Math.cos(hitch.angle))
      sled.position.set(hitch.rearX, (front + back) / 2, hitch.rearZ)
      sled.rotation.set(Math.atan2(back - front, 3.2), Math.PI + hitch.angle, 0, 'YXZ')
      for (const line of lines) line()
      skier.pose(0, 0, seconds, 0, r.v * 0.054)
      cargo.visible = area === 1 ? r.count > 0 : r.count < 4
      for (const [i, { mark: m, pin }] of marks.entries()) {
        m.visible = !!targets[i]
        if (m.visible) {
          m.position.set(targets[i][0] * b, 0, targets[i][1] * b)
          // The skier can enter from any of the four roads. Move the
          // envelope to the far corner of the ring before braking begins.
          const distance = Math.hypot(m.position.x - r.x, m.position.z - r.z)
          const near = 1 - T.MathUtils.smoothstep(distance, deliveryRadius + 1, deliveryRadius + 5)
          const bob = reduced.matches ? 0 : 0.3 * Math.sin(time * 3)
          pin.position.set(3.5 * near, 4.6 + 0.55 * near + bob, 0)
          pin.scale.setScalar(1.22 - 0.5 * near)
        }
      }
      const scale = camera.aspect < 0.76 ? 1.25 : 1
      camera.position.set(r.x, 35 * scale, r.z + 26 * scale)
      camera.lookAt(r.x, 0, r.z)
      host.renderer.render(scene, camera)
      map.hidden = phase !== 'run'
      if (map.hidden) return
      ctx.fillStyle = '#113450'
      ctx.fillRect(0, 0, 244, 244)
      ctx.lineWidth = 5
      ctx.strokeStyle = area === 2 ? '#77d5ff' : '#96c1d4'
      ctx.beginPath()
      for (let i = 22; i <= 222; i += 40) {
        ctx.moveTo(i, 22)
        ctx.lineTo(i, 222)
        ctx.moveTo(22, i)
        ctx.lineTo(222, i)
      }
      ctx.stroke()
      if (area === 1) {
        ctx.fillStyle = '#167eb1'
        ctx.fillRect(0, 109, 244, 26)
        ctx.fillStyle = '#e7c3a0'
        for (const col of bridges) ctx.fillRect(22 + 40 * col - 4, 106, 8, 32)
      }
      for (const p of targets) {
        ctx.fillStyle = p === goal.p ? '#ffda61' : '#ffeac4'
        ctx.fillRect(12 + 40 * p[0], 12 + 40 * p[1], 20, 20)
      }
      ctx.fillStyle = r.flash ? '#4ada95' : '#ef3d2b'
      ctx.strokeStyle = '#fff'
      ctx.beginPath()
      ctx.arc(22 + (40 * r.x) / b, 22 + (40 * r.z) / b, 11, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    },
  }
}
