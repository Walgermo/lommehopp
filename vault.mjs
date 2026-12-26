// Private single-key transactions. A transform may run again after a concurrent write.
import { setTimeout as delay } from 'node:timers/promises'

export function sqliteVault(db) {
  db.exec('CREATE TABLE IF NOT EXISTS integrity (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
  const find = db.prepare('SELECT value FROM integrity WHERE id=?')
  const store = db.prepare('INSERT OR REPLACE INTO integrity VALUES(?,?)')
  const read = (key) => JSON.parse(find.get(key)?.value ?? 'null')
  let findProfile
  return {
    read,
    profileByAuth(authId) {
      // Only pay for an index on databases that actually use local email login.
      // Include the owner key to preserve the old key scan order for duplicates.
      if (!findProfile) {
        db.exec(`CREATE INDEX IF NOT EXISTS integrity_profile_auth
          ON integrity(json_extract(value, '$.authId'), id)
          WHERE id GLOB 'profiles/*' AND json_type(value, '$.authId') = 'text'`)
        findProfile = db.prepare(`SELECT id, value FROM integrity
          WHERE id GLOB 'profiles/*' AND json_type(value, '$.authId') = 'text'
            AND json_extract(value, '$.authId') = ?
          ORDER BY id LIMIT 1`)
      }
      const row = findProfile.get(authId)
      if (row) return { owner: row.id.slice('profiles/'.length), profile: JSON.parse(row.value) }
    },
    async *keys(prefix, { withVersion = false } = {}) {
      const keys = db.prepare('SELECT id FROM integrity WHERE id GLOB ?')
      for (const { id } of keys.all(prefix + '*')) {
        const key = id.slice(prefix.length)
        yield withVersion ? { key } : key
      }
    },
    update(key, change) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = change(read(key))
        store.run(key, JSON.stringify(result))
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

// Vercel weakens the same quoted object tag when serving a compressed
// response. Conditional writes expect the original PUT tag. Keep it bound
// to this GET's content, never a later HEAD which could race another write.
export function writeTag(etag) {
  if (!etag) throw Error('Missing private ETag')
  return etag.replace(/^W\/(?=")/, '')
}

export function blobVault(sdk, prefix) {
  const path = (key) => prefix + '/integrity/' + key + '.json'
  async function load(key) {
    const { get } = await sdk()
    const object = await get(path(key), { access: 'private', useCache: false })
    if (!object) return { value: null }
    return { etag: writeTag(object.blob.etag), value: await new Response(object.stream).text() }
  }
  return {
    async *keys(folder, { withVersion = false } = {}) {
      const { list } = await sdk()
      const base = prefix + '/integrity/' + folder
      let cursor
      do {
        const page = await list({ prefix: base, cursor, limit: 1000 })
        for (const blob of page.blobs) {
          const key = blob.pathname.slice(base.length, -5)
          yield withVersion ? { key, version: blob.etag } : key
        }
        cursor = page.hasMore ? page.cursor : undefined
      } while (cursor)
    },
    async read(key) {
      return JSON.parse((await load(key)).value)
    },
    async update(key, change) {
      const { put, BlobPreconditionFailedError } = await sdk()
      for (let i = 0; ; i++) {
        const { etag, value } = await load(key)
        const result = change(JSON.parse(value))
        const next = JSON.stringify(result)
        if (next === value) return result
        try {
          await put(path(key), next, {
            access: 'private',
            addRandomSuffix: false,
            contentType: 'application/json',
            ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
          })
          return result
        } catch (error) {
          if (
            i >= 6 ||
            (!(error instanceof BlobPreconditionFailedError) && (etag || !(await load(key)).etag))
          )
            throw error
          await delay((8 + Math.random() * 12) * 2 ** i)
        }
      }
    },
  }
}
