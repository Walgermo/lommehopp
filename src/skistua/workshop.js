import * as T from 'three/webgpu'
import { applyRendererPicture } from '../gpu/picture.js'
import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  texture,
  uv,
  mix,
  abs,
  min,
  max,
  sin,
  cos,
  exp,
  length,
  smoothstep,
  fract,
  floor,
  dot,
  clamp,
  select,
} from 'three/tsl'
import { createRenderHost } from '../core/render-host.js'
import { applySolarPenumbra, balanceSunSky } from '../gpu/architectural-light.js'
import { assets } from '../core/assets.js'

// Match the shift-free Blender camera, including its landscape sensor fit.
const aspect = 2760 / 1227,
  fov = (2 * Math.atan(18 / 34.7 / aspect) * 180) / Math.PI
const pi = Math.PI
const stageZ = 0.271

function surface(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d'),
    map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return { ctx, map }
}
function material(color, roughness, metalness) {
  return new T.MeshStandardNodeMaterial({ color, roughness, metalness })
}
function place(parent, geometry, mat, x, y, z) {
  const obj = new T.Mesh(geometry, mat)
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}
function lathe(parent, profile, mat) {
  const points = profile.map(([r, y]) => new T.Vector2(r, y))
  return place(parent, new T.LatheGeometry(points, 96), mat, 0, 0, 0)
}
function brassPlate(scene, root) {
  const brass = material(0xe5a24a, 0.34, 0.79),
    rim = material(0x24303b, 0.3, 0.58)
  const { ctx: c, map } = surface(1024, 1024)
  c.fillStyle = '#263442'
  c.fillRect(0, 0, 1024, 1024)
  let n = 9982
  for (let i = 0; i < 45000; i++) {
    n = (n * 16807) % 2147483647
    c.fillStyle = i % 2 ? '#02051136' : '#cbc4ae15'
    c.fillRect(n % 1024, (n >> 11) % 1024, 1.8, 1)
  }
  c.translate(512, 512)
  c.strokeStyle = '#e1b369'
  c.lineWidth = 2
  c.beginPath()
  c.arc(0, 0, 488, 0, pi * 2)
  c.stroke()
  for (let i = 0; i < 120; i++) {
    c.fillStyle = i % 5 ? '#ae9472' : '#fbc977'
    c.fillRect(-1, 493, 2, i % 5 ? 6 : 13)
    c.rotate(pi / 60)
  }
  map.anisotropy = 4
  const plate = place(
    root,
    new T.CircleGeometry(0.262, 144),
    new T.MeshStandardMaterial({ map, roughness: 0.73, metalness: 0.15 }),
    0,
    0.03294,
    0,
  )
  plate.rotation.x = -pi / 2
  plate.receiveShadow = true
  lathe(
    scene,
    [
      [0.261, 0.021],
      [0.266, 0.025],
      [0.266, 0.028],
      [0.263, 0.032],
      [0.261, 0.0326],
    ],
    brass,
  )
  // Fixed tilted bezel sits in front of the revolving dial, clear of both ski tips.
  const frame = new T.Group()
  frame.position.set(0, 0.019, stageZ)
  frame.rotation.x = 1.03
  scene.add(frame)
  const base = lathe(
    frame,
    [
      [0.03, -0.029],
      [0.036, -0.012],
      [0.036, -0.003],
      [0.034, 0],
      [0, 0],
    ],
    rim,
  )
  base.castShadow = true
  lathe(
    frame,
    [
      [0.034, -0.004],
      [0.035, -0.003],
      [0.035, 0],
      [0.033, 0.002],
      [0.03, 0.002],
      [0.028, 0],
      [0.028, -0.003],
    ],
    brass,
  )
  const key = new T.Group()
  frame.add(key)
  const button = material(0xc72d0d, 0.25, 0.32)
  lathe(
    key,
    [
      [0.026, -0.007],
      [0.026, 0.002],
      [0.025, 0.004],
      [0.023, 0.005],
      [0, 0.005],
    ],
    button,
  )
  const ink = new T.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false })
  const bars = [-0.006, 0.006].map((x) =>
    place(key, new T.BoxGeometry(0.005, 0.001, 0.02), ink, x, 0.0054, 0),
  )
  const play = new T.Shape()
  play.moveTo(-0.007, -0.011)
  play.lineTo(0.012, 0)
  play.lineTo(-0.007, 0.011)
  const triangle = place(key, new T.ShapeGeometry(play), ink, 0, 0.0055, 0)
  triangle.rotation.x = -pi / 2
  const led = place(
    frame,
    new T.SphereGeometry(0.0022, 12, 8),
    new T.MeshBasicMaterial({ color: 0xffc45b, toneMapped: false }),
    0,
    0.002,
    -0.031,
  )
  const contact = surface(128, 128)
  const shadow = contact.ctx.createRadialGradient(64, 64, 2, 64, 64, 64)
  shadow.addColorStop(0, '#160700d0')
  shadow.addColorStop(1, '#16070000')
  contact.ctx.fillStyle = shadow
  contact.ctx.fillRect(0, 0, 128, 128)
  const foot = place(
    scene,
    new T.PlaneGeometry(0.139, 0.11),
    new T.MeshBasicMaterial({ map: contact.map, transparent: true, depthWrite: false }),
    0,
    -0.026,
    0.235,
  )
  foot.rotation.x = -0.26
  return {
    frame,
    update(spin, pressed, dt) {
      key.position.y = T.MathUtils.damp(key.position.y, pressed ? -0.0045 : 0.001, 40, dt)
      bars.forEach((b) => (b.visible = spin))
      triangle.visible = !spin
      button.color.set(spin ? 0xd83412 : 0x146755)
      led.material.color.set(spin ? 0xffcc61 : 0x8df3c5)
    },
  }
}
async function atmosphere(scene, time, light, canvas) {
  const layer = async (name) => {
    const t = await assets.texture(canvas.dataset[name], { priority: 'high' })
    t.colorSpace = T.SRGBColorSpace
    return t
  }
  // Don't show floating bulbs and coffee while the lodge is still decoding.
  const [warmTex, coolTex] = await Promise.all([layer('warm'), layer('cool')])
  const timeU = uniform(0)
  const lightU = uniform(1)
  const scale = uniform(new T.Vector2(1, 1))
  const shift = uniform(new T.Vector2())
  // Keep shared { value } objects in sync for the workshop animation loop.
  const syncTime = () => {
    timeU.value = time.value
  }
  const syncLight = () => {
    lightU.value = light.value
  }
  Object.defineProperty(time, 'value', {
    get: () => timeU.value,
    set: (v) => {
      timeU.value = v
    },
    configurable: true,
  })
  Object.defineProperty(light, 'value', {
    get: () => lightU.value,
    set: (v) => {
      lightU.value = v
    },
    configurable: true,
  })
  void syncTime
  void syncLight

  const warmMap = texture(warmTex)
  const coolMap = texture(coolTex)
  const hash2 = Fn(([p]) => {
    const q = fract(p.xyx.mul(vec3(0.1031, 0.11369, 0.13787))).toVar()
    q.addAssign(dot(q, q.yzx.add(19.19)))
    return fract(q.x.add(q.y).mul(q.z))
  })
  const flakes = Fn(([pIn, density, speed]) => {
    const p = pIn.toVar()
    p.y.addAssign(speed.mul(timeU))
    p.x.addAssign(float(0.02).mul(sin(timeU.mul(0.51).add(p.y.mul(4)))).add(speed.mul(0.17).mul(timeU)))
    const g = p.mul(density)
    const cell = floor(g)
    const seed = hash2(cell)
    const f = fract(g).sub(vec2(float(0.18).add(float(0.64).mul(seed)), float(0.2).add(float(0.6).mul(hash2(cell.add(16)))))).toVar()
    f.x.addAssign(float(0.095).mul(sin(timeU.mul(0.64).add(float(25).mul(seed)))))
    return float(1)
      .sub(smoothstep(0.005, float(0.046).add(float(0.065).mul(seed)), length(f)))
      .mul(float(0.21).add(float(0.64).mul(seed)))
  })

  const wallMat = new T.NodeMaterial()
  wallMat.depthTest = false
  wallMat.depthWrite = false
  wallMat.vertexNode = Fn(() => vec4(uv().mul(2).sub(1), 0, 1))()
  wallMat.fragmentNode = Fn(() => {
    const v = uv()
    const sampleUV = v.sub(shift).mul(scale).add(0.5)
    const col = mix(coolMap.sample(sampleUV).rgb, warmMap.sample(sampleUV).rgb, lightU).toVar()
    const p = vec2(sampleUV.x, float(1).sub(sampleUV.y)).mul(vec2(2760, 1227))
    // gap: exact glass frame + bulb cord mask — approximate window snow band
    const inWindow = p.y.lessThan(455).and(p.x.greaterThan(440)).and(p.x.lessThan(1520))
    const w = p.mul(vec2(0.001, -0.001))
    const snow = flakes(w, float(22), float(0.042))
      .mul(0.55)
      .add(flakes(w.add(2), float(14), float(0.066)).mul(0.73))
      .add(flakes(w.add(3), float(8), float(0.105)).mul(0.86))
    col.assign(mix(col, vec3(0.89, 0.95, 1), float(0.55).mul(min(snow, 0.95)).mul(select(inWindow, float(1), float(0)))))
    // Approximate garland glow along the upper cord strip
    const garlandBand = float(1).sub(smoothstep(60, 280, p.y))
    const bulbGlow = float(0.81)
      .add(float(0.13).mul(sin(timeU.mul(1.38).add(p.x.mul(0.01)))))
      .mul(float(0.36).add(float(0.64).mul(lightU)))
    col.addAssign(vec3(1, 0.4, 0.092).mul(bulbGlow).mul(0.22).mul(garlandBand))
    // Coffee cup approx
    const q = p.sub(vec2(890, 603)).toVar()
    q.y.addAssign(q.x.mul(0.038))
    q.divAssign(vec2(78, 17.5))
    const cup = float(1).sub(smoothstep(0.91, 1.04, length(q)))
    const brew = mix(vec3(0.018, 0.005, 0.002), vec3(0.085, 0.023, 0.006), float(0.5).add(float(0.5).mul(q.y)))
    col.assign(mix(col, brew.mul(float(0.68).add(float(0.32).mul(lightU))), cup))
    col.mulAssign(float(1).sub(smoothstep(0.47, 0.64, abs(sampleUV.x.sub(0.5)))))
    return vec4(col, 1)
  })()

  const wall = place(scene, new T.PlaneGeometry(2, 2), wallMat, 0, 0, 0)
  wall.renderOrder = -100
  wall.frustumCulled = false

  // Steam wisps above the brass plate
  const hashN = Fn(([p]) => {
    const i = floor(p)
    const f = fract(p).toVar()
    f.assign(f.mul(f).mul(float(3).sub(f.mul(2))))
    return mix(mix(hash2(i), hash2(i.add(vec2(1, 0))), f.x), mix(hash2(i.add(vec2(0, 1))), hash2(i.add(1)), f.x), f.y)
  })
  const steamMat = new T.NodeMaterial()
  steamMat.transparent = true
  steamMat.depthWrite = false
  steamMat.fragmentNode = Fn(() => {
    const v = uv()
    const p = v.sub(vec2(0.5, 0)).toVar()
    const wisp = Fn(([offset, phase]) => {
      const local = p.sub(offset)
      const h = local.y
      const q = vec2(local.x.mul(4).add(phase), h.mul(3).sub(timeU.mul(0.7)))
      const roll = hashN(q.add(phase)).sub(0.5)
      const warp = hashN(q.mul(2).add(roll.mul(1.7))).sub(0.5)
      const x = local.x
        .add(float(0.028).add(float(0.22).mul(h)).mul(sin(h.mul(8).sub(timeU.mul(1.12)).add(phase))))
        .add(float(0.08).add(float(0.33).mul(h)).mul(roll.add(float(0.45).mul(warp))))
      const width = float(0.034).add(float(0.16).mul(h))
      const plume = exp(x.mul(x).negate().div(width.mul(width)))
      const ribbon = float(1).sub(smoothstep(0.005, float(0.05).add(float(0.09).mul(h)), abs(x.add(float(0.065).mul(warp)))))
      return float(0.48).mul(plume).add(float(0.52).mul(ribbon)).mul(float(0.34).add(hashN(q.mul(3).add(warp))))
    })
    const a = wisp(vec2(0.057, 0), float(0.44))
      .add(float(0.72).mul(wisp(vec2(-0.07, 0), float(4.52))))
      .mul(smoothstep(0, 0.072, v.y))
      .mul(float(1).sub(smoothstep(0.08, 0.98, v.y)))
      .mul(float(1).sub(smoothstep(0.3, 0.49, abs(p.x))))
    return vec4(1, 0.964, 0.917, a.mul(float(0.43).add(float(0.1).mul(lightU))))
  })()
  place(scene, new T.PlaneGeometry(0.2, 0.225), steamMat, -0.312, 0.201, -0.16)

  // Preserve previous uniforms-shaped API for crop/zoom + animation.
  return {
    warm: { value: warmTex },
    cool: { value: coolTex },
    time,
    light,
    scale,
    shift,
  }
}
export async function workshop(canvas, control) {
  // The shared render host; the bench sizes its panel itself (resize below).
  const host = await createRenderHost(canvas, { budget: false, antialias: true, alpha: false })
  const { renderer } = host
  applyRendererPicture(renderer, 'skistua')
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(fov, 1, 0.06, 7)
  camera.position.set(0, 0.515, 1.48)
  camera.lookAt(0, 0.125, 0)
  camera.updateMatrixWorld()
  const root = new T.Group(),
    rig = new T.Group()
  root.add(rig)
  scene.add(root)
  rig.scale.setScalar(0.176)
  rig.position.set(0, 0.033, 0.0466)
  const time = { value: 0 },
    light = { value: 1 }
  const scope = canvas.getRootNode()
  const bg = await atmosphere(scene, time, light, scope.getElementById('studioMaps')),
    switcher = brassPlate(scene, root)
  const { ctx, map } = surface(1024, 512)
  ctx.fillStyle = '#473526'
  ctx.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ['#c1e1ff', '#ffe3bf', '#9ccfff', '#ffd0aa'][i]
    ctx.fillRect(58 + i * 256, 94, 122, 151)
    ctx.clearRect(115 + i * 256, 94, 6, 151)
    ctx.clearRect(58 + i * 256, 159, 122, 7)
  }
  map.mapping = T.EquirectangularReflectionMapping
  scene.environment = map
  scene.environmentIntensity = 0.72
  const lamp = new T.DirectionalLight(0xffc480, 2.7),
    sky = new T.DirectionalLight(0xc7deff, 2.25)
  lamp.position.set(0.34, 0.54, -0.27)
  sky.position.set(-0.51, 0.67, -0.53)
  const hemi = new T.HemisphereLight(0xfff4ed, 0xebae7d, 1.52)
  scene.add(hemi, lamp, sky)
  const fill = new T.DirectionalLight(0xfff6ef, 1.1)
  fill.position.set(-1, 1, 3)
  scene.add(fill)
  lamp.castShadow = true
  Object.assign(lamp.shadow.camera, {
    near: 0.12,
    far: 1.32,
    left: -0.37,
    right: 0.37,
    bottom: -0.37,
    top: 0.37,
  })
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.normalBias = 0.00055
  lamp.shadow.bias = -0.00015
  applySolarPenumbra(lamp, { tier: 2, occluderDistance: 0.55 })
  balanceSunSky({ sun: lamp, hemi }, { evening: false })
  const contact = surface(128, 512)
  contact.ctx.translate(64, 256)
  contact.ctx.scale(47, 252)
  const g = contact.ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1)
  g.addColorStop(0, '#100905b5')
  g.addColorStop(1, '#10090500')
  contact.ctx.fillStyle = g
  contact.ctx.fillRect(-1, -1, 2, 2)
  const shade = place(
    root,
    new T.PlaneGeometry(0.155, 0.535),
    new T.MeshBasicMaterial({ transparent: true, map: contact.map, depthWrite: false }),
    0,
    0.03305,
    0.014,
  )
  shade.rotation.x = -pi / 2
  let view,
    magnification = 1
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const cx = scope.querySelector('.spin').offsetLeft
    const scale = Math.max(1, (0.365 * h) / cx)
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8, Math.sqrt(2900000 / (w * h))))
    renderer.setSize(w, h, false)
    view = { w, h, cx, scale }
    project(magnification)
  }
  function project(requested) {
    magnification = requested
    const { w, h, cx, scale } = view
    // Short touch viewports have controls above and below the skier.
    // Reframe the helmet and boots together as the camera moves closer.
    const zoom = 1 + (requested - 1) * T.MathUtils.clamp((h - 145) / 300, 0.38, 1)
    const cy = 0.5 + (requested - 1) * 0.075
    camera.zoom = zoom
    camera.setViewOffset(w * scale, h * scale, (w * scale) / 2 - cx, h * (scale / 2 - cy), w, h)
    bg.shift.value.set(cx / w, 1 - cy)
    bg.scale.value.set(((w / (h * aspect)) * scale) / zoom, scale / zoom)
    const key = switcher.frame.position.clone().project(camera)
    const top = (1 - key.y) * h * 0.5
    const size = Math.max(44, (h * 0.09 * zoom) / scale)
    // When the physical button leaves the frame, keep rotation accessible.
    const floating = top + size / 2 > h * 0.95 - 44 && zoom > 1.01
    control.toggleAttribute('data-floating', floating)
    if (floating) {
      control.removeAttribute('style')
      return
    }
    control.style.left = cx + 'px'
    control.style.top = top + 'px'
    control.style.width = control.style.height = size + 'px'
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  let oldAngle
  function render(dt, angle, spin, pressed, lit, clock, dirty, zoom) {
    if (view && magnification !== zoom) project(zoom)
    time.value = clock
    const glow = 0.977 + 0.013 * Math.sin(clock * 0.72) + 0.01 * Math.sin(clock * 1.32)
    light.value = T.MathUtils.damp(light.value, lit ? glow : 0, 6, dt)
    lamp.intensity = 0.12 + light.value * 2.62
    sky.intensity = 3.65 - 1.56 * light.value
    root.rotation.y = angle
    switcher.update(spin, pressed, dt)
    shade.material.opacity = Math.max(0.08, 1 - Math.abs(rig.children[0]?.position.y || 0) * 6)
    lamp.shadow.autoUpdate = false
    lamp.shadow.needsUpdate = dirty || angle !== oldAngle
    oldAngle = angle
    renderer.render(scene, camera)
  }
  // Every outfit, ski and binding in the rig compiles behind the first
  // frame instead of on its first pick (src/gpu/prewarm.js).
  const warm = () => host.prewarm([scene], [() => render(0, 0, false, false, true, 0, true, magnification)])
  return { host, rig, render, renderer, prewarm: warm }
}
