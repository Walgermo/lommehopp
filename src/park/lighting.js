import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec3,
  vec4,
  uv,
  max,
  pow,
  dot,
  abs,
  cos,
  normalViewGeometry,
  positionViewDirection,
} from 'three/tsl'
import { height, lips, length as courseLength } from './physics.js'
import { SOLAR_ANGULAR_DIAMETER } from '../gpu/architectural-light.js'
import { transparentFocus } from '../gpu/transparent-focus.js'

export const gates = [-2.35, ...lips, courseLength]
export const gateOffset = 2.36

// Amber timing eyes at the line. The far lens sits on the flagpole and
// the near one stays low enough to see a ski clear the lip in profile.
export function timingLights(scene, add, post) {
  const sources = []
  // Amber diffuser under a ribbed cover. The brighter core recedes at
  // grazing angles, leaving an edge glint along the clear plastic.
  const amber = new T.MeshBasicNodeMaterial()
  amber.colorNode = Fn(() => {
    const facing = abs(dot(normalViewGeometry, positionViewDirection)).saturate()
    const radial = facing.mul(0.58).add(0.52)
    const ribs = cos(uv().y.mul(18.85)).mul(0.13).add(1)
    const rim = pow(facing.oneMinus(), 4)
    return vec3(1.35, 0.76, 0.18)
      .mul(radial)
      .mul(ribs)
      .add(vec3(0.45, 0.64, 0.8).mul(rim))
  })()
  const lenses = new T.InstancedMesh(new T.CylinderGeometry(0.119, 0.119, 0.124, 12), amber, gates.length * 2)
  const matrix = new T.Matrix4()
  for (const s of gates) {
    for (const x of [-gateOffset, gateOffset]) {
      const y = height(s) + (x < 0 ? 1.18 : 0.19)
      if (x > 0) add(post, 0xf4271e, x, y - 0.17, s, 0.21, 0.25, 0.21)
      add(post, 0x082954, x, y - 0.084, s, 0.27, 0.055, 0.27)
      add(post, 0x082954, x, y + 0.084, s, 0.27, 0.055, 0.27)
      add(post, 0x8198aa, x, y - 0.061, s, 0.274, 0.012, 0.274)
      add(post, 0x8198aa, x, y + 0.061, s, 0.274, 0.012, 0.274)
      add(post, 0xf4faff, x, y + 0.119, s, 0.215, 0.022, 0.215)
      lenses.setMatrixAt(sources.length, matrix.makeTranslation(x, y, -s))
      sources.push([x, s, x < 0 ? 0.8 : 0.5, 1.1, y])
    }
  }
  scene.add(lenses)
  return sources
}

// Fixed towers, two overlapping pools of live light. Interpolate by distance
// to the towers so changing which pair is active never pops at the skier.
const pitch = 14
export function floodlights(scene, snowLevel, add, box, post, low, sources) {
  const x = -6.2
  const towers = []
  for (let s = -pitch; s <= courseLength + 2 * pitch; s += pitch) {
    const foot = snowLevel(x, s)
    const top = Math.max(foot, height(s)) + 5.25
    towers.push(new T.Vector3(x + 0.16, top, -s))
    // Bake a broader return from the bank nearest each gate. Its LED
    // halo and moving spotlight already cover the direct component.
    if (gates.some((gate) => Math.abs(gate - s) <= pitch / 2)) sources?.push([x + 0.16, s, 0.48, 2.6])
    add(post, 0x586e86, x, (top + foot) / 2, s, 0.126, top - foot + 0.4, 0.126)
    add(post, 0xe63624, x, foot + 0.5, s, 0.26, 1.28, 0.26)
    add(box, 0x20354f, x, top, s, 0.24, 0.75, 1.52)
    if (!low) {
      add(post, 0x23394d, x, top - 0.44, s, 0.24, 0.16, 0.24)
      add(box, 0x516780, x + 0.08, top + 0.375, s, 0.44, 0.045, 1.6)
      add(box, 0xe4eff9, x + 0.05, top + 0.42, s, 0.402, 0.068, 1.59)
    }
  }
  const led = new T.InstancedMesh(
    new T.BoxGeometry(0.14, 0.22, 0.29),
    new T.MeshBasicNodeMaterial({ color: 0xfffef2 }),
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
  const glowMat = new T.NodeMaterial()
  glowMat.transparent = true
  glowMat.depthWrite = false
  glowMat.blending = T.AdditiveBlending
  transparentFocus(glowMat)
  glowMat.fragmentNode = Fn(() => {
    const xy = uv().mul(2).sub(1)
    const falloff = max(0, float(1).sub(dot(xy, xy)))
    return vec4(1, 0.97, 0.84, float(0.48).mul(pow(falloff, 5)))
  })()

  const glow = new T.InstancedMesh(new T.PlaneGeometry(4.8, 3.6), glowMat, towers.length)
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
    // Area softeness ~ solar-scale penumbra at tower distance (not a second sun).
    lamp.shadow.radius = Math.min(2.4, Math.max(1.2, (14 * Math.tan(SOLAR_ANGULAR_DIAMETER) * 512) / 24))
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
