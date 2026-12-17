import { readFile } from 'node:fs/promises'
import { defineConfig, loadEnv } from 'vite'
import { attachRush } from './rooms.mjs'
import { rushOrigin } from './rush-url.mjs'
import { createApp } from './server.mjs'
export default defineConfig(({ mode }) => {
  const local = mode !== 'public' && !process.env.VERCEL && !process.env.VERCEL_ENV
  const remote = rushOrigin(loadEnv(mode, process.cwd()).VITE_RUSH_URL)
  const rush = local || Boolean(remote)
  const input = ['index.html', 'spillguide.html', 'triksparken.html']
  if (rush) input.push('fjordrush.html')
  return {
    define: { __RUSH_ENABLED__: JSON.stringify(rush) },
    build: { rolldownOptions: { input } },
    plugins: [
      {
        name: 'local-scores',
        configurePreviewServer(dev) {
          if (local && !remote && dev.httpServer) attachRush(dev.httpServer)
        },
        configureServer(dev) {
          if (local && !remote && dev.httpServer) attachRush(dev.httpServer)
          const api = createApp({
            dbPath: ':memory:',
            readIndex: () => readFile(new URL('./index.html', import.meta.url), 'utf8'),
          })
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
