// Runs a finished build: node server.mjs
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { alive } from './scripts/alive.mjs'
import { serve } from 'srvx'
import { staticMiddleware } from 'srvx/static'

// Only this account reads what it keeps.
process.umask(0o077)
const port = Number(process.env.PORT || 3000)
const here = import.meta.dirname
const client = join(here, 'dist/client')
process.env.UNIFLOW_LIBRARY_DIR ??= join(client, 'library')
const data = process.env.UNIFLOW_DATA
if (!process.env.HYPERFLOW_DOOR_KEY || !process.env.HYPERFLOW_AGENT_KEY) throw Error('Start the local engine with npm start.')
const { default: app } = await import('./dist/server/server.js')
let leaving = false
async function leave(signal) {
  if (leaving) return
  leaving = true
  const rest = signal === 'SIGTERM' ? Number(process.env.UNIFLOW_DRAIN || 0) : 0
  if (rest) console.log(`Stopping in ${rest} seconds.`)
  await new Promise((done) => setTimeout(done, rest * 1000))
  // Pages that listen for changes ask again and reach the new server.
  process.emit('hyperflow:left')
  setTimeout(() => process.exit(0), 4000).unref()
  await server.close()
  process.exit(0)
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, leave)

const server = serve({
  port,
  hostname: '127.0.0.1',
  // On the own computer nobody else waits, so films and recordings may come in whole.
  maxRequestBodySize: process.env.HYPERFLOW_LOCAL === '1' ? 220_000_000 : 15_000_000,
  gracefulShutdown: false,
  // Longer than the proxy keeps a quiet connection. The other way round it can send a request just as this end hangs up.
  node: { keepAliveTimeout: 95_000 },
  middleware: [
    (request, next) => new URL(request.url).origin === process.env.UNIFLOW_ORIGIN ? next() : new Response(null, {status:403}),
    // The names of these change with what is in them.
    async (request, next) => {
      const response = await next()
      const { pathname: path, searchParams } = new URL(request.url)
      if (response.ok && path.endsWith('.webmanifest')) response.headers.set('Content-Type', 'application/manifest+json')
      if (response.ok && (path.startsWith('/assets/') || (searchParams.has('v') && /^\/(films|art|library)\//.test(path))) && !response.headers.has('cache-control'))
        response.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
      return response
    },
    staticMiddleware({ dir: client }),
  ],
  fetch: (request) => app.fetch(request),
  error(e) {
    if (e?.status === 413) return Response.json({ error: 'Request too large.' }, { status: 413 })
    console.error(e)
    return Response.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  },
})
await server.ready()

// The first request opens the database, so ask once before anybody else does.
if (!(await alive())) console.error('The workspace does not answer. Is UNIFLOW_ORIGIN right?')
// Keep seven daily backups on this device.
if (data && process.env.UNIFLOW_BACKUPS !== 'off') {
  const place = join(data, 'backups')
  const daily = async () => {
    mkdirSync(place, { recursive: true, mode: 0o700 })
    const name = 'studio-' + new Date().toISOString().slice(0, 10) + '.sqlite'
    const kept = readdirSync(place).filter((f) => /^studio-[\d-]+\.sqlite$/.test(f)).sort()
    if (kept.includes(name)) return
    const db = new DatabaseSync(join(data, 'studio.sqlite'), { readOnly: true })
    try {
      await backup(db, join(place, 'unfinished'))
    } finally {
      db.close()
    }
    renameSync(join(place, 'unfinished'), join(place, name))
    for (const old of [...kept, name].slice(0, -7)) rmSync(join(place, old))
    console.log('Backup', name)

  }
  const run = () => daily().catch((e) => console.error('Backup failed:', e.message))
  await run()
  setInterval(run, 3600_000).unref()
}
