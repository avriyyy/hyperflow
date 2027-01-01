import { randomBytes, timingSafeEqual } from 'node:crypto'
const take = (key: string) => {
  const value = process.env[key] ?? ''
  delete process.env[key]
  return value
}
const door = take('HYPERFLOW_DOOR_KEY')
export const programKey = take('HYPERFLOW_AGENT_KEY')
export const person = take('HYPERFLOW_PERSON').trim().slice(0, 80) || 'Me'
export const alone = !!door
export const local = alone
export const hereEmail = 'me@this-computer.invalid'
const cookie = 'hf_' + randomBytes(8).toString('hex') + '=' + randomBytes(32).toString('hex')
export function openWindow(key: string, next: string | null) {
  const value = Buffer.from(key)
  return alone && value.length === Buffer.byteLength(door) && timingSafeEqual(value, Buffer.from(door))
    ? new Response(null, {status:302, headers:{ Location: next && /^\/app(?:\/|$)/.test(next) && !/[\r\n]/.test(next) ? next : '/app', 'Set-Cookie': cookie + '; Path=/; HttpOnly; SameSite=Strict', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer' }})
    : new Response('Open Hyperflow from its window.', {status:403})
}
export const inWindow = (request: Request) => alone && request.headers.get('cookie')?.split(/;\s*/).includes(cookie)
