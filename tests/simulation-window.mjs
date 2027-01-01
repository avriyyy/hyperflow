import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

// Exercise the actual packaged worker and event stream. A passive circuit
// needs neither a downloaded compiler nor a network connection.
export async function simulationWindow(origin, cookie, api, id) {
  const path = 'work/' + id + '/run'
  const send = (action, options) => api(path, { do: action, ...options })
  const windows = new Set()
  let state, last, failure
  async function open(hidden = false) {
    const abort = new AbortController()
    windows.add(abort)
    const response = await fetch(origin + '/api/' + path + (hidden ? '?hidden=1' : ''), {
      headers: { cookie, origin }, signal: abort.signal,
    })
    assert.equal(response.status, 200)
    if (hidden) {
      const watch = async () => {
        let data = ''
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          const lines = (data + chunk).split('\n')
          data = lines.pop()
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue
            const { now, frame } = JSON.parse(line.slice(6))
            if (now) state = now.state
            if (now?.state === 'failed') throw Error(now.why)
            if (frame) last = frame.at
          }
        }
      }
      watch().catch(e => { if (!abort.signal.aborted) failure = e })
    }
    return () => abort.abort()
  }
  const until = async (check, label) => {
    const deadline = Date.now() + 30000
    while (!check()) {
      if (failure) throw failure
      assert.ok(Date.now() < deadline, label + ' (state ' + state + ', time ' + last + ')')
      await sleep(40)
    }
  }
  async function stopped() {
    await sleep(400)
    const at = last
    await sleep(350)
    assert.equal(last, at, 'the simulation clock should be stopped')
    return at
  }
  try {
    await open(true)
    await send('start')
    await until(() => state === 'running', 'start hidden')
    await stopped()
    const first = await open()
    await until(() => last > 0, 'a visible window resumes simulation')
    const second = await open()
    first()
    const at = last
    await until(() => last > at + 100, 'another visible window is still open')
    second()
    const paused = await stopped()
    const third = await open()
    await until(() => last > paused, 'return to the circuit')
    await send('pause', { on: true })
    await until(() => state === 'paused', 'manual pause')
    third()
    const manual = await stopped()
    await open()
    assert.equal(await stopped(), manual, 'visibility must respect a manual pause')
    await send('pause', { on: false })
    await until(() => last > manual, 'manual resume')
    await send('start')
    await send('stop')
    await until(() => state === 'off', 'stop while restarting')
    await stopped()
    assert.equal(state, 'off')
    if (failure) throw failure
    console.log('Simulation visibility, pause and stop during restart passed')
  } finally {
    for (const window of windows) window.abort()
  }
}
