import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import './ts.mjs'
const { CircuitTrials } = await import('../../src/server/circuit-trials.ts')
const trials = new CircuitTrials(10, 100)
let count = 0
const next = async () => ++count
const ready = Promise.withResolvers()
const slow = () => { count++; return ready.promise }
const waiting = await trials.run('agent/a', 'rev1', undefined, slow)
assert.equal(waiting.pending, true)
assert.equal(await trials.run('another/a', 'rev1', undefined, next), 2)
ready.resolve(1)
assert.equal(await trials.run('agent/a', 'rev1', undefined, next), 1)
assert.equal(count, 2, 'retry picks up the same result')
assert.equal(await trials.run('agent/a', 'rev1', undefined, next), 3, 'consumed trials run fresh')
let cancelled = 0
const blocked = signal => new Promise((_, reject) => signal.addEventListener('abort', () => {
  cancelled++
  reject(signal.reason)
}))
await trials.run('agent/a', 'rev1', undefined, blocked)
assert.equal(await trials.run('agent/a', 'rev2', undefined, next), 4)
assert.equal(cancelled, 1, 'new revision cancels previous work')
const stop = new AbortController()
await trials.run('agent/a', 'rev2', stop.signal, blocked)
stop.abort()
assert.equal(cancelled, 2)
assert.equal(await trials.run('agent/a', 'rev2', undefined, next), 5, 'stop removes the previous run')
const late = Promise.withResolvers()
await trials.run('agent/a', 'rev3', undefined, () => late.promise)
late.reject(new Error('Simulator error'))
await assert.rejects(trials.run('agent/a', 'rev3', undefined, next), /Simulator error/)
const forgotten = Promise.withResolvers()
await trials.run('agent/a', 'rev4', undefined, () => forgotten.promise)
forgotten.resolve(-1)
await sleep(150)
assert.equal(await trials.run('agent/a', 'rev4', undefined, next), 6, 'unclaimed result expires')
console.log('MCP simulation retries, isolation, stop, edits and expiry passed')
