import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export function askMcp(executable, args, env, method, params = {}) {
  const input = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Hyperflow test', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method, params },
  ].map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const answers = execFileSync(executable, args, { env, input, encoding: 'utf8', timeout: 60000 }).trim().split('\n').map(JSON.parse)
  assert.equal(answers.find(answer => answer.id === 1)?.result?.serverInfo?.name, 'hyperflow')
  const response = answers.find(answer => answer.id === 2)
  assert.ok(response?.result && !response.result.isError, JSON.stringify(response))
  return response.result
}

export function toolText(result) {
  return result.content.filter(item => item.type === 'text').map(item => item.text).join('\n')
}
