import { createServer } from 'node:http'
import { createRushHost } from '../rush-server.mjs'

// Private Vercel preview only. Neither a public build nor a URL parameter
// can start a game server on the production domain.
const enabled = process.env.VERCEL_ENV === 'preview' && process.env.RUSH_PREVIEW === '1'
// Optional pin for testing with a separate issuer without access to production data.
const key = process.env.RUSH_PUBLIC_KEY
const origins = [process.env.RUSH_ORIGINS, process.env.VERCEL_URL && 'https://' + process.env.VERCEL_URL]
  .filter(Boolean)
  .join(',')
const server = enabled
  ? createRushHost(origins, '/api/rush', key && Buffer.from(key, 'base64')).server
  : createServer((req, res) => res.writeHead(404).end())
if (!enabled)
  server.on('upgrade', (_, socket) => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'))
export default server
