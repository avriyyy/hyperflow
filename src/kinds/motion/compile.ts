import { transform } from 'sucrase'

// Transform only. The result is data until the opaque frame starts its worker.
export function compile(tsx: string) {
  const code = transform(tsx, {
    transforms: ['typescript', 'jsx', 'imports'],
    jsxPragma: 'jsx',
    jsxFragmentPragma: 'Fragment',
    production: true,
    disableESTransforms: true,
  }).code
  if (!/\bexports\.\s*default\b/.test(code)) throw Error('Line 1 · Export a default component.')
  return code
}
export function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  const loc = message.match(/\((\d+):\d+\)/)
  return loc ? 'Line ' + loc[1] + ' · ' + message : message
}
