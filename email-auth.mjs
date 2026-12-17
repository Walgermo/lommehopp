import { Rejection } from './integrity.mjs'

const invalid = () => new Rejection(403, 'Feil eller utløpt kode. Sjekk e-postadressen og prøv igjen.')

function address(input) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email))
    throw new Rejection(400, 'Skriv inn en gyldig e-postadresse.')
  return email
}

// The game keeps its own player key. Never forward Auth credentials, sessions,
// user metadata or provider error bodies to the browser.
export function emailAuth(url, key) {
  async function call(path, body) {
    if (!url || !key)
      throw new Rejection(503, 'E-postbekreftelse er ikke satt opp. Du kan spille solo som gjest.')
    const endpoint = new URL('/auth/v1/' + path, url)
    if (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(endpoint.hostname))
      throw Error('Invalid Auth backend')
    const res = await fetch(endpoint, {
      method: body ? 'POST' : 'DELETE',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: key,
        'Content-Type': 'application/json',
        ...(key.startsWith('eyJ') && { Authorization: 'Bearer ' + key }),
      },
      body: JSON.stringify(body),
    })
    if (res.status === 429) throw new Rejection(429, 'For mange forsøk. Vent litt og prøv igjen.')
    if (!res.ok) {
      // Do not reveal whether the address exists before proof of possession.
      if (path === 'otp' && !body.create_user && [400, 403, 422].includes(res.status)) {
        const error = await res.json().catch(() => null)
        if (['signup_disabled', 'user_not_found', 'otp_disabled'].includes(error?.error_code || error?.code))
          return
      }
      if (path === 'verify' && [400, 403, 422].includes(res.status)) throw invalid()
      throw new Rejection(503, 'E-posttjenesten er utilgjengelig. Prøv igjen senere.')
    }
    return res
  }
  return {
    async send(input, create = true) {
      await call('otp', { email: address(input), create_user: create })
    },
    async verify(input, token) {
      const email = address(input)
      if (typeof token !== 'string' || !/^\d{6,10}$/.test(token)) throw invalid()
      const res = await call('verify', { type: 'email', email, token })
      const { user, access_token } = await res.json()
      if (
        !access_token ||
        !user?.email_confirmed_at ||
        user.email?.toLowerCase() !== email ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(user.id)
      )
        throw invalid()
      return user.id
    },
    async remove(id) {
      await call('admin/users/' + encodeURIComponent(id))
    },
  }
}
