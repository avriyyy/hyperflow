import { parseXml } from '../../work/xml'

export function exchangeXml(source: string, maxDepth = 64, maxElements = 400000) {
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(source)) throw Error('Diagram XML cannot contain document types or entities.')
  let depth = 0, count = 0
  for (const match of source.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+(?:[^"'<>]|"[^"]*"|'[^']*')*>/g)) {
    const tag = match[0]
    if (tag.startsWith('<!') || tag.startsWith('<?')) continue
    if (tag.startsWith('</')) depth--
    else {
      if (++count > maxElements) throw Error('The diagram XML contains too many elements.')
      if (!tag.endsWith('/>') && ++depth > maxDepth) throw Error('The diagram XML is nested too deeply.')
    }
  }
  return parseXml(source)
}

export function inflateText<T>(read: (s: string) => T, decode: (s: string, limit: number) => Uint8Array, text: string, limit: number) {
  const bytes = decode(text, limit + 1)
  if (bytes.length > limit) throw Error('This diagram is too large.')
  return read(new TextDecoder().decode(bytes))
}
