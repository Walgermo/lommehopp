import test from 'node:test'
import assert from 'node:assert/strict'
import { skiContacts, touchdown } from '../src/foley.js'
import { waterContacts } from '../src/water-sound.js'
import { samples } from '../src/skistua/sound.js'

const ctx = {
  createBuffer(channels, size, sampleRate) {
    const pcm = new Float32Array(size)
    assert.equal(channels, 1)
    return { sampleRate, getChannelData: () => pcm }
  },
}
const contacts = skiContacts(ctx)
const ski = { contacts, metal: {}, wood: {} }
function strike(options) {
  const result = new Map()
  touchdown(
    ski,
    (buf, gain, rate, pan, delay) => {
      assert.ok(buf && gain >= 0 && gain <= 1 && rate > 0 && Math.abs(pan) <= 1 && delay >= 0)
      result.set(buf, { gain, rate, pan, delay })
    },
    { force: 0.55, speed: 19, load: 2, ...options },
  )
  return result
}

test('Normal impact drives compression, travel speed widens the powder fan and load bends the ski', () => {
  const light = strike({ force: 0.1 }),
    firm = strike({ force: 0.9 })
  assert.ok(firm.get(contacts.pack).gain > light.get(contacts.pack).gain * 2)
  assert.ok(strike({ speed: 30 }).get(contacts.plume1).pan > strike({ speed: 8 }).get(contacts.plume1).pan)
  assert.ok(strike({ load: 5 }).get(contacts.flex).gain > strike({ load: 0 }).get(contacts.flex).gain)
  assert.equal(strike({ force: 0 }).size, 0)
})

test('Two independent plumes follow measured displacement. Ice and boards stay dry', () => {
  const left = strike({ throwL: 0.09, throwR: 0.01, deep: 1 })
  assert.ok(left.get(contacts.plume0).gain > left.get(contacts.plume1).gain)
  assert.ok(left.get(contacts.plume0).pan < 0 && left.get(contacts.plume1).pan > 0)
  assert.equal(left.get(contacts.pack).delay, 0)
  assert.ok(left.get(contacts.flex).delay < left.get(contacts.plume0).delay)
  assert.ok(left.get(contacts.plume1).gain > 0)
  assert.ok(!left.has(ski.metal))
  const ice = strike({ hard: 1 })
  assert.ok(ice.has(ski.metal) && !ice.has(contacts.plume0))
  const wood = strike({ deck: true })
  assert.ok(wood.has(ski.wood) && !wood.has(contacts.pack) && !wood.has(contacts.plume1))
})

test('Short procedural buffers taper to zero and remain finite across mobile and desktop rates', () => {
  const pcm = Object.values({ ...contacts, ...waterContacts(ctx) }).map((b) => b.getChannelData(0))
  for (const rate of [44100, 48000]) pcm.push(...Object.values(samples(rate)))
  for (const data of pcm) {
    assert.ok(data.every(Number.isFinite))
    assert.ok(data.some((x) => Math.abs(x) > 0.03))
    assert.ok(Math.abs(data[0]) < 0.0001 && Math.abs(data.at(-1)) < 0.0001)
  }
})
