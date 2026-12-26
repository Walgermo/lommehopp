import { randomUUID } from 'node:crypto'
import { emailAuth } from './email-auth.mjs'
import { Rejection } from './integrity.mjs'
import { nickname } from './src/nickname.js'
import { normalizeWardrobe } from './src/wardrobe.js'
import { dailyGoal, colorsFor, disciplineFor } from './src/goals.js'

// Same atomic update contract as the local SQLite vault. Use a random revision
// so an old write cannot match an account deleted and re-created in between.
export function supabaseProfiles(url, key) {
  const endpoint = new URL('/rest/v1/lommehopp_profiles', url)
  if (
    !key ||
    (!/^https:$/.test(endpoint.protocol) && !['localhost', '127.0.0.1'].includes(endpoint.hostname))
  )
    throw Error('Invalid profile backend configuration')
  async function call(query, method = 'GET', data) {
    const res = await fetch(endpoint.href + query, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
      headers: {
        apikey: key,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(key.startsWith('eyJ') && { Authorization: 'Bearer ' + key }),
      },
      body: data && JSON.stringify(data),
    })
    if (res.status === 409) {
      const error = await res.json()
      if (error.code === '23505' && error.message?.includes('auth_user_id'))
        throw new Rejection(409, 'Denne e-postadressen har allerede en profil. Velg Logg inn.')
      if (method === 'POST') return null
    }
    if (!res.ok) throw Error('Profile store HTTP ' + res.status)
    const row = (await res.json())[0]
    if (row) row.profile.authId = row.auth_user_id
    return row
  }
  const where = (owner) => '?owner=eq.' + owner
  return {
    // Supabase removes the profile and login together via ON DELETE CASCADE.
    deleteVerified: emailAuth(url, key).remove,
    byAuth: (id) => call('?auth_user_id=eq.' + encodeURIComponent(id)),
    async read(owner) {
      return (await call(where(owner)))?.profile
    },
    async update(owner, change) {
      for (let i = 0; i < 4; i++) {
        const row = await call(where(owner))
        const profile = change(row?.profile)
        if ((profile == null && !row) || profile === row?.profile) return profile
        const { authId, ...details } = profile ?? {}
        const value = { owner, revision: randomUUID(), profile: details, auth_user_id: authId }
        const saved = row
          ? await call(
              where(owner) + '&revision=eq.' + row.revision,
              profile ? 'PATCH' : 'DELETE',
              profile && value,
            )
          : await call('', 'POST', value)
        if (saved) return profile
      }
      throw new Rejection(409, 'Profilen ble endret. Prøv igjen.')
    },
  }
}

export function profileStore(vault, url, key) {
  if (url || key) {
    try {
      return supabaseProfiles(url, key)
    } catch {
      // Do not split profiles across backends or block guest play on a configuration error.
      const unavailable = () => {
        throw new Rejection(503, 'Profiltjenesten er utilgjengelig.')
      }
      return { read: unavailable, update: unavailable, byAuth: unavailable }
    }
  }
  return {
    // Local SQLite only. Hosted profiles use the unique Supabase Auth index.
    async byAuth(id) {
      if (vault.profileByAuth && typeof id === 'string') return vault.profileByAuth(id)
      for await (const owner of vault.keys('profiles/')) {
        const profile = await vault.read('profiles/' + owner)
        if (profile?.authId === id) return { owner, profile }
      }
    },
    read: (owner) => vault.read('profiles/' + owner),
    update: (owner, change) => vault.update('profiles/' + owner, change),
  }
}

export function wardrobe(input, profile) {
  const result = normalizeWardrobe(input)
  const allowed = colorsFor(profile)
  for (const item of [result.outfit, ...result.slots]) {
    if (item && Object.values(item.colors).some((id) => id >= 8 && !allowed.includes(id)))
      throw new Rejection(403, 'Fargen er ikke låst opp på denne profilen.')
  }
  return result
}

export async function profileRequest(store, { owner, racer, bound }, data, now = Date.now(), auth) {
  function check(profile) {
    if (bound && profile?.id.replaceAll('-', '') !== bound)
      throw new Rejection(404, 'Profilen finnes ikke lenger.')
    return profile
  }
  if (data.action === 'read') {
    const profile = check(await store.read(owner))
    if (!profile) throw new Rejection(404, 'Fant ingen profil. Sjekk spillerkoden.')
    // An original code proves both identities. Never infer ownership from
    // a display name, which may already belong to a different player.
    if (!bound && !profile.scoreOwner && profile.authId)
      return store.update(owner, (old) => {
        if (old?.id !== profile.id) throw new Rejection(404, 'Profilen finnes ikke lenger.')
        return old.scoreOwner ? old : { ...old, scoreOwner: racer }
      })
    return profile
  }
  // Verify once, outside the retryable optimistic write. Never take an
  // identity or a verification flag from the request body.
  const linking = data.action === 'verify'
  let authId
  if (data.action === 'register' || linking || data.action === 'delete') {
    const existing = check(await store.read(owner))
    if (data.action === 'register') {
      if (existing) throw new Rejection(409, 'Det finnes allerede en profil. Velg Logg inn.')
    } else if (!existing || existing.id !== data.id) {
      throw new Rejection(404, 'Profilen finnes ikke lenger.')
    }
    if (linking && existing.authId) throw new Rejection(409, 'E-posten er allerede bekreftet.')
    if (data.action !== 'delete' || existing.authId) {
      authId = await auth.verify(data.email, data.token)
      if (!authId) throw new Rejection(403, 'Bekreft e-posten først.')
    }
    if (data.action === 'delete' && existing.authId) {
      if (authId !== existing.authId) throw new Rejection(403, 'Bruk profilens e-postadresse.')
      if (store.deleteVerified) {
        await store.deleteVerified(authId)
        return null
      }
    }
  }
  return store.update(owner, (old) => {
    check(old)
    if (data.action === 'register') {
      if (old) throw new Rejection(409, 'Det finnes allerede en profil. Velg Logg inn.')
      const name = nickname(data.name)
      if (!name) throw new Rejection(400, 'Velg et spillernavn på 1–16 tegn.')
      return {
        id: randomUUID(),
        authId,
        scoreOwner: racer,
        created: now,
        name,
        wardrobe: wardrobe(data.wardrobe, null),
        version: 1,
        best: {},
        days: 0,
        last: null,
      }
    }
    if (!old || old.id !== data.id) throw new Rejection(404, 'Profilen finnes ikke lenger.')
    if (linking || data.action === 'delete') {
      if (old.authId && (linking || old.authId !== authId))
        throw new Rejection(409, 'Profilen er endret. Hent den på nytt.')
      return linking ? { ...old, authId, scoreOwner: racer } : null
    }
    if (data.action !== 'save') throw new Rejection(400, 'Ukjent profilvalg.')
    if (old.version !== data.version) throw new Rejection(409, 'Utstyret er endret på en annen enhet.')
    const name = nickname(data.name)
    if (!name) throw new Rejection(400, 'Ugyldig navn.')
    return { ...old, name, wardrobe: wardrobe(data.wardrobe, old), version: old.version + 1 }
  })
}

// Only called after the server has replayed and accepted the run. Max/min
// and one Oslo date make retries idempotent without storing a second run log.
export function award(old, id, issued, day, mode, score, seed) {
  if (!old || old.id !== id || issued < old.created || !(score > 0)) return old
  const best = old.best[mode]
  const improved = !best || (mode === 'race' ? score < best : score > best)
  const daily = (!old.last || day > old.last) && dailyGoal(day) === disciplineFor(mode)
  if (!improved && !daily) return old
  return {
    ...old,
    ...(improved && { best: { ...old.best, [mode]: score }, ...(disciplineFor(mode) === 'tur' && { seed }) }),
    ...(daily && { days: old.days + 1, last: day }),
  }
}
