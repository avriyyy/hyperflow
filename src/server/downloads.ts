import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { raster } from './raster'
import { Issue, storedFile } from './store'
import { vector } from './vector'

// Finished exports wait in memory for one download, then they are gone.
type File = { name: string; type: string; bytes: Uint8Array; expires: number }
const files = new Map<string, File>()
export const lifetime = 5 * 60000
const limit = 200e6
export function offer(file: Omit<File, 'expires'>) {
  const now = Date.now()
  let size = file.bytes.length
  for (const [key, f] of files)
    if (f.expires < now) files.delete(key)
    else size += f.bytes.length
  // The oldest export makes room for the newest.
  for (const [key, f] of files) {
    if (size <= limit) break
    files.delete(key)
    size -= f.bytes.length
  }
  const key = randomBytes(32).toString('hex')
  files.set(key, { ...file, expires: now + lifetime })
  return key
}
export function collect(key: string) {
  const file = files.get(key)
  files.delete(key)
  return file && file.expires > Date.now() ? file : undefined
}

// Pictures inside the code of a design. Whoever builds it has no login, so each
// gets a link of its own that works for a while. Only the address is kept here.
type Loan = { owner: string; project: string; file: string; name: string; expires: number }
const loans = new Map<string, Loan>()
export const loanTime = 60 * 60000
export function lend(loan: Omit<Loan, 'expires'>) {
  const now = Date.now()
  for (const [key, l] of loans) {
    if (l.expires < now) loans.delete(key)
    // Reading the same code again gives the same address.
    else if (l.file === loan.file && l.project === loan.project && l.owner === loan.owner && l.expires - now > loanTime / 2)
      return key + '/' + l.name
  }
  if (loans.size >= 20000) loans.delete(loans.keys().next().value!)
  const key = randomBytes(32).toString('hex')
  loans.set(key, { ...loan, expires: now + loanTime })
  return key + '/' + loan.name
}
export function lent(address: string) {
  const loan = loans.get(address.split('/')[0])
  const bytes = loan && loan.expires > Date.now() ? storedFile(loan.owner, loan.file, loan.project) : undefined
  return bytes && { bytes, name: loan!.name, type: bytes[0] === 60 ? 'image/svg+xml' : 'image/png' }
}

// The other way round: a link an agent sends one picture to. What arrives
// waits in memory until it is placed.
type Upload = { grant: string; expires: number; open?(bytes: Uint8Array): Promise<object>; bytes?: Uint8Array; w?: number; h?: number }
const uploads = new Map<string, Upload>()
export function expect(grant: string) {
  for (const [key, u] of uploads) if (u.expires < Date.now()) uploads.delete(key)
  if ([...uploads.values()].filter((u) => u.grant === grant).length >= 20)
    throw new Issue('Place the pictures that are already uploaded first.')
  const key = randomBytes(32).toString('hex')
  uploads.set(key, { grant, expires: Date.now() + 2 * lifetime })
  return key
}
// The same for a whole document, which is opened as soon as it is here.
export function expectFile(grant: string, open: (bytes: Uint8Array) => Promise<object>) {
  const key = expect(grant)
  uploads.get(key)!.open = open
  return key
}
// A picture the server has already, for a design that only takes pictures this way.
export async function handOver(grant: string, bytes: Uint8Array) {
  const key = expect(grant)
  Object.assign(uploads.get(key)!, { bytes, ...(await measure(bytes)) })
  return key
}
export async function receive(key: string, sent: Uint8Array) {
  const u = uploads.get(key)
  if (!u || u.bytes || u.expires < Date.now())
    throw new Issue('This upload link expired. Ask for a new one.', 404)
  if (u.open) {
    uploads.delete(key)
    return u.open(sent)
  }
  Object.assign(u, await picture(sent))
  return { uploadId: key, width: u.w, height: u.h, next: 'Place it with place_image.' }
}
export function uploaded(key: string, grant: string) {
  const u = uploads.get(key)
  return u?.bytes && u.grant === grant && u.expires > Date.now()
    ? { bytes: u.bytes, w: u.w!, h: u.h! }
    : undefined
}
export const forget = (key: string) => uploads.delete(key)
// How large a picture is. A drawing without a size gets one that fits a page.
export async function measure(bytes: Uint8Array) {
  if (bytes[0] !== 60) {
    const { width, height } = await sharp(bytes).metadata()
    return { w: width!, h: height! }
  }
  const box = /viewBox="([^"]*)"/.exec(new TextDecoder().decode(bytes))?.[1] ?? ''
  const [, , w, h] = box.trim().split(/[\s,]+/).map(Number)
  return w > 0 && h > 0 ? { w, h } : { w: 240, h: 240 }
}
// A photo becomes a PNG, a drawing stays clean markup.
export async function picture(sent: Uint8Array) {
  const text = sent.length < 2e6 ? new TextDecoder().decode(sent).trimStart() : ''
  const bytes = /^<(\?xml|!--|!doctype|svg)/i.test(text) ? vector(text) : await raster(sent)
  return { bytes, ...(await measure(bytes)) }
}
