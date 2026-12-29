import * as T from 'three/webgpu'
import { positionWorld, smoothstep, uniform } from 'three/tsl'
import { forkEntry, forkExit, inner, outer } from './freeride.js'

// Both openings and their exits share one static draw. Pennants point into
// the scoring lane. They are soft visual markers, never extra collisions.
export function forkFlags(
  mountain,
  mount,
  material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
) {
  const vertices = [],
    colours = []
  const navy = new T.Color(0x153754)
  const blue = new T.Color(0x008bde)
  const orange = new T.Color(0xff5115)
  function quad(colour, x, y, s, width, height, droop) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const tip = i === 1 || i === 2
      vertices.push(x + (tip ? width : 0), y + (i >= 2 ? height : 0) - (tip ? droop : 0), -s)
      colours.push(colour.r, colour.g, colour.b)
    }
  }
  for (const side of [-1, 1]) {
    const colour = side === mountain.wind ? orange : blue
    for (const s of [forkEntry, forkExit]) {
      for (const edge of [inner, outer]) {
        const x = side * edge,
          y = mountain.height(x, s)
        quad(navy, x - 0.08, y - 0.55, s, 0.16, 4.1, 0)
        quad(colour, x, y + 2.25, s - 0.02, (edge === inner ? side : -side) * 2.35, 1.3, 0.32)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colours, 3))
  const mesh = new T.Mesh(geometry, material)
  mount(mesh)
  return mesh
}

// Fade only the pair between the chase camera and the rider. The
// second opening stays fully opaque in the same draw.
export function followFork(mountain, mount) {
  const distance = uniform(0)
  const material = new T.MeshBasicNodeMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  })
  material.opacityNode = smoothstep(-0.65, 1.55, positionWorld.z.add(distance)).oneMinus()
  forkFlags(mountain, mount, material)
  return (s) => {
    distance.value = s
  }
}
