// A name for a file on any computer. Windows is the strictest: some signs, some words, and no
// dot or space at the end. 120 signs leave room for the folder in its 260.
export function fileName(name: string, or = 'Hyperflow') {
  const dot = name.search(/\.[A-Za-z0-9]{1,8}$/)
  const end = dot > 0 ? name.slice(dot) : ''
  let stem = (end ? name.slice(0, dot) : name)
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+(?=[^\s.-])|[\s.]+$/g, '')
  // Most systems allow 255 bytes, and one sign can take four of them.
  let bytes = 0
  stem = [...stem].slice(0, 120).filter((sign) => (bytes += new TextEncoder().encode(sign).length) <= 200).join('').trimEnd()
  if (!stem || /^[-.\s]+$/.test(stem)) stem = or
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i.test(stem)) stem = '_' + stem
  return stem + end
}
