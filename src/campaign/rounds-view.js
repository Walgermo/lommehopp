import * as T from 'three/webgpu'
import { createRenderHost } from '../core/render-host.js'
import { assets } from '../core/assets.js'
import { blocks as b } from './rounds.js'

const colours = [0xb94435, 0xd38a34, 0x427783, 0x883831, 0x395678]
const white = 0xfffdf6
export async function createView(canvas) {
  const [host, model] = await Promise.all([
    createRenderHost(canvas, { mobile: innerWidth < 800, antialias: true }),
    assets.model('/hopper.glb'),
  ])
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(45, 1, 0.2, 175)
  host.viewport(camera)
  const sun = new T.DirectionalLight(0xffdfad, 2.5)
  sun.position.set(-6, 11, -5)
  const sky = new T.HemisphereLight(0xe3eeff, 0xb7d5f0, 2.1)
  scene.add(sun, sky)
  scene.background = new T.Color(0xb9d8ea)
  scene.fog = new T.FogExp2(0xc1dcf0, 0.006)
  const cube = new T.BoxGeometry(),
    pine = new T.ConeGeometry(0.5, 1, 8),
    oval = new T.SphereGeometry(0.5, 10, 6)
  const paint = new T.MeshStandardMaterial({ roughness: 0.76 })
  const staticGroup = new T.Group()
  scene.add(staticGroup)
  const tmp = new T.Object3D()
  function town(section) {
    for (const m of staticGroup.children) m.dispose()
    staticGroup.clear()
    const batches = new Map()
    function add(x, y, z, w, h, l, c, angle = 0, geometry = cube) {
      if (!batches.has(geometry)) batches.set(geometry, [])
      tmp.position.set(x, y, z)
      tmp.scale.set(w, h, l)
      tmp.rotation.z = angle
      tmp.updateMatrix()
      batches.get(geometry).push([tmp.matrix.clone(), new T.Color(c)])
    }
    const river = section === 1
    const ice = section === 2
    sun.intensity = ice ? 1.6 : 2.55
    sky.color.set(ice ? 0x9ab1e1 : 0xe3eeff)
    add(60, -1.1, 60, 350, 2, 350, 0xf1f8ff)
    for (let i = 0; i <= 5; i++) {
      for (const d of [-1, 1]) {
        add(b * i + 3.2 * d, 0.04, 60, 0.25, 0.08, 126, white)
        add(60, 0.04, b * i + 3.2 * d, 126, 0.08, 0.25, white)
      }
      add(b * i, 0, 60, 6.3, 0.05, 126, ice ? 0x95c6dc : 0xc7dce8)
      add(60, -0.04, b * i, 126, 0.05, 6.3, ice ? 0x95c6dc : 0xc7dce8)
    }
    if (river) {
      add(60, 0.09, 60, 360, 0.1, 16, 0x3589a7)
      for (let i = 0; i < 125; i++)
        add(((i * 71) % 190) - 32, 0.145, 53 + ((i * 29) % 15), 1 + (i % 4), 0.01, 0.12, 0xaee1ee)
      for (const x of [24, 96]) {
        for (let n = 0; n < 23; n++) add(x, 0.16, 51.2 + n * 0.8, 6, 0.19, 0.76, 0xb4835c)
        for (const d of [-1, 1]) add(x + 3 * d, 0.52, 60, 0.4, 1, 18.6, 0x83372b)
      }
    }
    let seed = 27 + section
    function fir(x, z, h) {
      add(x + 1.2, 0.006, z + 0.7, h * 0.84, 0.06, h * 0.59, 0x88aabd, 0, oval)
      add(x, 0.6, z, 0.42, 1.4, 0.42, 0x5c3927)
      for (let k = 0; k < 3; k++) {
        add(
          x,
          h * (0.34 + 0.21 * k),
          z,
          h * (0.61 - k * 0.1),
          h * 0.55,
          h * (0.61 - k * 0.1),
          0x175053,
          0,
          pine,
        )
        add(x, h * (0.42 + 0.21 * k), z, h * (0.54 - k * 0.1), h * 0.48, h * (0.54 - k * 0.1), white, 0, pine)
      }
    }
    for (let i = -1; i < 6; i++)
      for (let j = -1; j < 6; j++) {
        if (river && j === 2) continue
        const x = (i + 0.5) * b,
          z = (j + 0.5) * b
        seed = (seed * 97) % 211
        const c = colours[seed % 5],
          h = 3.7 + (seed % 3)
        add(x + 2, 0.015, z + 1.5, 12, 0.08, 11, 0x9db8ca)
        add(x, h * 0.5, z, 9, h, 9, c)
        add(x, h, z, 6.5, 6.5, 9, c, Math.PI / 4)
        for (const d of [-1, 1]) {
          add(x + d * 2.55, h + 1.95, z, 7.42, 0.62, 10.4, white, (-d * Math.PI) / 4)
          add(x + d * 2.4, 2.1, z + 4.52, 1.8, 1.85, 0.18, 0xffcc60)
          add(x + d * 2.4, 2.1, z + 4.65, 0.13, 1.85, 0.1, white)
          add(x + d * 2.4, 2.1, z + 4.65, 1.9, 0.14, 0.12, white)
          add(x + d * 4.49, 2, z, 0.22, 1.7, 2.8, 0xffd978)
          add(x + d * 4.46, h / 2, z + 4.5, 0.21, h, 0.23, white)
          fir(x + d * 6.35, z - 4 + d, 4 + (seed % 4))
          add(x + d * 5, 0.06, z + 7, 5, 1, 1.8, white, 0, oval)
        }
        add(x, 1.4, z + 4.6, 1.65, 2.8, 0.2, 0x34435a)
        add(x + 2, h + 2.7, z - 1, 1.1, 4, 1, 0x994332)
        add(x + 2, h + 4.7, z - 1, 1.4, 0.36, 1.3, white)
        if (seed % 2) fir(x + 6, z + 5, 5)
      }
    for (const [geo, items] of batches) {
      const mesh = new T.InstancedMesh(geo, paint, items.length)
      items.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, c)
      })
      staticGroup.add(mesh)
    }
  }
  const rider = new T.Group()
  scene.add(rider)
  const skier = model.scene.clone()
  skier.scale.setScalar(2.05)
  rider.add(skier)
  function prop(parent, x, y, z, w, h, l, color, geo = cube) {
    const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color }))
    m.position.set(x, y, z)
    m.scale.set(w, h, l)
    parent.add(m)
    return m
  }
  prop(rider, 0.35, -0.05, 0.9, 2, 0.11, 5, 0x7193ae, oval)
  prop(rider, 0, 0.25, 2.1, 1.4, 0.3, 2.1, 0x883929)
  for (const x of [-0.54, 0.54]) prop(rider, x, 0.08, 2.1, 0.15, 0.24, 2.45, 0x324359)
  const cargo = prop(rider, 0, 0.86, 2.24, 1.42, 1.08, 1.38, 0xea432c)
  prop(cargo, 0, 0, 0, 0.17, 1.05, 1.05, 0xffd345)
  prop(cargo, 0, 0, 0, 1.05, 1.05, 0.15, 0xffd345)
  const marks = Array.from({ length: 3 }, () => {
    const mark = new T.Group()
    scene.add(mark)
    prop(mark, 0, 0.16, 0, 1, 1, 1, 0xe84124, new T.TorusGeometry(4.5, 0.22, 8, 48)).rotation.x = Math.PI / 2
    const pin = prop(mark, 0, 4, 0, 3, 2, 0.45, 0xffcd36)
    pin.rotation.x = -0.8
    for (const d of [-1, 1]) prop(pin, d * 0.225, 0, 0.54, 0.55, 0.08, 0.1, 0x993419).rotation.z = d * 0.66
    return mark
  })
  const map = document.createElement('canvas')
  map.width = map.height = 244
  map.className = 'townPlan'
  map.setAttribute('aria-hidden', 'true')
  document.body.append(map)
  const ctx = map.getContext('2d')
  let area = -1
  return {
    reset(r) {
      if (area !== r.section) {
        area = r.section
        town(area)
      }
    },
    draw(r, targets, goal, phase, time) {
      host.frame(phase)
      camera.updateProjectionMatrix()
      const y = area === 1 && Math.abs(r.z - 60) < 9 ? 0.36 : 0.13
      rider.position.set(r.x, y, r.z)
      rider.rotation.y = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][r.dir]
      skier.rotation.x = -r.v * 0.038
      cargo.visible = area === 1 ? r.count > 0 : r.count < 4
      for (const [i, m] of marks.entries()) {
        m.visible = !!targets[i]
        if (m.visible) {
          m.position.set(targets[i][0] * b, 0, targets[i][1] * b)
          m.children[1].position.y = 4.6 + 0.3 * Math.sin(time * 3)
        }
      }
      const scale = camera.aspect < 0.76 ? 1.25 : 1
      camera.position.set(r.x, 38 * scale, r.z + 22 * scale)
      camera.lookAt(r.x, 0, r.z)
      host.renderer.render(scene, camera)
      map.hidden = phase !== 'run'
      if (map.hidden) return
      ctx.fillStyle = '#113450'
      ctx.fillRect(0, 0, 244, 244)
      ctx.lineWidth = 5
      ctx.strokeStyle = '#96c1d4'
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
        ctx.fillRect(0, 113, 244, 18)
        ctx.fillStyle = '#e7c3a0'
        for (const x of [62, 182]) ctx.fillRect(x - 4, 110, 8, 24)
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
