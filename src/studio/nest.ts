// Prepare a stored icon to sit inside a larger picture: the same recolouring
// as vectorUrl in the browser, plus ids that cannot clash with other icons.
export function nestVector(
  source: string,
  p: { tint?: string; stroke?: number } | undefined,
  prefix: string,
  // The server brings its own parser.
  dom: Pick<typeof globalThis, 'DOMParser' | 'XMLSerializer'> = globalThis,
) {
  const doc = new dom.DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (p?.tint && !root.hasAttribute('fill')) root.setAttribute('fill', p.tint)
  root.setAttribute('color', p?.tint || root.getAttribute('color') || '#000000')
  // A mask is about light and dark, so its shapes keep their colours.
  const visit = (el: Element, masked = false) => {
    masked ||= el.tagName === 'mask'
    if (p?.tint && !masked)
      for (const key of ['fill', 'stroke', 'stop-color']) {
        const value = el.getAttribute(key)
        if (value && value !== 'none' && !value.startsWith('url('))
          el.setAttribute(key, p.tint)
      }
    if (p?.stroke !== undefined && !masked)
      el.setAttribute('stroke-width', String(p.stroke))
    for (let i = 0; i < el.attributes.length; i++) {
      const attribute = el.attributes.item(i)!
      if (attribute.name === 'id') attribute.value = prefix + attribute.value
      else
        attribute.value = attribute.value.replace(
          attribute.name === 'href' ? /^#/ : /(?<=^url\()#/,
          '#' + prefix,
        )
    }
    for (let node = el.firstChild; node; node = node.nextSibling)
      if (node.nodeType === 1) visit(node as Element, masked)
  }
  visit(root)
  if (p?.stroke && !root.hasAttribute('stroke'))
    root.setAttribute('stroke', p.tint || 'currentColor')
  for (const key of ['width', 'height', 'x', 'y', 'id'])
    root.removeAttribute(key)
  return new dom.XMLSerializer().serializeToString(root)
}
