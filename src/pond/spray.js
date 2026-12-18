import * as T from 'three'
import noise from '../noise.glsl?raw'
import { DT, HZ, FINISH, height, slope } from './physics.js'

const { sin, cos, min, max, PI } = Math
const span = 44 // Samples from each edge retained in the unbroken sheet.

// A single pool for all airborne spray. Ballistics run on the GPU so the
// CPU only uploads new emissions, even with thousands of beads in flight.
function particles(root, count) {
  const capacity = count * HZ
  const geo = new T.BufferGeometry()
  function buffer(name, size) {
    const b = new T.BufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name, b)
    return b
  }
  const pos = buffer('position', 3),
    speed = buffer('speed', 3),
    birth = buffer('birth', 4)
  const clock = { value: 0 },
    pixels = { value: 1 }
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock, pixels },
    vertexShader: `
      uniform float clock, pixels;
      attribute vec3 speed;
      attribute vec4 birth;
      varying vec2 streak;
      varying vec3 light;
      void main(){
        float age = clock - birth.x;
        float t = age/max(.01,birth.y);
        bool fog = birth.w > 1.5;
        float drag = fog ? 4. : 1.45;
        float travel = (1.-exp(-drag*age))/drag;
        vec3 p = position + speed*travel;
        float g = fog ? 4. : (birth.w>.5 ? 12. : 30.);
        p.y -= g*(age-travel)/drag;
        vec4 v = modelViewMatrix*vec4(p,1.);
        float depth = max(.01,-v.z);
        float opacity = (1.-smoothstep(.38,1.,t))*smoothstep(.75,1.8,depth);
        if(t<0. || t>=1. || opacity<.001){
          gl_Position=vec4(2.,2.,2.,1.);
          gl_PointSize=1.;
          return;
        }
        // A short shutter follows the projected arc, including during
        // the replay camera's low pass. Keep the large beads round.
        vec3 vel = speed*(1.-drag*travel);
        vel.y -= g*travel;
        vec3 cam = mat3(modelViewMatrix)*vel;
        vec2 motion = (cam.xy+v.xy*cam.z/depth)*vec2(1.,-1.);
        float d = birth.z*(fog ? 1.+t*2.7 : 1.);
        float tail = birth.w<.5 ? min(.018,length(motion)*.0015) : 0.;
        streak = motion/max(.001,length(motion))*tail/(d+tail);
        gl_Position = projectionMatrix*v;
        gl_PointSize = clamp(pixels*(d+tail)/depth,1.35,128.);
        light = vec3(birth.w,opacity,smoothstep(.013,.048,d));
      }`,
    fragmentShader: `
      varying vec2 streak;
      varying vec3 light;
      void main(){
        vec2 p = 2.*gl_PointCoord-1.;
        p -= streak*clamp(dot(p,streak)/max(.00001,dot(streak,streak)),-1.,1.);
        p /= max(.01,1.-length(streak));
        float r = dot(p,p);
        if(r>1.) discard;
        vec3 tint = vec3(.91,.97,1.);
        float a = 1.-smoothstep(.22,1.,r);
        if(light.x>1.5){
          a = .17*(1.-r)*(1.-r);
        }else if(light.x<.5){
          // The bead mirrors bright sky at the rim, with a darker
          // patch of reflected water and an upside-down sun image.
          float rim = smoothstep(.24,.77,r);
          float sky = smoothstep(-.3,.34,p.y);
          vec2 spark = p+vec2(.34,.41);
          float glint = 1.-smoothstep(.01,.125,dot(spark,spark));
          float body = light.z*(1.-rim);
          tint = mix(vec3(1.),mix(vec3(.038,.24,.33),tint,sky),body)+glint;
          a *= 1.-body*(.52-.44*glint);
        }
        gl_FragColor = vec4(tint,a*light.y);
        #include <colorspace_fragment>
      }`,
  })
  const cloud = new T.Points(geo, mat)
  cloud.frustumCulled = false
  cloud.renderOrder = 5
  const size = new T.Vector2()
  cloud.onBeforeRender = (renderer, scene, camera) => {
    pixels.value = renderer.getDrawingBufferSize(size).y * 0.5 * camera.projectionMatrix.elements[5]
  }
  root.add(cloud)
  let total = 0,
    uploaded = 0,
    expires = 0
  function drop(x, y, z, vx, vy, vz, time, life, width, kind) {
    const i = total++ % capacity
    pos.setXYZ(i, x, y, z)
    speed.setXYZ(i, vx, vy, vz)
    birth.setXYZW(i, time, life, width, kind)
    expires = max(expires, time + life)
  }
  function draw(t) {
    clock.value = t
    cloud.visible = t < expires
    if (total === uploaded) return
    geo.setDrawRange(0, min(total, capacity))
    const start = uploaded % capacity,
      n = total - uploaded
    for (const key in geo.attributes) {
      const a = geo.attributes[key]
      if (start + n <= capacity) a.addUpdateRange(start * a.itemSize, n * a.itemSize)
      else a.addUpdateRange(0, capacity * a.itemSize)
      a.needsUpdate = true
    }
    uploaded = total
  }
  function reset() {
    total = uploaded = expires = 0
    cloud.visible = false
  }
  return { drop, draw, reset }
}

// A single folded grid spans both carving jets. After a fall it wraps
// around the cavity instead, flaring out into a scalloped splash crown.
function sheet(root, low) {
  const rows = low ? 5 : 9
  const geo = new T.PlaneGeometry(1, 1, 2 * span, rows)
  const pos = geo.attributes.position.setUsage(T.DynamicDrawUsage)
  const film = new T.BufferAttribute(new Float32Array(pos.count * 3), 3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('film', film)
  const mesh = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
      attribute vec3 film;
      varying vec3 water;
      void main(){
        water=film;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader:
        noise +
        `
      varying vec3 water;
      void main(){
        // Coordinates travel with the ejected water. Longitudinal
        // ridges break into isolated, sunlit threads near the lip.
        vec2 p=water.xy*vec2(15.,23.);
        p+=.84*valueNoise(p*.28);
        vec3 d=valueNoiseD(p);
        float ripple=valueNoise(p*vec2(2.4,4.7)+d.x*1.4);
        float fine=valueNoise(p*vec2(5.2,8.1)+ripple);
        float lace=.49*d.x+.35*ripple+.16*fine;
        float crest=smoothstep(.85,.98,water.y);
        float holes=smoothstep(.16,.51,lace-.33*water.y*water.y);
        float glint=smoothstep(.4,.76,.58*ripple+.42*fine+.28*d.y-.22*d.z);
        vec3 c=mix(vec3(.036,.31,.42),vec3(.76,.94,1.),glint);
        c+=vec3(1.,.9,.76)*(.46*smoothstep(.73,.9,lace)+crest);
        float a=water.z*holes*(.29+.57*glint+.21*crest);
        gl_FragColor=vec4(c,a);
        #include <colorspace_fragment>
      }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  root.add(mesh)
  function draw(r, history) {
    const crash = (r.tick - r.crashAt) * DT
    mesh.visible = !!r.entryAt && (r.crashAt ? crash < 0.71 : !r.exitAt || r.tick - r.exitAt < span)
    if (!mesh.visible) return
    for (let i = -span; i <= span; i++) {
      const age = Math.abs(i)
      const t = age * DT
      const sign = i < 0 ? -1 : 1
      const h = history[(r.tick - age + history.length) % history.length]
      const travel = (1 - Math.exp(-1.45 * t)) / 1.45
      const a = (i * PI) / span
      const lobe = 0.58 + 0.18 * cos(2 * a) + 0.15 * cos(7 * a) + 0.1 * sin(11 * a) + 0.08 * sin(19 * a)
      for (let j = 0; j <= rows; j++) {
        const f = j / rows
        const k = span + i + j * (2 * span + 1)
        if (r.crashAt) {
          const u = crash / 0.71
          const rim = (0.27 + 1.9 * u + f * f * 1.65 * u + 0.22 * lobe) * (1 + 0.06 * sin(13 * a + 4 * f))
          const lift = 12 * u * (1 - u) * lobe
          pos.setXYZ(k, r.x + rim * cos(a), -0.1 + lift * f, -r.s + 1.2 * rim * sin(a))
          film.setXYZ(k, 2 * a + 0.27 * sin(7 * a) * f, f, min(1, u * 11, (1 - u) * 2.3))
        } else {
          const strength = sign < 0 ? h.left : h.right
          const lateral = 0.16 + strength * travel * (5.7 + 1.3 * sin(PI * f) - 0.8 * f)
          const behind = 0.05 + t * h.v * 0.08 + (1 - f) * 0.18
          const lift = 5.5 * strength * f * travel - (30 * (t - travel)) / 1.45
          pos.setXYZ(
            k,
            h.x + sign * lateral * h.c - behind * h.d + h.vx * travel * 0.21,
            -0.04 + lift,
            -h.s + sign * lateral * h.d + behind * h.c - h.v * travel * 0.21,
          )
          const sinceEntry = (r.tick - age - r.entryAt) * DT
          const fade = h.wet ? min(1, sinceEntry * 26, age * 0.6, (1 - age / span) * 2.1) : 0
          film.setXYZ(k, sign * h.s, f, fade)
        }
      }
    }
    pos.needsUpdate = film.needsUpdate = true
  }
  return draw
}

// Two confetti cannons just inside the arch. Initial impulse gives way
// to a slower flutter as the paper loses its forward speed.
function confetti(root, low) {
  const n = low ? 90 : 210
  const paper = new T.InstancedMesh(new T.PlaneGeometry(), new T.MeshBasicMaterial({ side: T.DoubleSide }), n)
  const colors = [0xffba17, 0xef321b, 0xfff0ce, 0x156cc0, 0x07d9c7].map((c) => new T.Color(c))
  for (let i = 0; i < n; i++) paper.setColorAt(i, colors[i % colors.length])
  paper.frustumCulled = false
  paper.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.add(paper)
  const dummy = new T.Object3D()
  return (t) => {
    paper.visible = t >= 0 && t < 3.3
    if (!paper.visible) return
    for (let i = 0; i < n; i++) {
      const u = (i * 0.61803) % 1,
        v = (i * 0.35355) % 1
      const age = max(0, t - 0.24 * v)
      const a = age * (6 + 7 * u) + i
      const reach = 1 - Math.exp(-2.5 * age)
      const y = (5.8 + 2.45 * sin(i)) * reach - 2.9 * age + 0.24 * sin(a)
      const scale = min(1, age * 20, max(0, y) * 4)
      dummy.position.set(
        (i % 2 ? 1 : -1) * (8.2 - reach * (3 + 9 * u)) + 0.27 * sin(a),
        height(FINISH) + y,
        -FINISH + reach * (5 * v - 2) + 0.23 * cos(a),
      )
      dummy.scale.set(0.085 * scale, 0.19 * scale, 1)
      dummy.rotation.set(a, 1.34 * a, 2 * i + 0.62 * a)
      dummy.updateMatrix()
      paper.setMatrixAt(i, dummy.matrix)
    }
    paper.instanceMatrix.needsUpdate = true
  }
}

export function createSpray(scene, { mobile, tier, reduced }) {
  const root = new T.Group()
  root.name = 'pondSpray'
  scene.add(root)
  const low = mobile || tier === 0
  const count = low ? 20 : tier === 2 ? 56 : 42
  const cloud = particles(root, count)
  const drawSheet = sheet(root, low)
  const celebrate = confetti(root, low)
  const history = Array.from({ length: span + 1 }, () => ({}))
  let seed
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function emit(r, h, tick) {
    seed = Math.imul(tick, 331799)
    const time = tick * DT
    const crash = tick - r.crashAt
    const budget = reduced?.matches ? Math.floor(count * 0.56) : count
    if (r.crashAt && crash >= 0) {
      if (crash >= 0.28 * HZ) return
      for (let j = 0; j < budget * 2; j++) {
        const a = rand() * 2 * PI
        const mist = j % 9 === 0
        const force = 1 - crash * DT * 1.7
        const spread = force * (2 + rand() * 7.8)
        const lift = force * (6 + rand() * 11.2 + 1.8 * cos(7 * a))
        cloud.drop(
          h.x + 0.36 * cos(a),
          0.03,
          -h.s + 0.36 * sin(a),
          spread * cos(a) + 0.29 * h.vx,
          lift,
          spread * sin(a) - 0.29 * h.v,
          time,
          0.65 + 0.34 * rand(),
          mist ? 0.24 + rand() * 0.47 : 0.012 + 0.072 * rand() ** 4,
          mist ? 2 : 0,
        )
      }
      return
    }
    const snow = !h.wet
    const n = snow ? Math.ceil(0.19 * budget) : budget
    const floor = height(h.s),
      grade = slope(h.s)
    for (let j = 0; j < n; j++) {
      const side = j % 2 ? 1 : -1
      const force = side === 1 ? h.right : h.left
      const mist = j % (snow ? 7 : 9) === 0
      const behind = snow ? 0.48 + 0.57 * rand() : rand() * 0.86 - 0.16
      const spread = side * force * (snow ? 0.72 + 1.5 * rand() : 2.4 + 5.9 * rand())
      const speed = h.v * (0.02 + rand() * 0.4)
      const launch = force * (snow ? 0.8 + rand() * 2.5 : 1.2 + 6.1 * rand())
      const size = mist ? 0.12 + 0.2 * rand() : 0.008 + 0.045 * rand() ** 5
      cloud.drop(
        h.x + 0.16 * side * h.c - behind * h.d,
        floor - behind * grade + 0.025,
        -h.s + 0.16 * side * h.d + behind * h.c,
        spread * h.c + speed * h.d,
        (mist ? 0.63 : 1) * launch + speed * grade,
        spread * h.d - speed * h.c,
        time - rand() * DT,
        mist ? 0.42 : 0.45 + rand() * 0.31,
        size,
        mist ? 2 : snow ? 1 : 0,
      )
    }
  }

  let last, done, win
  function reset() {
    last = done = win = 0
    cloud.reset()
    root.visible = false
    for (const h of history)
      Object.assign(h, { s: 0, x: 0, v: 10, vx: 0, c: 1, d: 0, left: 0, right: 0, wet: false, roll: 0 })
  }
  reset()
  function update(r, time) {
    if (r.tick < last) reset()
    if (!r.tick) return
    root.visible = true
    if (r.done && !done) done = time
    const now = r.tick * DT + (done ? max(0, time - done) : 0)
    if (!win && r.success && r.s > FINISH - 8) win = now - (r.s - FINISH + 8) / r.v
    celebrate(win && !reduced?.matches ? now - win : -1)

    // Sweep all intervening physics ticks. Every emitted bead retains
    // its launch velocity through a subsequent steering reversal.
    for (let tick = max(last + 1, r.tick - HZ + 1); tick <= r.tick; tick++) {
      const prev = history[(tick - 1) % history.length]
      const h = history[tick % history.length]
      const f = 1 / (r.tick - tick + 1)
      h.s = prev.s + (r.s - prev.s) * f
      h.x = prev.x + (r.x - prev.x) * f
      h.v = prev.v + (r.v - prev.v) * f
      h.vx = prev.vx + (r.vx - prev.vx) * f
      h.roll = prev.roll + (r.roll - prev.roll) * f
      const yaw = Math.atan2(h.vx, h.v)
      h.c = cos(yaw)
      h.d = sin(yaw)
      h.wet = !!r.entryAt && tick >= r.entryAt && (!r.exitAt || tick < r.exitAt)
      const entry = h.wet ? 0.6 * Math.exp(-13 * (tick - r.entryAt) * DT) : 0
      const base =
        (0.37 + 0.035 * h.v + entry + 0.35 * r.danger) *
        (0.98 + 0.058 * sin(h.s * 1.78) + 0.024 * cos(h.s * 3.3))
      h.left = base * max(0.46, 1 + 2.63 * h.roll)
      h.right = base * max(0.46, 1 - 2.63 * h.roll)
      emit(r, h, tick)
    }
    if (last !== r.tick) drawSheet(r, history)
    last = r.tick
    cloud.draw(now)
  }
  function dispose() {
    scene.remove(root)
    for (const item of root.children) {
      item.geometry.dispose()
      item.material.dispose()
      if (item.isInstancedMesh) item.dispose()
    }
  }
  return { update, reset, dispose }
}
