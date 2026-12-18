import * as T from 'three/webgpu'
import { height, length } from './physics.js'

// Fixed towers, two overlapping pools of live light. Interpolate by distance
// to the towers so changing which pair is active never pops at the skier.
const pitch = 14
export function floodlights(scene, snowLevel, add, box, post, low) {
  const x = -6.2
  const towers = []
  for (let s = -pitch; s <= length + 2 * pitch; s += pitch) {
    const foot = snowLevel(x, s)
    const top = Math.max(foot, height(s)) + 5.25
    towers.push(new T.Vector3(x + 0.16, top, -s))
    add(post, 0x586e86, x, (top + foot) / 2, s, 0.126, top - foot + 0.4, 0.126)
    add(post, 0xe63624, x, foot + 0.5, s, 0.26, 1.28, 0.26)
    add(box, 0x20354f, x, top, s, 0.24, 0.75, 1.52)
  }
  const led = new T.InstancedMesh(
    new T.BoxGeometry(0.14, 0.22, 0.29),
    new T.MeshBasicMaterial({ color: 0xfffef2 }),
    towers.length * 8,
  )
  const matrix = new T.Matrix4()
  let i = 0
  for (const p of towers) {
    for (const y of [-0.15, 0.15])
      for (const z of [-0.54, -0.18, 0.18, 0.54]) {
        matrix.makeRotationZ(-0.57).setPosition(p.x, p.y + y, p.z + z)
        led.setMatrixAt(i++, matrix)
      }
  }
  scene.add(led)

  // The lens catches a faint halo around each bank. Keep depth testing
  // on so the rider, trees and flags occlude it correctly in photo mode.
  const glow = new T.InstancedMesh(
    new T.PlaneGeometry(4.8, 3.6),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
        varying vec2 xy;
        void main(){
          xy = uv * 2. - 1.;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 xy;
        void main(){
          float falloff=max(0.,1.-dot(xy,xy));
          gl_FragColor=vec4(1.,.97,.84,.48*pow(falloff,5.));
        }`,
    }),
    towers.length,
  )
  towers.forEach((p, i) => {
    matrix.makeRotationY(Math.PI / 2).setPosition(p.x + 0.2, p.y, p.z)
    glow.setMatrixAt(i, matrix)
  })
  scene.add(glow)
  const lights = [0, 1].map(() => {
    const lamp = new T.SpotLight(0xfff4df, 0, 24, 1.03, 0.62, 1.65)
    lamp.castShadow = !low
    lamp.shadow.mapSize.setScalar(512)
    lamp.shadow.normalBias = 0.025
    lamp.shadow.bias = -0.00025
    lamp.shadow.radius = 1.5
    scene.add(lamp, lamp.target)
    return lamp
  })
  return (s) => {
    const first = Math.floor(s / pitch) + 1
    for (let i = first; i <= first + 1; i++) {
      const p = towers[i]
      const lamp = lights[i % 2]
      lamp.position.copy(p)
      lamp.target.position.set(0, height(-p.z), p.z)
      lamp.intensity = 82 * (1 - T.MathUtils.smoothstep(Math.abs(s + p.z), 8, pitch))
    }
  }
}
