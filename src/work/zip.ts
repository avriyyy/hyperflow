import { unzipSync } from 'fflate'

const olds = { Word: '.doc', Excel: '.xls', PowerPoint: '.ppt' }
const has = (bytes: Uint8Array, text: string) => {
  // Names inside the older container are written with two bytes for each letter.
  const wide = [...text].flatMap((c) => [c.charCodeAt(0), 0])
  for (let i = 0; i < bytes.length - wide.length; i += 2) if (bytes[i] === wide[0] && wide.every((v, k) => bytes[i + k] === v)) return true
  return false
}
// Opens an Office file and says in plain words why it can not be opened.
export function unzipOffice(bytes: Uint8Array, app: keyof typeof olds, most: number, want: (name: string) => boolean) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
    throw Error(
      has(bytes, 'EncryptedPackage')
        ? `This file is locked with a password. Open it in ${app}, take the password off, and add it again.`
        : `This is an older ${app} file (${olds[app]}). Open it in ${app}, save it as ${olds[app]}x, and add it again.`,
    )
  let size = 0
  try {
    return unzipSync(bytes, {
      filter: (f) => {
        if (f.name.includes('..') || !want(f.name)) return false
        if ((size += f.originalSize) > most) throw new RangeError(`This ${app} file is too large. It unpacks to more than ${most / 1_000_000} MB.`)
        return true
      },
    })
  } catch (e) {
    throw e instanceof RangeError && e.message.startsWith('This') ? e : Error(`This file is damaged, or it is not a ${app} file.`)
  }
}
