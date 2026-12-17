import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { nickname } from './src/nickname.js'

// This key signs only Fjordrush challenges. The room service only gets the public half.
export function rushIssuer(vault) {
  let pending
  function keys() {
    return (pending ??= Promise.resolve(
      vault.update(
        'rush-key-v1',
        (old) =>
          old ||
          generateKeyPairSync('ed25519', {
            privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
            publicKeyEncoding: { format: 'pem', type: 'spki' },
          }),
      ),
    ).catch((err) => {
      pending = null
      throw err
    }))
  }
  return {
    publicKey: async () => (await keys()).publicKey,
    async issue(profile, challenge, look) {
      const id = createHash('sha256')
        .update('fjordrush:' + profile.id)
        .digest('base64url')
      const body = Buffer.from(JSON.stringify({ challenge, id, name: profile.name, look }))
      const signature = sign(null, body, (await keys()).privateKey)
      return body.toString('base64url') + '.' + signature.toString('base64url')
    },
  }
}

// A ticket is bound to one socket's unpredictable challenge. The join deadline
// bounds its lifetime without a shared clock or an inventory of used tickets.
export function verifyRush(key, challenge, ticket) {
  if (typeof ticket !== 'string' || !/^[\w-]+\.[\w-]{86}$/.test(ticket)) return null
  const [encoded, signature] = ticket.split('.')
  const body = Buffer.from(encoded, 'base64url')
  const publicKey = createPublicKey(key)
  if (
    publicKey.asymmetricKeyType !== 'ed25519' ||
    !verify(null, body, publicKey, Buffer.from(signature, 'base64url'))
  )
    return null
  const data = JSON.parse(body)
  if (data.challenge !== challenge || !data.id || !nickname(data.name)) return null
  return { id: data.id, name: data.name, look: data.look }
}
