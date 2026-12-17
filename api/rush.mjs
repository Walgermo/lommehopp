import { blobBoards } from '../blob-boards.mjs'
import { rushRouter } from '../rush-router.mjs'
import { rushChannel } from '../rush-channel.mjs'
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
const vault = enabled && production && (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
  ? blobBoards().vault : undefined
const { LH_SUPABASE_URL, LH_SUPABASE_SECRET } = process.env
const router = vault && LH_SUPABASE_URL && LH_SUPABASE_SECRET?.startsWith('sb_secret_') && process.env.RUSH_SHARED !== '0'
  ? rushRouter(vault, rushChannel(LH_SUPABASE_URL, LH_SUPABASE_SECRET), LH_SUPABASE_SECRET) : undefined
const server = enabled
  ? createRushHost(origins, '/api/rush', key && Buffer.from(key, 'base64'), vault, router).server
  : createServer((req, res) => res.writeHead(404).end())
if (!enabled)
  server.on('upgrade', (_, socket) => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'))
export default server
