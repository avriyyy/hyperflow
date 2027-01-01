// Whether the server on this machine answers, asked under the address it is known by.
import { get } from 'node:http'

export const alive = () =>
  new Promise((done) => {
    const port = process.env.PORT || 3000
    const host = new URL(process.env.UNIFLOW_ORIGIN || 'http://127.0.0.1:' + port).host
    get({ host: '127.0.0.1', port, path: '/api/status', headers: { host }, timeout: 4000 }, (r) => {
      r.resume()
      done(r.statusCode === 200)
    })
      .on('timeout', function () {
        this.destroy()
      })
      .on('error', () => done(false))
  })
if (import.meta.main) process.exit((await alive()) ? 0 : 1)
