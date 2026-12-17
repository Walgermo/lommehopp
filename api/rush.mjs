import { blobBoards } from '../blob-boards.mjs'
import { createServer } from 'node:http'
import { createRushHost } from '../rush-server.mjs'

// Keep test origins and keys isolated from the live profile issuer.
const production = process.env.VERCEL_ENV === 'production'
const enabled = production
  ? process.env.RUSH_BETA === '1'
  : process.env.VERCEL_ENV === 'preview' && process.env.RUSH_PREVIEW === '1'
// Optional pin for testing with a separate issuer without access to production data.
const key = production ? undefined : process.env.RUSH_PUBLIC_KEY
const origins = production
  ? 'https://lommehopp.com,https://www.lommehopp.com'
  : [process.env.RUSH_ORIGINS, process.env.VERCEL_URL && 'https://' + process.env.VERCEL_URL]
      .filter(Boolean)
      .join(',')
const server = enabled
  ? createRushHost(origins, '/api/rush', key && Buffer.from(key, 'base64'),
      production && (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) ? blobBoards().vault : undefined).server
  : createServer((req, res) => res.writeHead(404).end())
if (!enabled)
  server.on('upgrade', (_, socket) => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'))
export default server
