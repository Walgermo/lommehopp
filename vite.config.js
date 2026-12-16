import { readFile } from 'node:fs/promises'
import { defineConfig } from 'vite'
import { createApp } from './server.mjs'
export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'spillguide.html'] } },
  plugins: [
    {
      name: 'local-scores',
      configureServer(dev) {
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
})
