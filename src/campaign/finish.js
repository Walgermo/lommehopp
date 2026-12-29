import { Group } from 'three/webgpu'
import { finishArch } from '../forest.js'

// The same timing arch as Granskaret, scaled to clear the entire course.
// The supports extend into the snow or water below the timing cells.
export function postalFinish(scene, halfWidth, clearance) {
  const finish = new Group()
  const width = 2 * halfWidth + 0.6
  const height = width * 0.088
  const beam = { width, depth: 0.85, height, y: clearance + height / 2 }
  const posts = [-halfWidth, halfWidth].map((x) => ({
    x,
    ground: 0,
    y: (clearance - 0.7) / 2,
    height: clearance + 1.1,
  }))
  finishArch(finish, { beam, posts }, 0, 0)
  scene.add(finish)
  return finish
}
