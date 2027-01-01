// One page that holds one JPEG picture, at the size of the design.
export function picturePDF(
  jpeg: Uint8Array,
  w: number,
  h: number,
  wide: number,
  high: number,
) {
  const text = new TextEncoder()
  const chunks: Uint8Array[] = []
  const at: number[] = []
  let length = 0
  const add = (v: string | Uint8Array) => {
    const bytes = typeof v === 'string' ? text.encode(v) : v
    chunks.push(bytes)
    length += bytes.length
  }
  const object = (body: string, data?: string | Uint8Array) => {
    at.push(length)
    add(at.length + ' 0 obj\n' + body + '\n')
    if (data) {
      add('stream\n')
      add(data)
      add('\nendstream\n')
    }
    add('endobj\n')
  }
  // CSS pixels are 3/4 of a PDF point.
  const W = (w * 0.75).toFixed(2),
    H = (h * 0.75).toFixed(2)
  const draw = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /P Do Q'
  add('%PDF-1.4\n')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      W +
      ' ' +
      H +
      '] /Resources << /XObject << /P 4 0 R >> >> /Contents 5 0 R >>',
  )
  object(
    '<< /Type /XObject /Subtype /Image /Width ' +
      wide +
      ' /Height ' +
      high +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      jpeg.length +
      ' >>',
    jpeg,
  )
  object('<< /Length ' + draw.length + ' >>', draw)
  const start = length
  add(
    'xref\n0 ' +
      (at.length + 1) +
      '\n0000000000 65535 f \n' +
      at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
      'trailer\n<< /Size ' +
      (at.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      start +
      '\n%%EOF\n',
  )
  const file = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    file.set(chunk, offset)
    offset += chunk.length
  }
  return file
}
