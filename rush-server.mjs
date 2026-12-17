import { createServer } from 'node:http'
import { attachRush } from './rooms.mjs'

// The standalone host serves no files, scores or credentials. Require the
// web app's exact origins here, even when the proxy rewrites the Host header.
export function createRushHost(allow = process.env.RUSH_ORIGINS, path = '/ws/rush', pinnedKey, vault, router) {
  const origins = (allow ?? '').split(',').map((value) => value.trim())
  for (const origin of origins) {
    const url = URL.parse(origin)
    if (
      url?.origin !== origin ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      )
    )
      throw new Error('RUSH_ORIGINS must list exact HTTPS origins, e.g. https://lommehopp.com')
  }
  const server = createServer((req, res) => {
    const healthy = (req.method === 'GET' || req.method === 'HEAD') && req.url === '/healthz'
    res.writeHead(healthy ? 200 : 404, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' })
    res.end(healthy ? 'ok\n' : '')
  })
  // Trust only the configured game server, never a URL from a join packet.
  let pending
  async function getKey() {
    const url = new URL('/api/profile?rush=key', origins[0])
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4500) })
    if (!response.ok) throw Error('Profile service unavailable')
    return (await response.json()).key
  }
  function rushKey() {
    if (pinnedKey) return pinnedKey
    return (pending ??= getKey().catch((error) => {
      setTimeout(() => { pending = null }, 5000).unref()
      throw error
    }))
  }
  const stop = attachRush(server, { origins, path, rushKey, vault, router })
  return {
    server,
    shutdown() {
      stop()
      server.close()
      server.closeAllConnections()
    },
  }
}

if (import.meta.main) {
  const host = process.env.HOST || '127.0.0.1'
  const { server, shutdown } = createRushHost()
  server.listen(Number(process.env.PORT || 4174), host, () => {
    console.log(`Fjordrush: http://${host}:${server.address().port}/healthz`)
  })
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
