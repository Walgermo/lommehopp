import { Group, Object3D } from 'three'
import data from './rig-data.json' with { type: 'json' }
import { makeRig } from './src/rig.js'
import { collision, fallPose, simulateFall } from './src/fall.js'
import { impactBed } from './src/impact.js'
import { clamp } from './src/physics.js'
import { raceTerrain } from './src/finish.js'
import { jumpField } from './src/jump.js'

export function replayFall(run, model = 'modern', mountain) {
  const terrain = run.jump ? jumpField : (mountain ?? raceTerrain)
  terrain.focus?.(run.x, run.s)
  const contact = collision(run, terrain)
  if (!contact?.dynamic) return null
  const id = model === 'modern' ? 'hopper' : ['gold', 'nineties'].includes(model) ? 'retro' : model
  if (typeof id !== 'string' || !Object.hasOwn(data, id)) return null
  const group = new Group()
  for (const [name, translation, rotation] of data[id]) {
    const part = new Object3D()
    part.name = name
    if (translation) part.position.fromArray(translation)
    if (rotation) part.quaternion.fromArray(rotation)
    group.add(part)
  }
  const rig = makeRig(group)
  const { x, y, s, yaw, pitch, roll, lean, snowRoll = 0, sink, air, tick, shock } = run
  rig.root.position.set(x, y + 0.016 - sink * 0.64, -s)
  rig.root.rotation.set(pitch, -yaw, roll + snowRoll * 0.31, 'YXZ')
  rig.pose(lean - snowRoll * 1.75, clamp(air * 1.6), tick / 120, shock)
  const bed = impactBed(terrain)
  bed.reset(x, -s)
  const fall = simulateFall(fallPose(rig), contact, run, terrain, bed)
  for (let i = 0; i < 1200 && !fall.settled; i++) {
    fall.step()
    bed.step(fall.by)
  }
  return fall.score()
}
