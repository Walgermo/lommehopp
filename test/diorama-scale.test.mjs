import assert from 'node:assert/strict'
import { test } from 'node:test'
import { METRE } from '../src/physics.js'
import {
  TOY_HEIGHT,
  TOY_SKI_LENGTH,
  RULE_LENGTH,
  PINE_CANOPY,
  MODEL_TREE_NEAR,
  MODEL_TREE_FAR,
  RUSH_BACKDROP_TREE,
  RUSH_DISTANT_TREE,
  FINISH_POST_HEIGHT,
  FINISH_ARCH_LIFT,
  PICNIC_SCALE,
  PICNIC_SCALE_PENDING,
  PICNIC_FRUIT_RADIUS,
  PICNIC_BOARD_HALF_X,
  cm,
  metres,
  modelTreeHeight,
  pineCanopyHeight,
  pineTrunkWidth,
} from '../src/diorama-scale.js'

test('toy ski length matches the published 21.2 cm modern ski', () => {
  assert.equal(Math.round(cm(TOY_SKI_LENGTH) * 10) / 10, 21.2)
})

test('toy height sits in the physical toy range (~12 cm)', () => {
  const heightCm = cm(TOY_HEIGHT)
  assert.ok(heightCm > 11 && heightCm < 13)
})

test('carpenter rule is a real 30 cm prop beside the toy', () => {
  assert.equal(Math.round(metres(RULE_LENGTH) * 100), 30)
  assert.ok(RULE_LENGTH > TOY_SKI_LENGTH)
})

test('visual pine canopy stays at or above the collision crown', () => {
  assert.ok(PINE_CANOPY >= 1)
  assert.ok(PINE_CANOPY < 2)
  for (const h of [4, 5.4, 7, 8.6]) {
    assert.ok(pineCanopyHeight(h) >= h)
  }
})

test('trunk instance width tracks collision radius', () => {
  assert.ok(Math.abs(pineTrunkWidth(0.42) * 0.042 - 0.42) < 1e-9)
})

test('model tree bands stay a few toy-heights tall, not full alpine timber', () => {
  const maxNear = MODEL_TREE_NEAR.max
  const maxRush = RUSH_BACKDROP_TREE.max
  assert.ok(maxNear < 12)
  assert.ok(maxRush < 14)
  assert.ok(maxNear / TOY_HEIGHT < 7)
  assert.ok(RUSH_DISTANT_TREE.max / TOY_HEIGHT < 7)
  assert.ok(MODEL_TREE_FAR.min > TOY_HEIGHT)
})

test('modelTreeHeight stays inside the requested band', () => {
  let i = 0
  const random = () => (i++ % 10) / 10
  for (let n = 0; n < 20; n++) {
    const h = modelTreeHeight(random, MODEL_TREE_NEAR)
    assert.ok(h >= MODEL_TREE_NEAR.min && h <= MODEL_TREE_NEAR.max)
  }
})

test('Froude metre scale is unchanged', () => {
  assert.equal(METRE, 0.08)
})

test('finish gate posts stay a few toy-heights, not metre towers', () => {
  assert.ok(FINISH_POST_HEIGHT < 7)
  assert.ok(FINISH_POST_HEIGHT / TOY_HEIGHT < 4)
  assert.ok(FINISH_ARCH_LIFT < FINISH_POST_HEIGHT)
})

test('picnic craft scale shrinks hikers and fruit together', () => {
  assert.equal(PICNIC_SCALE_PENDING, false)
  assert.ok(PICNIC_SCALE > 0.3 && PICNIC_SCALE < 0.6)
  // Adults ~11 u design × scale stay under ~40 cm craft figurines.
  assert.ok(cm(11 * PICNIC_SCALE) < 45)
  assert.ok(PICNIC_FRUIT_RADIUS < 0.47)
  assert.ok(PICNIC_BOARD_HALF_X < 1.78)
  assert.ok(Math.abs(PICNIC_FRUIT_RADIUS / 0.47 - PICNIC_SCALE) < 1e-9)
})
