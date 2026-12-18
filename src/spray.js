import { slideAt } from './finish.js'
import { granules } from './granules.js'
import * as T from 'three/webgpu'
import { rng } from './alpine.js'
import { snowLight } from './snowlight.js'
import scattering from './snowlight.glsl?raw'
import flurryVert from './flurry.vert.glsl?raw'
import flurryFrag from './flurry.frag.glsl?raw'
import { clamp, HZ } from './physics.js'
const { sin, cos, min, max, abs } = Math

// Analytical trajectories in a ring of contact events. Scrubbing to a frame
// reconstructs only the living part of the spray, seeded by simulation tick.
export function powderFX(scene, terrain, mobile, night, lamp, weather, quality, caps) {
  const crumbs = granules(scene, terrain, quality)
  const light = snowLight(lamp, terrain)
  const capacity = mobile ? 1900 : 3900
  const geo = new T.BufferGeometry()
  function attribute(key, size) {
    const a = new T.BufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(key, a)
    return a
  }
  const pos = attribute('position', 3),
    vel = attribute('launch', 3),
    data = attribute('birth', 4),
    plane = attribute('plane', 3)
  const clock = { value: 0 },
    pixel = { value: 720 }
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock, pixel, night, weather, ...light.uniforms },
    vertexShader: `
 #define SPRAY
 ${scattering}
 varying vec3 reflected;
 uniform float clock,pixel;
 attribute vec3 launch,plane;
 attribute vec4 birth;
 uniform float night; varying vec4 mote;
 void main(){
 float age=clock-birth.x;
 float t=age/max(.01,birth.y);
 if(t>=1.||age<0.||birth.w==0.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
 float dust=step(.14,birth.w);
 float resistance=mix(.87,4.35,dust);
 float reach=(1.-exp(-age*resistance))/resistance;
 vec3 offset=launch*reach;
 offset.y-=9.81*(age-reach)/resistance;
 float swirl=age*(.9+birth.z*.6);
 offset.xz+=dust*age*vec2(.56+.52*sin(swirl*7.+birth.z*32.),.3*cos(birth.z*31.+swirl*8.));
 // Counter-rotating eddies in the wake of the two edges.
 float side=sign(launch.x);
 float angle=age*(6.3+birth.z*3.)+1.2;
 float radius=dust*min(.27,age*.58)*exp(-age*.66);
 offset.xy+=radius*vec2(side*(1.+cos(angle)),.65+sin(angle));
 vec3 p=position+offset;
 float heightAbovePlane=dot(offset,plane);

 vec4 mv=modelViewMatrix*vec4(p,1.);
 float dist=max(.1,-mv.z);
 float diameter=birth.w*(1.+dust*2.4*t);
 float alpha=(1.-smoothstep(.23,1.,t))*smoothstep(.8,2.,dist);
 alpha*=smoothstep(-.14,.015,heightAbovePlane+.035);
 gl_Position=projectionMatrix*mv;
 gl_PointSize=clamp(diameter*pixel*.5*projectionMatrix[1][1]/dist,1.,190.);
 reflected=vec3(0.);
 if(night>.5 && alpha>.001){
   vec3 viewRay=normalize(p-cameraPosition);
   float direct=scattered(p,viewRay);
   float indirect=bounceLight(p);
   float facet=pow(abs(sin(birth.z*113.+age*14.+dot(viewRay,vec3(9.,17.,6.)))),14.);
   float crystal=mix(.67+facet*3.7, .64, dust);
   float raw=crystal*(direct+indirect*3.6);
   reflected=tint*(1.-exp(-raw*2.7))*(1.+.55*facet*(1.-dust));
 }
 mote=vec4(birth.z,alpha,t,dust);
 }`,
    fragmentShader: `
 varying vec3 reflected;
 uniform float night; uniform vec3 weather; varying vec4 mote;
 void main(){
 vec2 q=gl_PointCoord*2.-1.;
 float d=dot(q,q);
 if(d>1.) discard;
 float seed=mote.x*53.;
 float light=.5+.5*sin(seed+4.*mote.z);
 vec3 c=mix(vec3(.46,.621,.833),vec3(1.,.99,.943),.23+.75*light);
 float a;
 if(mote.w>.5){
  // Soft, expanding puffs with a turbulent edge and a sunlit upper surface.
  vec2 uv=q*4.+vec2(seed,seed*.76)+mote.z*2.;
  float billow=sin(uv.x+1.4*sin(uv.y))*cos(uv.y+.65*sin(uv.x*2.));
  a=.211*(1.-smoothstep(.0,1.,d+.13*billow))*(.94+.22*billow);
  c=mix(vec3(.438,.626,.847),vec3(1.,1.,.983),.49-.53*q.y+.22*billow);
 }else{
  float spin=seed+mote.z*12.;
  vec2 local=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*q;
  float rim=max(abs(local.x)*1.22,abs(local.y)+.43*abs(local.x));
  a=.94*(1.-smoothstep(.62,1.,rim));
  c*=.87+.14*smoothstep(-.3,.27,local.y);
  c+=.206*light-.26*q.y;
 }
 c*=mix(vec3(1.),vec3(.65,.65,.92),max(0.,-weather.y));
 c*=mix(vec3(1.),vec3(1.06,.87,.81),max(0.,weather.y));
 c*=1.-.11*weather.x;
 gl_FragColor=sRGBTransferEOTF(vec4(c,mote.y*a));
 if(night>.5){
   float fill=clamp(.92-.46*q.y,.4,1.4);
   gl_FragColor.rgb=gl_FragColor.rgb*vec3(.22,.34,.55)+reflected*fill;
   gl_FragColor.a*=mix(.88,1.22,reflected.r);
 }
 #include <colorspace_fragment>

 }`,
  })
  const cloud = new T.Points(geo, material)
  cloud.onBeforeRender = light.bind
  cloud.frustumCulled = false
  cloud.renderOrder = 3
  scene.add(cloud)
  let next = 0,
    last = 0,
    written = 0,
    postStep = 0
  function emit(x, y, z, vx, vy, vz, t, life, d, seed, n) {
    crumbs.emit(x, y, z, vx, vy, vz, t, d, seed, n)
    pos.setXYZ(next, x, y, z)
    vel.setXYZ(next, vx, vy, vz)
    data.setXYZW(next, t, life, seed, d)
    plane.setXYZ(next, n[0], n[1], n[2])
    next = (next + 1) % capacity
    written++
  }
  function contact(f, id, time, landing = 0, crash = false) {
    if (f.air > 0.004 && !crash) return
    const rand = rng(Math.imul(id + 34, 81221) >>> 0)
    if (crash && f.air > 0.004) return
    const hit = crash ? 0.48 : landing
    const skid = f.skid || 0
    const speed = clamp(f.v / 19),
      slide = speed * (1 - 0.74 * f.hard)
    if (hit === 0 && slide < 0.05) return
    const power = min(2, 0.25 + speed * 0.58 + f.sink * 10 + hit * 0.91)
    const count = Math.ceil(
      (4 + slide * (12 + abs(f.lean) * 6 + 32 * skid) + hit * 203) * (mobile ? 0.56 : 1),
    )
    const ax = sin(f.yaw),
      az = cos(f.yaw)
    const [sx, ss] = terrain.slope(f.x, f.s)
    const n = [-sx, 1, ss]
    // The loaded edge throws a sheet of loose snow to the outside of
    // the turn. Fine powder rises above the heavier ballistic grains.
    const carve =
      terrain.alpine && !hit
        ? clamp((abs(f.lean) - 0.27) / 0.6) *
          clamp(f.load * 1.2) *
          speed *
          (1 - f.hard) *
          (0.38 + 0.62 * f.deep)
        : 0
    const split = f.throwL + f.throwR > 0 ? f.throwL / (f.throwL + f.throwR) : 0.5
    const ratio = split + ((f.lean > 0 ? 1 : 0) - split) * 0.68 * carve
    for (let j = 0; j < count; j++) {
      const side = rand() < ratio ? -1 : 1
      const vol = (side < 0 ? f.throwL : f.throwR) ?? f.sink * 0.45
      const energy = power * (0.44 + min(0.78, vol * 57)) * (1 - 0.32 * f.hard) + hit * 0.89
      const sheet = side * f.lean < 0 ? carve : 0
      const dust = rand() < 0.162 + skid * 0.105 + 0.14 * sheet
      const eject = side * (0.32 + rand() ** 2 * 3.38) * energy * (1 + skid * 0.28 + sheet * 0.72)
      let along = hit ? (rand() - 0.52) * 1.65 : -0.21 - rand() * 0.65
      if (f.bed) {
        const i = side < 0 ? 0 : 1
        const nose = f.bed[i],
          mid = f.bed[i + 2],
          heel = f.bed[i + 4]
        const w = rand() * (nose + mid + heel)
        along = ((w < nose ? 0.68 : w < nose + mid ? 0 : -0.68) + rand() * 0.43 - 0.215) * cos(f.pitch)
      }
      const cross = side * (0.154 + 0.047 * rand())
      const dx = ax * along + cross * az,
        ds = az * along - cross * ax
      const follow = crash ? 0.1 : rand() * 0.42 + (dust ? 0.1 : 0.28)
      const lift = (0.45 + rand() ** 2 * 3.31 + sheet * (dust ? 1.45 : 0.48)) * energy
      const slopeLift = clamp((sx * az - ss * ax) * eject, -1, 1.5) * sheet
      const dv = (rand() - 0.5) * hit * 5
      const size = dust ? 0.2 + rand() * 0.39 : 0.008 + rand() ** 3 * (0.029 + energy * 0.011)
      emit(
        f.x + dx,
        f.y + 0.04 + sx * dx + ss * ds,
        -f.s - ds,
        f.vx * follow + eject * az + dv * ax,
        f.vy * follow * (crash ? 0 : 1) + lift + slopeLift,
        -f.v * follow + eject * ax - dv * az,
        time,
        (dust ? 0.5 : 0.26) + rand() * 0.43 + hit * 0.29 + (dust ? 0.21 * sheet : 0),
        size * (dust ? 1 + 0.43 * sheet : 1),
        rand(),
        n,
      )
    }
  }
  // A tree strike shakes loose chunks above the impact, followed by finer drift.
  function unload(event) {
    const b = event.branch ?? terrain.shoots[event.id],
      rand = rng(7323 + event.tick + b.id)
    const count = Math.ceil((mobile ? 35 : 73) * (0.44 + event.force))
    for (let j = 0; j < count; j++) {
      const t = 0.22 + rand() * 0.78,
        dust = rand() < 0.12
      const x = b.x + b.side * (b.root + (b.length - b.root) * t)
      const y = b.y + (b.ty - b.y) * t
      emit(
        x,
        y + 0.09,
        -b.s + 0.27 * (rand() - 0.5),
        b.side * (rand() - 0.28) * 1.35,
        0.18 + rand() * 0.74,
        -event.force * (0.36 + rand() * 2.6),
        event.tick / HZ + 0.076 * (1 - t) + 0.059 * rand(),
        0.65 + rand() * 0.48,
        dust ? 0.18 + 0.16 * rand() : 0.013 + 0.072 * rand() ** 3,
        rand(),
        [0, 0, 0],
      )
    }
  }
  function branches(f, tree) {
    const rand = rng(f.tick),
      x = tree[0],
      s = tree[1],
      y = terrain.height(x, s)
    for (let j = 0; j < (mobile ? 170 : 340); j++) {
      const a = rand() * 6.283,
        d = 0.18 + rand() * 0.77,
        h = 1.62 + rand() * 2.4
      emit(
        x + d * cos(a),
        y + h,
        -s + d * sin(a),
        cos(a) * rand() * 2.4,
        0.2 - rand() * 1.6,
        sin(a) * rand() * 2.4,
        f.tick / HZ + rand() * 0.35,
        1.6,
        0.019 + 0.085 * rand() ** 3,
        rand(),
        [0, 0, 0],
      )
    }
  }
  // Emit where a joint or a loose edge actually displaces fresh snow.
  // Small scraping events add up, independently of the display frame rate.
  function rockBurst({ pos: origin, n, v, volume, force, hit }, t) {
    const count = min(mobile ? 92 : 165, Math.floor(volume * (mobile ? 2200 : 4100)))
    if (!count) return
    const rand = rng((Math.round(120 * t) * 7817) ^ Math.round(origin.z * 521 + origin.x * 71))
    const normal = [n.x, n.y, n.z]
    for (let i = 0; i < count; i++) {
      const a = rand() * 2 * Math.PI
      const spread = (0.3 + 2.3 * rand()) * (0.3 + force)
      const kick = (0.52 + rand() * 2.6) * (0.36 + force)
      const drag = rand() * 0.21
      const x = origin.x + cos(a) * 0.1,
        z = origin.z + sin(a) * 0.1
      const vx = v.x * drag + cos(a) * spread + n.x * kick
      const vz = v.z * drag + sin(a) * spread + n.z * kick
      const vy = v.y * drag + n.y * kick + 0.65 * spread
      const y = origin.y + rand() * 0.13
      const seed = rand()
      if (i % 7 === 0 && volume > 0.001) {
        crumbs.shed(x, y, z, vx, vy, vz, t, 0.045 + seed * 0.055, hit)
      } else {
        const d = rand() < 0.19 ? 0.17 + rand() * 0.22 : 0.012 + rand() * 0.021
        emit(x, y, z, vx, vy, vz, t, 0.35 + rand() * 0.48, d, seed, normal)
      }
    }
    flushImpact()
  }
  function flushImpact() {
    for (const attr of [pos, vel, data, plane]) {
      attr.clearUpdateRanges()
      attr.needsUpdate = true
    }
  }
  function bounce(p, volume, t) {
    const speed = p.v.length()
    if (speed < 0.17 && p.impact < 0.35) return
    const force = clamp(0.13 * p.impact + 0.053 * speed, 0, 1.45)
    p.grains = (p.grains || 0) + volume * (mobile ? 27000 : 51000) * (0.34 + force)
    const count = min(55, Math.floor(p.grains))
    if (!count) return
    p.grains -= Math.floor(p.grains)
    const rand = rng(Math.imul(1 + Math.round(t * 120), 12041) ^ Math.round(p.pos.x * 313 + p.pos.z * 17))
    const n = p.n,
      norm = [n.x, n.y, n.z]
    for (let j = 0; j < count; j++) {
      const angle = rand() * Math.PI * 2
      const speed = (0.24 + rand() * 2.7) * force,
        lift = (0.53 + rand() * 3.1) * force
      const dust = rand() < 0.18
      emit(
        p.pos.x - n.x * p.radius + cos(angle) * p.radius * 0.65,
        p.pos.y - n.y * p.radius + 0.03,
        p.pos.z - n.z * p.radius + sin(angle) * p.radius * 0.65,
        0.29 * p.v.x + cos(angle) * speed + n.x * lift,
        0.21 * p.v.y + n.y * lift,
        0.29 * p.v.z + sin(angle) * speed + n.z * lift,
        t,
        0.29 + 0.36 * rand() + force * 0.22,
        dust ? 0.16 + 0.21 * rand() : 0.012 + 0.05 * rand() ** 2,
        rand(),
        norm,
      )
    }
    flushImpact()
  }
  // Wrap a sparse, world-anchored field of windblown crystals around the eye.
  const windClock = { value: 0 },
    seeded = rng(18223)
  const crystals = new T.BufferGeometry()
  crystals.setAttribute(
    'position',
    new T.BufferAttribute(
      Float32Array.from({ length: (mobile ? 490 : 1180) * 3 }, () => seeded()),
      3,
    ),
  )
  const spindrift = new T.Points(
    crystals,
    new T.ShaderMaterial({
      uniforms: { windClock, pixel },
      transparent: true,
      depthWrite: false,
      vertexShader: `
  uniform float windClock,pixel;
  varying float glow;
  void main(){
    vec3 span=vec3(32.,18.,44.);
    float t=windClock,seed=position.z*182.;
    vec3 travel=vec3(t*(.63+.26*position.y)+.27*sin(seed+t*1.4),-.31*t+.15*sin(seed+t*1.65),.28*t);
    vec3 local=mod(position*span+travel-cameraPosition,span)-span*.5;
    vec4 mv=viewMatrix*vec4(cameraPosition+local,1.);
    gl_Position=projectionMatrix*mv;
    float d=length(local);
    float sparkle=pow(max(0.,sin(seed+t*2.7+dot(normalize(local),vec3(7.,4.,6.)))),6.);
    glow=(.28+.62*sparkle)*smoothstep(1.7,4.,d)*(1.-smoothstep(9.,19.,d))*(1.-smoothstep(6.,9.,abs(local.y)));
    gl_PointSize=clamp(pixel*(.013+.024*position.x)/max(d,1.),1.,5.);
  }`,
      fragmentShader: `varying float glow;
  void main(){vec2 v=2.*gl_PointCoord-1.;gl_FragColor=vec4(1.,.985,.948,glow*(1.-smoothstep(.03,1.,dot(v,v))));
 gl_FragColor=sRGBTransferEOTF(gl_FragColor);
 #include <colorspace_fragment>
}`,
    }),
  )
  spindrift.frustumCulled = false
  scene.add(spindrift)
  // Sample densely inside the small volume the miniature lamp can reach.
  // Keep the daytime particle count and material unchanged.
  const snowfall = new T.BufferGeometry()
  snowfall.setAttribute(
    'position',
    new T.BufferAttribute(
      Float32Array.from({ length: (mobile ? 8500 : 15800) * 3 }, () => seeded()),
      3,
    ),
  )
  const driftCentre = { value: new T.Vector3() },
    observerVelocity = { value: new T.Vector3() },
    shutter = { value: 0 }
  const flurry = new T.Points(
    snowfall,
    new T.ShaderMaterial({
      uniforms: {
        ...light.uniforms,
        weather,
        windClock,
        pixel,
        driftCentre,
        observerVelocity,
        shutter,
      },
      transparent: true,
      depthWrite: false,
      vertexShader: scattering + flurryVert,
      fragmentShader: flurryFrag,
    }),
  )
  flurry.frustumCulled = false
  flurry.onBeforeRender = light.bind
  flurry.renderOrder = 4
  scene.add(flurry)
  function aim(r, fixed, blur) {
    if (weather.value.z > 0) return
    light.aim()
    driftCentre.value.copy(lamp.position).addScaledVector(light.uniforms.axis.value, 2.45)
    observerVelocity.value.set(r.vx, r.vy, -r.v)
    if (fixed) observerVelocity.value.setScalar(0)
    shutter.value = blur ? (fixed ? 0.007 : 0.011) : 0
  }
  let windStart = 0
  function update(frames, r, extra, pixelHeight, hit, idle, orbit = 0) {
    flurry.visible = !!night.value || weather.value.z > 0
    snowfall.setDrawRange(0, Math.floor(snowfall.attributes.position.count * [0.48, 0.78, 1][quality.value]))
    if (weather.value.z > 0) {
      driftCentre.value.set(r.x, r.y + 1, -r.s - 2)
      observerVelocity.value.set(r.vx, r.vy, -r.v)
      shutter.value = 0.006
    }
    spindrift.visible = !flurry.visible
    if (idle != null) windStart = idle
    windClock.value = night.value ? windStart + r.tick / HZ + extra : (idle ?? r.tick / HZ + extra)
    windClock.value += orbit
    pixel.value = pixelHeight
    clock.value = r.tick / HZ + extra + orbit
    if (r.tick < last || extra * HZ + 1 < postStep || (r.tick === 0 && last > 0)) {
      last = next = postStep = 0
      crumbs.reset()
      caps.reset()
      data.array.fill(0)
      data.needsUpdate = true
    }
    cloud.visible = r.tick > 0
    const begin = next
    written = 0
    for (let i = max(last, r.tick - 210); i < r.tick; i++) {
      const f = frames[i]
      const crash = f.status === 'crash',
        land = frames[i - 1]?.air > 0 && f.air === 0 ? max(0.13, f.shock) : 0
      const tap = f.rockTap
      if (tap && tap.tick === f.tick) {
        const burst = caps.strike(
          tap.hit,
          new T.Vector3(tap.x, tap.y, tap.z),
          new T.Vector3(tap.nx, tap.ny, tap.nz),
          new T.Vector3(tap.vx, tap.vy, -tap.v),
          0.066,
          true,
        )
        if (burst) rockBurst(burst, f.tick / HZ)
      }
      contact(f, i, (i + 1) / HZ, land, crash)
      if (crash && hit?.[2] === 'pine') branches(f, hit)
      for (const event of f.brushes) if (event.tick === f.tick) unload(event)
    }
    if (r.status === 'finished' && !terrain.endless) {
      const f = frames[r.tick - 1]
      for (let k = postStep + 1; k <= Math.floor(extra * HZ); k++) {
        contact(slideAt(f, k / HZ, terrain), r.tick + k, (r.tick + k) / HZ)
      }
    }
    postStep = Math.floor(extra * HZ)
    last = r.tick
    if (written)
      for (const attr of [pos, vel, data, plane]) {
        if (begin + written <= capacity) attr.addUpdateRange(begin * attr.itemSize, written * attr.itemSize)
        else attr.clearUpdateRanges()
        attr.needsUpdate = true
      }
  }
  return { update, bounce, rockBurst, aim, drawCrumbs: () => crumbs.draw(clock.value) }
}
