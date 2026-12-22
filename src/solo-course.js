/**
 * Solo world dressing by course kind.
 *
 * Jump, race, freeride and endless share `makeScene`. Course-specific props
 * (stadium, summit flags, gondola, cable, crossing, branches) belong here so
 * adding a visual piece does not require hunting nested ternaries in the draw loop.
 */
import { summit } from './summit.js'
import { stadium } from './stadium.js'
import { raceKit } from './forest.js'
import { reference } from './scale.js'
import { keepsakes } from './keepsakes.js'
import { forestLift } from './crossing.js'
import { gondolaGlass, cableway, crossingLift, createDrop } from './drop.js'
import { lowBranches } from './twigs.js'
import { jumpField } from './jump.js'
import { raceTerrain } from './finish.js'
import { LENGTH as raceLength } from './physics.js'

export function soloTerrain(jump, mountain) {
  return jump ? jumpField : (mountain ?? raceTerrain)
}

export function soloCourseLength(mountain) {
  return mountain?.LENGTH ?? raceLength
}

export function isAlpineCourse(terrain) {
  return Boolean(terrain?.endless && terrain.treeline === Infinity)
}

/**
 * Attach course-only props. Lighting, sky, piste, forest and the jumper stay in `makeScene`.
 *
 * @param {import('three').Scene} scene
 * @param {object} opts
 */
export function attachSoloDressing(scene, { jump, mountain, alpine, height, length, mobile, terrain, sky, lighting }) {
  const glass = jump ? null : gondolaGlass(sky)
  return {
    flags: mountain ? summit(scene, mountain) : jump ? stadium(scene, lighting) : raceKit(scene, lighting),
    scaleProps: jump || mountain ? null : reference(scene),
    keepsakes: alpine || terrain.endless ? null : keepsakes(scene, terrain, lighting),
    gondola: jump ? null : createDrop(scene, glass),
    line: jump ? null : cableway(scene, height, 13.8, Math.min(length, 840)),
    crossing: jump || mountain ? null : crossingLift(scene, forestLift, glass),
    shoots: jump || alpine ? null : lowBranches(scene, mobile, terrain),
  }
}
