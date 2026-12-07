import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validateSignup } from './src/core/waitlist'

// Local stand-in for api/waitlist.ts so the form really works in `npm run dev`.
// Sign-ups go to .data/waitlist.jsonl (gitignored). Production uses the serverless function + Redis.
function devWaitlist(): Plugin {
  const file = resolve(__dirname, '.data/waitlist.jsonl')
  return {
    name: 'gatewright-dev-waitlist',
    configureServer(server) {
      server.middlewares.use('/api/waitlist', (req, res) => {
        const send = (status: number, body: unknown) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
        if (req.method !== 'POST') return send(405, { ok: false, error: 'POST only' })
        let raw = ''
        req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy() })
        req.on('end', () => {
          let body: unknown
          try { body = JSON.parse(raw) } catch { return send(400, { ok: false, error: 'Send the form as JSON.' }) }
          const s = validateSignup(body)
          if (typeof s === 'string') return send(400, { ok: false, error: s })
          mkdirSync(resolve(__dirname, '.data'), { recursive: true })
          const rows = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
          const prev = rows.find((r: { email: string }) => r.email === s.email)
          if (prev) return send(200, { ok: true, position: prev.position, duplicate: true })
          const position = rows.length + 1
          appendFileSync(file, JSON.stringify({ ...s, position }) + '\n')
          send(200, { ok: true, position, duplicate: false })
        })
      })
    },
  }
}

// `vite build --mode deweb` inlines everything into one index.html so the whole app
// can be stored on X Layer DeWEB (SiteRegistry) and served from <id>-2-<cpu>.tapekit.org.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'deweb' ? [viteSingleFile()] : [devWaitlist()],
  // jsPDF only needs these for doc.html(), which Gatewright never calls; keep them out of every bundle.
  resolve: { alias: { html2canvas: resolve(__dirname, 'src/stubs/empty.ts'), dompurify: resolve(__dirname, 'src/stubs/empty.ts'), canvg: resolve(__dirname, 'src/stubs/empty.ts') } },
  build: {
    outDir: mode === 'deweb' ? 'dist-deweb' : 'dist',
    copyPublicDir: mode !== 'deweb',
    target: 'es2022',
    rollupOptions: mode === 'deweb' ? undefined : {
      input: { main: resolve(__dirname, 'index.html'), waitlist: resolve(__dirname, 'waitlist.html') },
    },
  },
  test: { include: ['test/**/*.test.ts'] },
}))
