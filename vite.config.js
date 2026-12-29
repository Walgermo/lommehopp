import { readFile } from 'node:fs/promises'
import { defineConfig, loadEnv } from 'vite'
import { attachRush } from './rooms.mjs'
import { rushOrigin } from './rush-url.mjs'
import { createApp } from './server.mjs'
export default defineConfig(({ mode }) => {
  const local = mode !== 'public' && !process.env.VERCEL && !process.env.VERCEL_ENV
  const remote = rushOrigin(loadEnv(mode, process.cwd()).VITE_RUSH_URL)
  const preview = !remote && process.env.VERCEL_ENV === 'preview' && process.env.RUSH_PREVIEW === '1'
  const hosted = preview || (!remote && process.env.VERCEL_ENV === 'production' && process.env.RUSH_BETA === '1')
  const rush = local || hosted || Boolean(remote)
  const input = ['index.html', 'fjellposten.html', 'spillguide.html', 'triksparken.html', 'vannsklie.html', 'krasj.html', 'hytta.html']
  if (rush) input.push('fjordrush.html')
  return {
    define: {
      __RUSH_ENABLED__: JSON.stringify(rush),
      ...(hosted && { 'import.meta.env.VITE_RUSH_URL': JSON.stringify('/api/rush') }),
    },
    build: { rolldownOptions: { input } },
    plugins: [
      {
        name: 'local-scores',
        configurePreviewServer(dev) {
          if (!local || remote || !dev.httpServer) return
          const api = createApp({ dbPath: ':memory:' })
          attachRush(dev.httpServer, { rushKey: api.rushKey, vault: api.rushVault })
          dev.middlewares.use('/api/profile', (req, res) => {
            req.url = req.originalUrl
            api.emit('request', req, res)
          })
          dev.httpServer.once('close', () => api.emit('close'))
        },
        configureServer(dev) {
          const api = createApp({
            dbPath: ':memory:',
            readIndex: () => readFile(new URL('./index.html', import.meta.url), 'utf8'),
          })
          if (local && !remote && dev.httpServer) attachRush(dev.httpServer, { rushKey: api.rushKey, vault: api.rushVault })
          dev.middlewares.use((req, res, next) =>
            req.url.startsWith('/api/') ||
            req.url.startsWith('/duell/') ||
            req.url.startsWith('/hopp/') ||
            req.url.startsWith('/fri/') ||
            req.url.startsWith('/tur/')
              ? api.emit('request', req, res)
              : next(),
          )
          dev.httpServer?.once('close', () => api.emit('close'))
        },
      },
    ],
  }
})
