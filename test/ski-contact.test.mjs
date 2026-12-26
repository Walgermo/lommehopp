import test from 'node:test'
import assert from 'node:assert/strict'
import { skiContact, CONTACT_ACROSS, CONTACT_ALONG } from '../src/ski-contact.js'

test('Ski contact halves at one equivalent radius and fades with projected area', () => {
  const radius = Math.sqrt(CONTACT_ACROSS * CONTACT_ALONG)
  assert.equal(skiContact(0), 1)
  assert.ok(Math.abs(skiContact(radius) - 0.5) < 1e-12)
  assert.ok(Math.abs(skiContact(3 * radius) - 0.1) < 1e-12)
  assert.ok(skiContact(8) < 0.003)
})
