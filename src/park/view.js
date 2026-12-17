import * as T from 'three'
import { spectators } from './spectators.js'
import { horizon, rng } from '../alpine.js'
import { forestKit } from '../forest.js'
import { flutter } from '../cloth.js'
import { makeSky } from '../sky.js'
import { createJumper } from '../jumper.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { storage } from '../storage.js'
import { tiers } from '../graphics.js'
import noise from '../noise.glsl?raw'
import { height, slope, lips, length, HZ } from './physics.js'

const { sin, cos, abs, min, max } = Math
const { smoothstep: ease, lerp } = T.MathUtils
const red = 0xf4271e,
  navy = 0x082954,
  white = 0xfff9ed

// Shape the park as a narrow groomed spine. Only the centre follows the
// collision profile. The outside falls away into a wooded valley.
function snowLevel(x, s) {
  const d = abs(x)
  return (
    lerp(height(s), (height(length) * s) / length, ease(d, 2.55, 7)) +
    ease(d, 2.65, 9) * (0.32 * sin(0.55 * x + 0.34 * s) + 0.21 * cos(0.86 * x - 0.62 * s)) -
    max(0, d - 6) * (0.22 + 0.09 * cos(0.038 * s + 0.05 * x))
  )
}
function piste(scene) {
  const xs = [
    -145, -100, -70, -53, -42, -33, -26, -20, -16, -13, -11, -10, -9, -8, -7, -6, -5, -4, -3.5, -3, -2.75, -2,
    0, 2, 2.75, 3, 3.5, 4, 5, 6, 7, 10, 16,
  ]
  const pos = [],
    idx = []
  for (let s = -35; s <= length + 35; s += lips.some((l) => abs(l - s) <= 25) ? 0.25 : 0.5) {
    for (const x of xs) {
      const i = pos.length / 3,
        j = i - xs.length
      pos.push(x, snowLevel(x, s), -s)
      if (x !== xs[0] && j > 0) idx.push(j - 1, j, i, j - 1, i, i - 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const mat = new T.MeshLambertMaterial()
  const track = { value: new T.Vector2() }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.skier = track
    shader.uniforms.lips = { value: new T.Vector3(...lips) }
    shader.uniforms.finishLine = { value: length }
    shader.vertexShader =
      'varying vec2 snowUV;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nsnowUV=vec2(position.x,-position.z);',
      )
    shader.fragmentShader =
      noise +
      '\nvarying vec2 snowUV;uniform vec2 skier;uniform vec3 lips;uniform float finishLine;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
    vec2 p=snowUV;
    float d=abs(p.x),s=p.y;
    float soft=fb3(p*vec2(.71,.32)),crust=valueNoise(p*vec2(10.,6.));
    float px=max(fwidth(p.x),fwidth(p.y));
    float grit=valueNoise(R*p*73.);
    float powder=smoothstep(2.25,3.8,d+.32*soft);
    float ridge=cos(p.x*88.+.38*crust)*(1.-smoothstep(.009,.049,fwidth(p.x)));
    float shade=.83+.12*soft+.056*crust+.16*(grit-.5)*(1.-smoothstep(.009,.046,px));
    shade+=.06*ridge*(1.-powder);
    vec3 snow=mix(vec3(.88,.948,1.),vec3(.69,.81,.97),powder)*shade;

    // Blue course dye, countdown chevrons, a bright lip and chequered finish.
    vec3 toLip=lips-s;
    float approach=s<(lips.x+lips.y)*.5?toLip.x:(s<(lips.y+lips.z)*.5?toLip.y:toLip.z);
    float next=abs(approach);
    float side=1.-smoothstep(.061,.098,abs(d-2.27));
    float stripe=1.-smoothstep(.12,.18,next);
    float arrow=1.-smoothstep(.22,.29,abs(mod(approach-.61*d+.9,1.8)-.9));
    arrow*=smoothstep(2.3,3.,approach)*(1.-smoothstep(9.,10.,approach))*smoothstep(.78,1.,d)*(1.-smoothstep(1.85,2.,d));
    vec3 blue=vec3(.023,.23,.71),red=vec3(.97,.045,.014);
    snow=mix(snow,blue,max(side,arrow)*(.66+.21*crust));
    snow=mix(snow,red,stripe*(1.-powder)*(.8+.2*crust));
    if(abs(s-finishLine)<.8 && d<2.3) snow*=.25+.75*mod(floor(p.x*2.5)+floor((s-finishLine)*2.5),2.);
    float groove=1.-smoothstep(.035,.071,abs(d-.105));
    float trail=smoothstep(-.8,.6,skier.x-s)*exp(-skier.y*2.);
    float contact=max(0.,1.-length(vec2(p.x*2.2,(s-skier.x)*.72)));
    snow*=1.-exp(-skier.y*4.)*.57*contact-.22*groove*trail;
    diffuseColor.rgb=snow;
  `,
      )
  }
  const mesh = new T.Mesh(g, mat)
  mesh.receiveShadow = true
  scene.add(mesh)
  return track.value
}

function flagMap() {
  const c = document.createElement('canvas')
  c.width = 440
  c.height = 320
  const ctx = c.getContext('2d')
  for (const [color, w] of [
    ['#d71933', 440],
    ['#fff', 80],
    ['#002457', 40],
  ]) {
    ctx.fillStyle = color
    ctx.fillRect(160 - w / 2, 0, w, 320)
    ctx.fillRect(0, 160 - w / 2, 440, w)
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function park(scene, mobile) {
  const random = rng(116)
  const { fir, leaves, depth, trunk, distantTrunk, wood, time } = forestKit(mobile, {})
  const close = fir(false, mobile),
    far = fir(false, true)
  const box = new T.BoxGeometry(),
    post = new T.CylinderGeometry(0.5, 0.5, 1, 10)
  const paint = new T.MeshLambertMaterial()
  const temp = new T.Object3D(),
    groups = new Map()
  function add(g, color, x, y, s, w, h, d, rx = 0, ry = 0) {
    temp.position.set(x, y, -s)
    temp.scale.set(w, h, d)
    temp.rotation.set(rx, ry, 0)
    temp.updateMatrix()
    const key = g.id + '-' + Math.floor(s / 36)
    if (!groups.has(key)) groups.set(key, { g, items: [] })
    groups.get(key).items.push([temp.matrix.clone(), new T.Color(color)])
  }
  for (let i = 0; i < 630; i++) {
    const s = random() * (length + 100) - 50
    const x = -9 - random() ** 1.5 * 85
    if (x > -21 && cos(0.144 * s - 0.93) > 0.02) continue
    const h = 3.8 + random() * (x < -24 ? 9 : 5.2)
    const y = snowLevel(x, s) - 0.55
    const w = h * (0.63 + random() * 0.28)
    const distant = x < -26
    add(distant ? far : close, white, x, y, s, w, h, w, 0, random() * 6)
    add(distant ? distantTrunk : trunk, white, x, y, s, h, h, h)
  }
  const cloth = [],
    map = flagMap()
  for (const s of [-2.35, ...lips, length]) {
    const x = -2.36,
      y = height(s)
    add(post, navy, x, y + 1.67, s, 0.062, 3.6, 0.062)
    add(post, red, x, y + 0.48, s, 0.16, 1.25, 0.16)
    add(post, white, x, y + 0.83, s, 0.165, 0.11, 0.165)
    add(post, red, x, y + 3.5, s, 0.105, 0.13, 0.105)
    cloth.push(flutter(scene, x, y + 2.94, s, 1.33, 0.97, { map, wind: { along: -1, cross: 0 } }))
  }
  // Course fencing in short panels, with contrasting end markers.
  for (let s = -12; s <= length + 12; s += 3) {
    if (lips.some((l) => s >= l - 21 && s < l + 24)) continue
    const x = -4.2,
      y = snowLevel(x, s),
      dy = snowLevel(x, s + 3) - y
    const a = Math.atan2(dy, 3),
      span = Math.hypot(dy, 3)
    add(post, navy, x, y + 0.43, s, 0.079, 1.3, 0.079)
    add(post, red, x, y + 1.06, s, 0.089, 0.15, 0.089)
    add(box, s % 12 === 0 ? red : navy, x, y + dy / 2 + 0.53, s + 1.5, 0.072, 0.59, span, a)
    add(box, white, x, y + dy / 2 + 0.84, s + 1.5, 0.08, 0.055, span, a)
    for (let k = 0; k < 3; k++)
      add(
        box,
        white,
        x + 0.045,
        y + dy / 2 + 0.53 + (k - 1) * 0.074,
        s + 1.5 + (k - 1) * 0.25,
        0.02,
        0.39,
        0.1,
        a - 0.49,
      )
  }
  for (const { g, items } of groups.values()) {
    const trees = g === close || g === far
    const mesh = new T.InstancedMesh(
      g,
      trees ? leaves : g === trunk || g === distantTrunk ? wood : paint,
      items.length,
    )
    items.forEach(([m, c], i) => {
      mesh.setMatrixAt(i, m)
      if (mesh.material === paint) mesh.setColorAt(i, c)
    })
    if (trees) mesh.customDepthMaterial = depth
    mesh.castShadow = mesh.receiveShadow = g !== far && g !== distantTrunk
    scene.add(mesh)
  }
  return (t) => {
    time.value = t
    for (const update of cloth) update(t)
  }
}

// Ski tails throw a continuous wake. Impacts open a much wider fan of snow
// that travels forward with a fraction of the rider's momentum.
function powder(scene) {
  const random = rng(380),
    count = 450
  const cloud = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshLambertMaterial({ color: 0xf5fcff, emissive: 0x444f61 }),
    count,
  )
  cloud.frustumCulled = false
  scene.add(cloud)
  const temp = new T.Object3D()
  const specs = Array.from({ length: count }, () => [random(), random(), random(), random()])
  return (r) => {
    const since = (r.tick - r.landedAt) / HZ
    let n = 0
    for (let i = 0; i < count; i++) {
      const [u, v, w, b] = specs[i]
      const burst = i >= 198
      const age = burst ? since - u * 0.1 : (r.tick / HZ + u) % 0.41
      if ((burst && !(age >= 0 && age < 0.76)) || (!burst && (age < r.flight || age > r.tick / HZ))) continue
      const force = burst ? (r.crash ? 1.42 : 1) : r.crash ? 1.38 : r.flight ? 0.99 : 0.68
      const s0 = r.s - r.v * age - (burst ? 0.78 * w : 0.91)
      const s = s0 + r.v * age * (burst ? 0.2 + 0.69 * w : 0.25 * w)
      const y = height(s0) + 0.048 + (v * 6 * force - 6 * age) * age
      if (y < height(s)) continue
      const radius = (0.012 + 0.056 * b) * min(1, force + 0.16) * max(0, 1 - age / (burst ? 0.76 : 0.41))
      temp.position.set((w - 0.5) * (0.34 + age * force * 4), y, -s)
      temp.scale.set(radius, radius, radius * 1.8)
      temp.rotation.x = age * 8
      temp.updateMatrix()
      cloud.setMatrixAt(n++, temp.matrix)
    }
    cloud.count = n
    cloud.instanceMatrix.needsUpdate = true
  }
}

// Swing both halves of each arm about the same shoulder anchor in the
// skier's local frame. The rig restores its bind pose at the next tick.
function gestures({ parts, joints }) {
  const swing = new T.Quaternion(),
    rotation = new T.Euler(),
    anchor = new T.Vector3()
  return (air, tuck, fall, time) => {
    for (const side of ['L', 'R']) {
      const dir = side === 'L' ? -1 : 1
      const reach = air * (0.96 - 0.68 * tuck) + fall * 1.25
      const sweep = reach * (0.59 + dir * 0.61 + 0.31 * sin(time * 5 + dir))
      anchor
        .copy(joints['shoulder' + side].position)
        .applyQuaternion(parts.torso.quaternion)
        .add(parts.torso.position)
      swing.setFromEuler(rotation.set(sweep, 0, dir * reach))
      for (const id of ['arm', 'forearm']) {
        const part = parts[id + side]
        part.position.sub(anchor).applyQuaternion(swing).add(anchor)
        part.quaternion.premultiply(swing)
      }
    }
  }
}

// Bend only the park rider's copy. The other modes share the original
// Blender meshes. Keep the bindings flat and lift the tail ~half a nose.
function twinTips(ski) {
  if (ski.userData.twinTips) return
  ski.userData.twinTips = true
  ski.traverse((mesh) => {
    if (!mesh.isMesh) return
    const geometry = (mesh.geometry = mesh.geometry.clone())
    const { position, normal } = geometry.attributes
    const n = new T.Vector3()
    for (let i = 0; i < position.count; i++) {
      const d = position.getZ(i) - 0.76
      if (d <= 0) continue
      position.setY(i, position.getY(i) + 1.18 * d * d)
      n.fromBufferAttribute(normal, i)
      n.z -= 2.36 * d * n.y
      n.normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
    geometry.computeBoundingSphere()
    geometry.computeBoundingBox()
  })
}

export async function makeView(canvas) {
  const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 760
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const choice = tiers.indexOf(storage.getItem('graphics'))
  const tier = choice < 0 ? (mobile ? 0 : 1) : choice
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const cam = new T.PerspectiveCamera(43, 1, 0.07, 5700)
  const scene = new T.Scene()
  scene.fog = new T.FogExp2(0xc4d6ee, 0.021)
  const { uniforms } = makeSky(renderer)
  const sky = horizon(scene, mobile || tier === 0, uniforms)
  sky.rotation.y = 1.66
  sky.children[0].renderOrder = 5
  uniforms.weather.value.set(0.01, 0.24, 0)
  uniforms.daylight.value.set(0.76, 0.52, -0.36).normalize()
  uniforms.solar.value.copy(uniforms.daylight.value)
  const sun = new T.DirectionalLight(0xffdfb7, 3.75)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile || tier === 0 ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 90 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.021
  sun.shadow.radius = 2
  scene.add(sun, sun.target, new T.HemisphereLight(0xadcfff, 0xfff2ff, 1.97))
  const direction = uniforms.daylight.value.clone().applyAxisAngle(new T.Vector3(0, 1, 0), sky.rotation.y)
  const track = piste(scene)
  const wave = park(scene, mobile || tier === 0)
  const cheer = spectators(scene, mobile || tier === 0, snowLevel)
  const spray = powder(scene)
  const rider = createJumper({ ...uniforms, daylight: { value: direction } }, { obstacles: [] })
  let outfitChanged = true
  window.addEventListener('wardrobechange', () => {
    outfitChanged = true
  })
  window.addEventListener('storage', () => {
    outfitChanged = true
  })
  const stretch = gestures(rider)
  const pivot = new T.Group()
  rider.root.position.set(0, -0.81, 0.32)
  pivot.add(rider.root)
  scene.add(pivot)
  const contacts = [
    new T.Vector3(0, 0.005, 0.76),
    new T.Vector3(0, 0.03, -1.26),
    new T.Vector3(0, 1.53, -0.97),
    new T.Vector3(0, 1.24, -1.19),
  ]
  const offset = new T.Vector3()
  const target = new T.Vector3()
  let width, heightPx
  return function draw(r, time, phase, photo) {
    if (outfitChanged && (phase === 'ready' || (phase === 'run' && !r.tick))) {
      const { model, color, outfit } = playableWardrobe()
      rider.setType(model, outfit)
      twinTips(rider.parts.ski)
      rider.setColor(color)
      outfitChanged = false
    }
    if (width !== innerWidth || heightPx !== innerHeight) {
      width = innerWidth
      heightPx = innerHeight
      cam.aspect = width / heightPx
      cam.fov = cam.aspect < 0.8 ? 54 : 43
      cam.updateProjectionMatrix()
      renderer.setPixelRatio(
        min(
          devicePixelRatio,
          [1, 1.65, 2][tier],
          Math.sqrt((mobile ? 1400000 : 3400000) / (width * heightPx)),
        ),
      )
      renderer.setSize(width, heightPx, false)
    }
    const { s, y, air, pitch, yaw, crash } = r
    const t = phase === 'ready' ? time : r.tick / HZ
    const touch = (r.tick - r.landedAt) / HZ
    const shock = touch >= 0 ? max(0, 1 - touch * 3) ** 2 : 0
    const soar = ease(air, 0, 0.96)
    const tumble = ease(crash, 0, 0.23) * ease(touch, 0, 0.08)
    const tuck = min(1, abs(r.flipRate) * 0.85 + abs(r.spinRate) * 0.31)
    rider.pose(soar * 0.24 * sin(yaw), soar * tuck, t, shock)
    stretch(soar, tuck, tumble, t)
    pivot.rotation.set(pitch, yaw, 0.67 * tumble * sin(crash * 7), 'XYZ')
    // Centre the somersault at the hips, with exact ski contact at rest.
    const grade = air
      ? lerp(r.launchTilt, Math.atan(slope(length)), ease(r.flight, 0, 1.25))
      : Math.atan(slope(s))
    // Keep the boots over the simulated contact point in either direction.
    const stance = 0.32 * lerp(cos(yaw), 1, soar)
    pivot.position.set(
      0,
      y + 0.81 * cos(grade) + stance * sin(grade),
      -s + 0.81 * sin(grade) - stance * cos(grade),
    )
    // A missed landing can put the helmet or either end of the board
    // below the boots. Roll across those contacts instead of burying them.
    if (air < 1.6) {
      let rise = 0
      for (const p of contacts) {
        offset.copy(p).add(rider.root.position).applyQuaternion(pivot.quaternion).add(pivot.position)
        rise = max(rise, height(-offset.z) - offset.y)
      }
      pivot.position.y += rise
    }
    track.set(s, air)
    wave(t)
    cheer(r, touch, reduced.matches)
    spray(r)
    const start = 1 - ease(s, 0, 20)
    const portrait = 1 - ease(cam.aspect, 0.5, 1.25)
    const flying = ease(air, 0, 7)
    const distance = lerp(8.35, 10.55, portrait) - start * 2.4 + flying * 0.97
    const lead = lerp(2.15, 0.8, portrait) * (1 - 0.66 * start - 0.52 * flying)
    const angle = 0.29 + 0.47 * start - 0.07 * flying
    target.set(0, y + 1.17 - 0.57 * flying - 0.14 * start, -s - lead)
    cam.position.set(
      distance * cos(angle),
      y + 2.28 - 0.47 * flying - 0.72 * start,
      target.z - distance * sin(angle),
    )
    if (!reduced.matches) cam.position.y += shock * (crash ? 0.17 : 0.08) * sin(42 * touch)
    if (photo) {
      target.copy(pivot.position)
      const d = max(5.2, 3.55 / cam.aspect) / photo.zoom
      const arc = photo.azimuth + angle
      const range = cos(photo.elevation) * d
      cam.position.set(range * cos(arc), target.y + d * sin(photo.elevation), target.z - range * sin(arc))
      cam.position.y = max(cam.position.y, height(-cam.position.z) + 0.35)
    }
    cam.lookAt(target)
    sky.position.copy(cam.position)
    sky.position.z += 0.33 * s
    sky.userData.seconds.value = t
    sun.target.position.set(0, height(s), -s)
    sun.position.copy(sun.target.position).addScaledVector(direction, 45)
    renderer.render(scene, cam)
  }
}
