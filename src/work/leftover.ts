// What nobody wants to send by accident, in words. Used by the check of a whole file.
export function leftover(text: string) {
  const fields = [...new Set(text.match(/{{[^{}]+}}/g))]
  if (fields.length) return 'still has ' + fields.slice(0, 5).join(', ') + ' to fill in.'
  const filler = text.match(/\blorem\s+ipsum\b|\bclick to (add|edit)\b[^\n.]{0,30}/i)
  if (filler) return 'still has the placeholder “' + filler[0].trim() + '”.'
  const local = text.match(/https?:\/\/(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(?![\w.-])[^\s"'<>]*/i)
  if (local) return 'has the address ' + local[0].slice(0, 80) + ', which only works on one computer.'
}
export function badLink(link: string) {
  const to = link.trim()
  if (!to || to === '#' || /^mailto:$/i.test(to)) return 'A link is empty.'
  if (!/^https?:/i.test(to)) return
  try {
    if (/^(localhost\.?|.+\.localhost|127\..+|\[::1\]|0\.0\.0\.0)$/i.test(new URL(to).hostname)) return 'A link goes to ' + to.slice(0, 80) + ', which only works on one computer.'
  } catch {
    return 'A link is empty.'
  }
}
