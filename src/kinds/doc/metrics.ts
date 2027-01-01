// The height of one single-spaced line for each size of a font, as Word and LibreOffice take it from the
// font: the ascent, the descent and the gap below. "1.5 lines" is one and a half times this height.
const heights: Record<string, number> = {
  'times new roman': 2355 / 2048, tinos: 2355 / 2048, 'liberation serif': 2355 / 2048, times: 2355 / 2048,
  arial: 2355 / 2048, arimo: 2355 / 2048, 'liberation sans': 2355 / 2048, helvetica: 2355 / 2048, 'helvetica neue': 1.193,
  'courier new': 1.133, cousine: 1.133, 'liberation mono': 1.133, courier: 1.133,
  calibri: 2500 / 2048, carlito: 2500 / 2048, cambria: 1.172, caladea: 1.172, candara: 1.221, consolas: 1.171, constantia: 1.221, corbel: 1.221,
  aptos: 1.283, 'aptos display': 1.283, georgia: 1.136, gelasio: 1.136, verdana: 1.215, tahoma: 1.207, 'trebuchet ms': 1.161,
  'segoe ui': 1.33, garamond: 1.125, 'eb garamond': 1.305, 'book antiqua': 1.246, 'palatino linotype': 1.349, 'century gothic': 1.226,
  'comic sans ms': 1.394, impact: 1.22, 'bookman old style': 1.174, 'century schoolbook': 1.2, 'arial narrow': 1.147,
  inter: 1.21, roboto: 1.172, 'open sans': 1.362, lato: 1.2, montserrat: 1.219, poppins: 1.5, 'noto sans': 1.362, 'noto serif': 1.362,
  'source sans 3': 1.257, 'source serif 4': 1.253, merriweather: 1.257, 'playfair display': 1.333, 'work sans': 1.173, nunito: 1.364,
  raleway: 1.174, 'dm sans': 1.302, 'ibm plex sans': 1.3, 'ibm plex serif': 1.3, 'libre baskerville': 1.24, lora: 1.28,
  'plus jakarta sans': 1.26, manrope: 1.366, 'space grotesk': 1.276, geist: 1.3, 'jetbrains mono': 1.32,
}
const family = (font: string) => font.split(',')[0].trim().replace(/['"]/g, '').toLowerCase()
export const single = (font: string) => heights[family(font)] ?? 1.2

const descents: Record<string, number> = {
  'times new roman': 443 / 2048, tinos: 443 / 2048, 'liberation serif': 443 / 2048, times: 443 / 2048,
  arial: 434 / 2048, arimo: 434 / 2048, 'liberation sans': 434 / 2048, helvetica: 434 / 2048,
  calibri: 0.25, carlito: 0.25, cambria: 0.222, caladea: 0.222,
}
export const descent = (font: string) => descents[family(font)] ?? 0.22
