import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import searchHandler from './api/search.js'

function createApiMiddleware() {
  return (req, res, next) => {
    const url = req.url || ''
    if (url !== '/api/search' && !url.startsWith('/api/search?')) {
      next()
      return
    }

    Promise.resolve(searchHandler(req, res)).catch(() => {
      console.error('[api/search] Unhandled server error')
      if (!res.headersSent) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } }))
      } else if (!res.writableEnded) {
        res.end()
      }
    })
  }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'serve' || command === 'preview') {
    const env = loadEnv(mode, process.cwd(), '')
    if (!process.env.YOUTUBE_API_KEY && env.YOUTUBE_API_KEY) {
      process.env.YOUTUBE_API_KEY = env.YOUTUBE_API_KEY
    }
  }

  const apiMiddleware = createApiMiddleware()

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'naava-api-dev',
        configureServer(server) {
          server.middlewares.use(apiMiddleware)
        },
        configurePreviewServer(server) {
          server.middlewares.use(apiMiddleware)
        },
      },
    ],
  }
})
