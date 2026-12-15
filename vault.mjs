// Private single-key transactions. A transform may run again after a concurrent write.
import { setTimeout as delay } from 'node:timers/promises'

export function sqliteVault(db) {
  db.exec('CREATE TABLE IF NOT EXISTS integrity (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
  const find = db.prepare('SELECT value FROM integrity WHERE id=?')
  const store = db.prepare('INSERT OR REPLACE INTO integrity VALUES(?,?)')
  const read = (key) => JSON.parse(find.get(key)?.value ?? 'null')
  return {
    read,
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

export function blobVault(sdk, prefix) {
  const path = (key) => prefix + '/integrity/' + key + '.json'
  async function load(key) {
    const { get } = await sdk()
    const object = await get(path(key), { access: 'private', useCache: false })
    if (!object) return { value: null }
    if (!object.blob.etag) throw Error('Missing private ETag')
    return { etag: object.blob.etag, value: await new Response(object.stream).text() }
  }
  return {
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
