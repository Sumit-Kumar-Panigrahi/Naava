import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import searchHandler from './api/search.js'
import artistHandler from './api/artist.js'
import syncHandler from './api/sync.js'
import guestPlaysHandler from './api/guest-plays.js'
import { createAuthHandlers } from './api/_lib/auth.js'

const authHandlers = createAuthHandlers()

function createApiMiddleware() {
  const routes = [
    { prefix: '/api/search', handler: searchHandler, label: '[api/search]' },
    { prefix: '/api/artist', handler: artistHandler, label: '[api/artist]' },
    { prefix: '/api/auth/session', handler: authHandlers.session, label: '[api/auth/session]' },
    { prefix: '/api/auth/login', handler: authHandlers.login, label: '[api/auth/login]' },
    { prefix: '/api/auth/signup', handler: authHandlers.signup, label: '[api/auth/signup]' },
    { prefix: '/api/auth/verify-otp', handler: authHandlers.verifyOtp, label: '[api/auth/verify-otp]' },
    { prefix: '/api/auth/resend-otp', handler: authHandlers.resendOtp, label: '[api/auth/resend-otp]' },
    { prefix: '/api/auth/logout', handler: authHandlers.logout, label: '[api/auth/logout]' },
    { prefix: '/api/auth/recover', handler: authHandlers.recover, label: '[api/auth/recover]' },
    { prefix: '/api/auth/password', handler: authHandlers.password, label: '[api/auth/password]' },
    { prefix: '/api/auth/google', handler: authHandlers.google, label: '[api/auth/google]' },
    { prefix: '/api/auth/callback', handler: authHandlers.callback, label: '[api/auth/callback]' },
    { prefix: '/api/sync', handler: syncHandler, label: '[api/sync]' },
    { prefix: '/api/guest-plays', handler: guestPlaysHandler, label: '[api/guest-plays]' },
  ]

  return (req, res, next) => {
    const url = req.url || ''
    const route = routes.find(({ prefix }) => url === prefix || url.startsWith(`${prefix}?`))
    if (!route) {
      next()
      return
    }

    Promise.resolve(route.handler(req, res)).catch(() => {
      console.error(`${route.label} Unhandled server error`)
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
    for (const key of ['YOUTUBE_API_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'APP_ORIGIN', 'GUEST_COOKIE_SECRET']) {
      if (!process.env[key] && env[key]) {
        process.env[key] = env[key]
      }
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
