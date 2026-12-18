import * as T from 'three/webgpu'
import { snowField } from './sluff-sound.js'
import { simulateSlide } from './sluff.js'
import { clamp } from './physics.js'
const { sin, abs, max } = Math
function hash(i) {
  const v = sin(i * 13.178) * 41732.4
  return v - Math.floor(v)
}
export function powderClouds(scene, terrain, sky) {
  const capacity = 450,
    geo = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(capacity * 3), 3)
  const shape = new T.BufferAttribute(new Float32Array(capacity * 3), 3)
  geo.setAttribute('position', pos)
  geo.setAttribute('shape', shape)
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { night: sky.night, weather: sky.weather, pixels: { value: 1 } },
    vertexShader: `attribute vec3 shape;
 uniform float pixels;
 varying vec3 v;
 void main(){
  vec4 p=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*p;
  gl_PointSize=clamp(pixels*projectionMatrix[1][1]*shape.x/max(.1,-p.z),1.,320.);
  v=vec3(shape.y*smoothstep(.24,1.8,-p.z)*(1.-smoothstep(35.,78.,-p.z)),shape.z,-p.z);
 }`,
    fragmentShader: `uniform float night;
 uniform vec3 weather;
 varying vec3 v;
 void main(){
 vec2 p=gl_PointCoord*2.-1.;
 vec2 q=p+.081*sin(p.yx*7.+v.y)+.042*cos(14.*p+v.y*5.);
 float a=max(0.,1.-dot(q,q));
 vec3 c=mix(vec3(.78,.88,1.),vec3(.09,.16,.34),max(night,-weather.y*.56));
 gl_FragColor=vec4(c,a*a*v.x);
 #include <colorspace_fragment>
 }`,
  })
  const cloud = new T.Points(geo, mat)
  cloud.frustumCulled = false
  scene.add(cloud)
  const grains = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ color: 0xeef7ff, roughness: 0.8 }),
    160,
  )
  grains.frustumCulled = false
  grains.receiveShadow = true
  scene.add(grains)
  const obj = new T.Object3D()
  let sim,
    centres = [],
    key
  return (r, seconds, extra, tier, height, fallFlow, head) => {
    let mix
    let n = 0
    grains.count = 0
    function mist(x, y, s, size, opacity, phase) {
      pos.setXYZ(n, x, y, -s)
      shape.setXYZ(n++, size, opacity, phase)
    }
    if (!terrain.jump) {
      const cx = Math.round(r.x / 16),
        cz = Math.round(r.s / 16)
      if (key !== cx + '/' + cz) {
        key = cx + '/' + cz
        centres = []
        for (let i = cx - 3; i <= cx + 3; i++)
          for (let j = cz - 2; j <= cz + 5; j++)
            for (let k = 0; k < 5; k++) {
              const seed = i * 41 + j * 173 + k * 1231
              const x = 16 * i + hash(seed) * 16,
                s = 16 * j + hash(seed + 1) * 16
              if (!terrain.endless && (s < 1 || s > terrain.LENGTH || abs(x) > 26)) continue
              const y = terrain.height(x, s)
              const curve = y - 0.5 * (terrain.height(x, s - 3) + terrain.height(x, s + 3))
              if (curve > 0.085 && terrain.powder(x, s) > 0.09)
                centres.push({ x, s, y, phase: hash(seed + 3), curve })
            }
      }
      for (const c of centres) {
        if (n > 270 || abs(c.x - r.x) > 41 || abs(c.s - r.s) > 73) continue
        const gust = 0.52 + 0.48 * sin(seconds * 0.82 + c.x * 0.036 + c.s * 0.013)
        const strength = clamp(c.curve * 2.8) * (0.35 + 0.65 * gust)
        for (let i = 0; i < 3 + tier; i++) {
          const t = (seconds * (0.31 + c.phase * 0.09) + c.phase + i * 0.245) % 1
          const x = c.x - 7 * t,
            s = c.s + 1.8 * t
          const y = max(terrain.height(x, s), c.y - 1.6 * t) + (0.2 + strength) * sin(t * Math.PI)
          mist(x, y, s, 0.94 + t * 2.1, strength * 0.18 * sin(t * Math.PI), c.phase * 14 + t * 2)
        }
      }
    }
    const e = r.slide,
      age = e ? (r.tick - e.tick) / 120 + extra : Infinity
    if (age >= 0 && age < 3.1) {
      const step = Math.floor(age * 60 + 1e-7)
      if (sim?.event !== e || sim.step > step) sim = simulateSlide(e, terrain)
      const current = fallFlow || sim
      if (!fallFlow) current.seek(step, r.snowTrail)
      const fade = clamp((3.1 - age) * 1.8)
      const field = head && snowField(head, r.yaw)
      for (const p of current.snow) {
        if (p.delay >= current.step) continue
        const y = terrain.height(p.x, p.s),
          a = p.size * Math.cbrt(p.mass) * fade * (1 + 0.65 * (r.snowLoad || 0))
        obj.position.set(p.x, y + 0.24 * a, -p.s)
        obj.rotation.set(p.phase, p.x, p.s)
        obj.scale.set(1.4 * a, a, a * 0.72)
        obj.updateMatrix()
        grains.setMatrixAt(grains.count++, obj.matrix)
        if (!p.rest) {
          field?.add(p, y + 0.24 * a)
          const lift = clamp(Math.hypot(p.v, p.vx) / 6)
          mist(
            p.x,
            y + 0.28 * lift,
            p.s,
            0.19 + 0.34 * lift + age * 0.12,
            (0.094 + 0.078 * (r.snowLoad || 0)) * lift * fade,
            p.phase + age * 3,
          )
        }
      }
      mix = field?.mix(fade)
      grains.instanceMatrix.needsUpdate = true
    } else sim = null
    mat.uniforms.pixels.value = height
    geo.setDrawRange(0, n)
    shape.needsUpdate = pos.needsUpdate = true
    return mix
  }
}
