import test from 'node:test'
import assert from 'node:assert/strict'
import { rushOrigin } from '../rush-url.mjs'

test('Public Fjordrush requires an explicit secure room URL without credentials or extra parameters', () => {
  assert.equal(rushOrigin(), null)
  assert.equal(rushOrigin(''), null)
  assert.equal(rushOrigin('wss://rooms.example.org:8443/ws/rush'), 'wss://rooms.example.org:8443')
  for (const address of [
    'ws://rooms.example.org/ws/rush',
    'https://rooms.example.org/ws/rush',
    'wss://rooms.example.org/',
    'wss://user:pass@rooms.example.org/ws/rush',
    'wss://rooms.example.org/ws/rush?room=abc',
    'wss://rooms.example.org/ws/rush#fragment',
    'wss://rooms.example.org/extra/../ws/rush',
    'wss:rooms.example.org/ws/rush',
    '/ws/rush',
  ])
    assert.throws(() => rushOrigin(address), /VITE_RUSH_URL/)
})
