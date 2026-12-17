import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { toyFinish } from '../src/toy-finish.js'

function materials(model) {
  const glb = readFileSync(new URL('../public/' + model + '.glb', import.meta.url))
  const { materials } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
  return Object.fromEntries(
    materials.map(({ name, pbrMetallicRoughness: p }) => [
      name,
      Object.freeze({ name, roughness: p.roughnessFactor, metalness: p.metallicFactor }),
    ]),
  )
}

test('Hjelm og dress av samme støp får ulik glans uten å endre originalen i Skistua', () => {
  for (const model of ['hopper', 'retro', 'classic']) {
    const { Rubber } = materials(model)
    const [shell, shellMetal] = toyFinish('head', Rubber)
    const [suit, suitMetal] = toyFinish('torso', Rubber)
    assert.ok(shell < Rubber.roughness && Rubber.roughness < suit)
    assert.equal(shellMetal, 0)
    assert.equal(suitMetal, 0)
  }
})

test('Stålkant, lakkert ski og såle har ulike materialegenskaper på alle fire skiene med trykk', () => {
  for (const model of ['hopper', 'alpine', 'classic', 'vintage']) {
    const { Steel, Lacquer, Tread } = materials(model)
    const [edge, steel] = toyFinish('ski', Steel)
    const [deck, lacquer] = toyFinish('ski', Lacquer)
    assert.ok(edge < deck && deck < Tread.roughness)
    assert.ok(steel > lacquer && lacquer > Tread.metalness)
    assert.deepEqual(toyFinish('bootL', Tread), [Tread.roughness, Tread.metalness])
  }
})
