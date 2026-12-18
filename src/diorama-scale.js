// Miniature / diorama scale contract for Lommehopp.
//
// Simulation units use Froude similarity (see physics.js): METRE = 0.08 so
// one unit is 8 cm. The playable skier is a real toy (~12 cm tall, 21.2 cm ski).
// Scene props must read as a tabletop diorama around that toy — model trees and
// craft-scale set dressing — not full-size alpine timber next to a tiny athlete.
//
// Collision obstacle radii/heights in physics.js stay authoritative for
// gameplay and verified rankings. This module only drives *visual* scenery
// multipliers and shared size references for remaster work.

import { METRE } from './physics.js'

/** Measured hopper.glb axis-aligned size (modern toy). */
export const TOY_HEIGHT = 1.514
export const TOY_SKI_LENGTH = 2.65 // 21.2 cm — matches GUIDE.md

/** Real 30 cm carpenter's rule length in simulation units (src/scale.js). */
export const RULE_LENGTH = 0.3 / METRE

/**
 * Visual canopy height for collision pines, relative to obstacle `h`.
 * Must stay ≥ 1 so the collision crown (at height `h`) stays inside foliage.
 * Was 3.4 (full-size spruce look); ~1.35 reads as a dense model tree.
 */
export const PINE_CANOPY = 1.35

/** Decorative near-course model trees (no collision). Height range in units. */
export const MODEL_TREE_NEAR = Object.freeze({ min: 3.6, max: 8.2 })

/** Distant backdrop model trees. */
export const MODEL_TREE_FAR = Object.freeze({ min: 4.2, max: 9.5 })

/** Rush off-piste backdrop (was 35–164 unit “full-size” spruces). */
export const RUSH_BACKDROP_TREE = Object.freeze({ min: 5.2, max: 11.0 })

/** Rush far coastal bands beyond the playable face. */
export const RUSH_DISTANT_TREE = Object.freeze({ min: 4.5, max: 9.0 })

/**
 * Solo finish banners / MÅL arch (raceKit). Posts were 13 u (~1 m) — tower-scale
 * next to the toy. Target a craft-stick gate a few toy-heights tall.
 */
export const FINISH_POST_HEIGHT = 4.8
export const FINISH_ARCH_LIFT = 3.35
export const FINISH_ARCH_DEPTH = 2.05

/**
 * Picnic set (hikers + board + fruit + mitten) needs a coordinated visual+spill
 * retune — deferred so verified clementine trajectories stay intact.
 */
export const PICNIC_SCALE_PENDING = true

export function metres(units) {
  return units * METRE
}

export function cm(units) {
  return units * METRE * 100
}

/** Uniform random height inside `[min, max]`. */
export function modelTreeHeight(random, band = MODEL_TREE_NEAR) {
  return band.min + random() * (band.max - band.min)
}

/**
 * Instance width for a collision pine whose trunk mesh radius is 0.042 at
 * unit scale. Keeps the visual bole ≈ obstacle radius `r`.
 */
export const TRUNK_MESH_RADIUS = 0.042
export function pineTrunkWidth(r) {
  return r / TRUNK_MESH_RADIUS
}

export function pineCanopyHeight(h) {
  return h * PINE_CANOPY
}
