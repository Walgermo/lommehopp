import data from './rig-data.json' with { type: 'json' }
import { physicsRig } from './src/rig.js'
import { collision, fallHeight, fallPose, simulateFall } from './src/fall.js'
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
  const rig = physicsRig(data[id])
  const { x, s, yaw, pitch, roll, lean, snowRoll = 0, air, tick, shock } = run
  rig.root.position.set(x, fallHeight(run), -s)
  rig.root.rotation.set(pitch, -yaw, roll + snowRoll * 0.31, 'YXZ')
  rig.pose(lean - snowRoll * 1.75, clamp(air * 1.6), tick / 120, shock)
  // Scoring reads the fixed collision field but never uploads a snow texture.
  const bed = impactBed(terrain, null, false)
  bed.reset(x, -s)
  const fall = simulateFall(fallPose(rig), contact, run, terrain, bed)
  for (let i = 0; i < 1200 && !fall.settled; i++) {
    fall.step()
    bed.step(fall.by)
  }
  return fall.score()
}
