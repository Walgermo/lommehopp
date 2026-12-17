import { readFile } from 'node:fs/promises'
import { defineConfig } from 'vite'
import { attachRush } from './rooms.mjs'
import { createApp } from './server.mjs'
export default defineConfig(({ mode }) => {
  const localModes = mode !== 'public' && !process.env.VERCEL && !process.env.VERCEL_ENV
  const input = ['index.html', 'spillguide.html']
  if (localModes) input.push('fjordrush.html', 'triksparken.html')
  return {
    define: { __LOCAL_MODES__: JSON.stringify(localModes) },
    build: { rolldownOptions: { input } },
    plugins: [
      {
        name: 'local-scores',
        configurePreviewServer(dev) {
          if (localModes && dev.httpServer) attachRush(dev.httpServer)
        },
        configureServer(dev) {
          if (localModes && dev.httpServer) attachRush(dev.httpServer)
          const api = createApp({
            dbPath: ':memory:',
            localModes,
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
