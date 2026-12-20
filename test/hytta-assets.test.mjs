import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// These glTF names and attributes drive the material batches. A Blender
// re-export with a renamed node can otherwise silently turn glass opaque.
function kit(name) {
  const data = readFileSync(new URL('../public/hytta/' + name + '.glb', import.meta.url))
  const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)))
  const meshes = new Map()
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue
    const [p] = gltf.meshes[node.mesh].primitives
    assert.ok(gltf.accessors[p.indices].count > 0, node.name)
    assert.ok(p.attributes.NORMAL != null && p.attributes.COLOR_0 != null, node.name)
    meshes.set(node.name, { surface: gltf.materials?.[p.material]?.name, uv: p.attributes.TEXCOORD_0 })
  }
  return meshes
}

test('The breakable goblet has a separate fill, and the roast carries the rind material', () => {
  const dinner = kit('jul')
  assert.equal(dinner.get('julglass__saft').surface, 'Julebrus')
  for (const part of ['foot', 'stem', 'lip0', 'lip1', 'lip2'])
    assert.equal(dinner.get('julglass__' + part).surface, 'Krystall')
  for (const cut of ['ribbe__cut0', 'julplate__svor']) assert.equal(dinner.get(cut).surface, 'Stekeskorpe')
})

test('The fireplace and window fixtures retain baked colours and texture coordinates', () => {
  for (const [file, names] of [
    ['fireplace', ['slate', 'hardware', 'oak']],
    ['fittings', ['folds', 'rings', 'cord', 'sconce', 'chimney', 'pendant', 'opal']],
  ]) {
    const pieces = kit(file)
    for (const name of names) assert.ok(pieces.get(name)?.uv != null, name)
  }
})

test('The miniature place settings and Advent decorations keep their individual meshes', () => {
  const setting = kit('setting')
  assert.equal(setting.get('fork__steel').surface, 'Gaffel')
  assert.equal(setting.get('knife__steel').surface, 'Bordkniv')
  assert.equal(setting.get('napkin__linen').surface, 'Julelin')
  assert.equal(setting.get('satsuma__peel').surface, 'Klementin')
  const advent = kit('advent')
  for (const part of ['arch', 'flames', 'paper', 'poinsettia']) assert.ok(advent.has(part))
})

test('Metal Max Norwegian models have independently detachable pieces', () => {
  const parts = [...kit('julestue').keys()]
  for (const name of [
    'julebrus',
    'kransekake',
    'pepperkakehus',
    'kaffe',
    'nisse',
    'kule',
    'bruskasse',
    'serinakake',
  ])
    assert.ok(parts.filter((part) => part.startsWith(name + '__')).length >= 2, name)
  assert.equal(parts.filter((part) => part.startsWith('kransekake__ring')).length, 12)
})
