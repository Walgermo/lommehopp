import * as T from 'three/webgpu'
import { rng } from '../alpine.js'
import { grain } from './snow.js'

// Coarse chips catch the scene lights. A smaller set of translucent soft
// billboards follows the same trajectories, expanding as the fines disperse.
export function powder(scene, low, evening) {
  const random = rng(380)
  const count = low ? 240 : 450
  const cloud = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshLambertMaterial({ color: 0xf5fcff, emissive: evening ? 0x23344f : 0x444f61 }),
    count,
  )
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const haze = new T.BufferGeometry()
  const spots = Math.ceil(count / 4)
  const position = new T.BufferAttribute(new Float32Array(spots * 3), 3).setUsage(T.DynamicDrawUsage)
  const mist = new T.BufferAttribute(new Float32Array(spots * 2), 2).setUsage(T.DynamicDrawUsage)
  haze.setAttribute('position', position)
  haze.setAttribute('mist', mist)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      pixels: { value: 1 },
      tint: { value: new T.Color(evening ? 0xc9e2ff : 0xf7fbff) },
    },
    vertexShader: `
      attribute vec2 mist;
      uniform float pixels;
      varying float opacity;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(mist.x*projectionMatrix[1][1]*pixels/max(.1,-p.z),1.,120.);
        opacity=mist.y;
      }`,
    fragmentShader: `
      varying float opacity;
      uniform vec3 tint;
      void main(){
        vec2 uv=gl_PointCoord*2.-1.;
        float falloff=max(0.,1.-dot(uv,uv));
        gl_FragColor=vec4(tint,opacity*falloff*falloff);
        #include <colorspace_fragment>
      }`,
  })
  const veil = new T.Points(haze, material)
  cloud.frustumCulled = veil.frustumCulled = false
  scene.add(cloud, veil)
  const temp = new T.Object3D()
  const specs = Array.from({ length: count }, () => [random(), random(), random(), random()])
  const p = {}
  return (r, pixels) => {
    let n = 0,
      m = 0
    for (let i = 0; i < count; i++) {
      const [u, v, w, b] = specs[i]
      if (!grain(p, r, i >= count * 0.46, u, v, w, b)) continue
      temp.position.set(p.x, p.y, p.z)
      temp.scale.set(p.radius, p.radius, p.radius * 1.6)
      temp.rotation.x = p.age * 8
      temp.updateMatrix()
      cloud.setMatrixAt(n++, temp.matrix)
      if (i % 4 === 0) {
        position.setXYZ(m, p.x, p.y, p.z)
        mist.setXY(m++, 0.08 + p.age * (0.58 + b), 0.31 * p.mist)
      }
    }
    cloud.count = n
    cloud.instanceMatrix.needsUpdate = n > 0
    material.uniforms.pixels.value = pixels
    haze.setDrawRange(0, m)
    position.needsUpdate = mist.needsUpdate = m > 0
  }
}
