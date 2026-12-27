import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Server-side proxy for Lichess APIs.
 *
 * We use a small Node https-based middleware instead of Vite's built-in proxy so
 * that long-lived NDJSON streams (event stream, game stream) are flushed to the
 * browser immediately. The Lichess token is injected here and never reaches the
 * client bundle.
 */
function lichessProxy(prefixes: Record<string, string>, token: string | undefined): Plugin {
  const handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const prefix = Object.keys(prefixes).find((key) => req.url === key || req.url?.startsWith(`${key}/`) || req.url?.startsWith(`${key}?`))
    if (!prefix || !req.url) return next()

    let target: URL
    try {
      target = new URL(prefixes[prefix] + req.url.slice(prefix.length))
    } catch {
      res.statusCode = 400
      res.end('Bad request')
      return
    }

    const headers: Record<string, string> = {
      'User-Agent': 'ChessLab/1.0',
      Accept: String(req.headers.accept || 'application/json, application/x-ndjson, */*'),
      'Accept-Encoding': 'identity',
    }
    if (token) headers.Authorization = `Bearer ${token}`
    if (req.headers['content-type']) headers['Content-Type'] = String(req.headers['content-type'])
    if (req.headers['if-none-match']) headers['If-None-Match'] = String(req.headers['if-none-match'])

    const upstreamReq = httpsRequest(
      target,
      { method: req.method, headers },
      (upstreamRes) => {
        const responseHeaders: Record<string, string | string[]> = {}
        for (const [name, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue
          if (name === 'connection' || name === 'keep-alive' || name === 'transfer-encoding' || name === 'proxy-authenticate') continue
          if (name === 'content-encoding' || name === 'content-length') continue
          responseHeaders[name] = value
        }
        // streams must not be buffered or cached by the browser
        const contentType = String(upstreamRes.headers['content-type'] || '')
        if (contentType.includes('ndjson')) {
          responseHeaders['cache-control'] = 'no-cache, no-transform'
          responseHeaders['x-accel-buffering'] = 'no'
        }

        res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders)
        res.flushHeaders()
        upstreamRes.pipe(res)
        upstreamRes.on('error', () => res.destroy())
      },
    )

    upstreamReq.on('error', () => {
      if (!res.headersSent) {
        res.statusCode = 502
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'Could not reach the upstream service' }))
      } else {
        res.destroy()
      }
    })

    res.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy()
    })

    if (req.method === 'GET' || req.method === 'HEAD') {
      upstreamReq.end()
    } else {
      req.pipe(upstreamReq)
    }
  }

  return {
    name: 'chesslab-lichess-proxy',
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // '' prefix loads every variable from .env.local (including non VITE_ ones, which stay server-side)
  const env = loadEnv(mode, process.cwd(), '')
  const token = env.LICHESS_TOKEN
  // VITE_BASE lets GitHub Pages build the site under /<repo-name>/ while local dev stays at /.
  const base = env.VITE_BASE || '/'
  // The static GitHub Pages build has no server, so the proxy plugin is skipped and
  // the browser uses Lichess' public puzzle API directly. Token-based features need the proxy.
  const isStaticDemo = env.VITE_STATIC_DEMO === 'true'

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      ...(isStaticDemo
        ? []
        : [
            lichessProxy(
              {
                '/lichess': 'https://lichess.org',
                '/explorer': 'https://explorer.lichess.ovh',
              },
              token,
            ),
          ]),
    ],
  }
})
