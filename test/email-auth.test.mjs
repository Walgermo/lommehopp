import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { emailAuth } from '../email-auth.mjs'

test('Auth only accepts a confirmed identity for the submitted address and never returns the session', async (t) => {
  const auth = emailAuth('https://auth.invalid', 'test-only')
  const email = 'mail@example.com'
  const id = randomUUID()
  let user = { id, email, user_metadata: { email_verified: true } }
  const call = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/auth/v1/verify')
    assert.deepEqual(JSON.parse(options.body), { email, type: 'email', token: '00123456' })
    return Response.json({ access_token: 'private', user })
  })
  await assert.rejects(auth.send('invalid'), { status: 400 })
  await assert.rejects(auth.verify(email, 123456), { status: 403 })
  assert.equal(call.mock.callCount(), 0)
  const verify = () => auth.verify(' MAIL@EXAMPLE.COM ', '00123456')
  await assert.rejects(verify(), { status: 403 })
  user = { id, email: 'wrong@example.com', email_confirmed_at: new Date().toISOString() }
  await assert.rejects(verify(), { status: 403 })
  user.email = email
  assert.equal(await verify(), id)
})

test('Missing provider configuration never permits local self-verification', async () => {
  const auth = emailAuth()
  await assert.rejects(auth.send('mail@example.com'), { status: 503 })
  await assert.rejects(auth.verify('mail@example.com', '12345678'), { status: 503 })
})

test('Login requests cannot create accounts or disclose an unknown address', async (t) => {
  const auth = emailAuth('https://auth.invalid', 'test-only')
  const email = 'test@example.com'
  let response = () => Response.json({ error_code: 'otp_disabled' }, { status: 422 })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/auth/v1/otp')
    assert.deepEqual(JSON.parse(options.body), { email, create_user: false })
    return response()
  })
  assert.equal(await auth.send(email, false), undefined)
  response = () => Response.json({})
  assert.equal(await auth.send(email, false), undefined)
  response = () => Response.json({}, { status: 429 })
  await assert.rejects(auth.send(email, false), { status: 429 })
})
