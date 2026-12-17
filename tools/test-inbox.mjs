// Only injected into disposable test servers, never into the game or dev server.
import { randomInt, randomUUID } from 'node:crypto'
import { Rejection } from '../integrity.mjs'

export function testInbox() {
  const codes = new Map()
  const users = new Map()
  const auth = {
    async send(email) {
      codes.set(email, String(randomInt(10000000, 100000000)))
    },
    async verify(email, token) {
      if (!token || codes.get(email) !== token) throw new Rejection(403, 'Feil eller utløpt kode.')
      codes.delete(email)
      if (!users.has(email)) users.set(email, randomUUID())
      return users.get(email)
    },
  }
  async function proof(email) {
    await auth.send(email)
    return { email, token: codes.get(email) }
  }
  async function confirm(page, email) {
    await page.fill('#playerEmail', email)
    await page.click('#emailSubmit')
    await page.waitForSelector('#emailToken:enabled')
    await page.fill('#emailToken', codes.get(email))
    await page.click('#emailSubmit')
    await page.waitForSelector('#emailDialog', { state: 'detached' })
  }
  return { auth, proof, confirm }
}
