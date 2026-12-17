import test from 'node:test'
import assert from 'node:assert/strict'
import { models } from '../src/models.js'
import { normalizeWardrobe, readWardrobe, saveWardrobe, starter, tabs, wardrobeKey } from '../src/wardrobe.js'
import { playableWardrobe } from '../src/wardrobe-play.js'
import { cacheProfile, forgetProfile } from '../src/rewards.js'
import { storage, sessionOnly } from '../src/storage.js'

test('recognizes only supported parts and colors and derives the model from the outfit', () => {
  const outfit = { ...starter(), body: 2, speed: 100 }
  outfit.colors.suit = 9
  const saved = normalizeWardrobe({ model: 'retro', outfit, slots: [outfit, null, null, outfit] })
  assert.equal(saved.model, 'alpine')
  assert.equal(saved.color, '#382278')
  assert.deepEqual(saved.slots, [saved.outfit, null, null])
  assert.equal(saved.outfit.speed, undefined)
  for (const key of tabs) {
    for (const n of [3, -1, NaN, '1', 0.5]) {
      assert.equal(normalizeWardrobe({ outfit: { ...outfit, [key]: n } }).outfit, null)
    }
    const invalid = { ...outfit, colors: { ...outfit.colors, [key]: 11 } }
    assert.deepEqual(normalizeWardrobe({ slots: [invalid] }).slots, [null, null, null])
  }
  for (const model of ['__proto__', {}, 'gold\0', 99, ['modern'], null]) {
    assert.equal(normalizeWardrobe({ model }).model, 'modern')
  }
})

test('keeps each original preset and the previous local suit selection', () => {
  for (const model of Object.keys(models)) {
    const saved = normalizeWardrobe({ model, color: 'red' })
    assert.equal(saved.model, model)
    assert.equal(saved.color, models[model][2])
  }
  storage.setItem('jumperType', 'gold')
  storage.setItem('suit-gold', '#099675')
  storage.setItem(wardrobeKey, 'broken')
  storage.setItem('lommehopp-skistue-demo-v2', JSON.stringify([null, starter(), null]))
  assert.deepEqual(readWardrobe(), {
    model: 'gold',
    color: '#099675',
    outfit: null,
    slots: [null, starter(), null],
  })
})

test('blocked storage keeps a playable guest in memory and rewards never erase saved colors', (t) => {
  const old = globalThis.window
  globalThis.window = new EventTarget()
  t.after(() => {
    if (!old) delete globalThis.window
    else globalThis.window = old
  })
  let changed
  window.addEventListener('wardrobechange', (e) => {
    changed = e.detail
  })
  const outfit = starter()
  outfit.colors.head = 8
  outfit.colors.suit = 10
  const saved = saveWardrobe({ outfit, slots: [outfit] })
  assert.ok(sessionOnly(wardrobeKey))
  assert.deepEqual(changed, saved)
  assert.deepEqual(readWardrobe(), saved)
  assert.deepEqual(playableWardrobe().outfit, starter())
  cacheProfile({id:'test', best:{race:1}, days:3})
  t.after(forgetProfile)
  assert.deepEqual(playableWardrobe(), saved)
  forgetProfile()
  assert.deepEqual(playableWardrobe().outfit, starter())
  assert.deepEqual(readWardrobe(), saved)
})
