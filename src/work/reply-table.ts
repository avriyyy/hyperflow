// Keep the original cell text for the chat's inline renderer and clipboard.
// A pipe inside inline code, or an escaped pipe, belongs to the cell.
function cells(line: string) {
  const text = line.trim()
  const row: string[] = []
  let cell = '', code = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\' && text[i + 1] === '|') {
      cell += '|'
      i++
    } else if (c === '|' && !code) {
      if (i) row.push(cell.trim())
      cell = ''
    } else {
      if (c === '`') code = !code
      cell += c
    }
  }
  if (cell) row.push(cell.trim())
  return row
}

export function replyTable(lines: string[], start: number) {
  const rule = lines[start + 1]
  if (!rule?.includes('|') || !lines[start].includes('|') || !/^[\s:|-]+$/.test(rule)) return
  const divider = cells(rule)
  if (!divider.length || !divider.every(c => /^:?-+:?$/.test(c))) return
  const header = cells(lines[start])
  if (header.length !== divider.length) return
  const align = divider.map(c => c.endsWith(':') ? c.startsWith(':') ? 'center' : 'right' : 'left')
  const rows: string[][] = []
  let end = start + 2
  while (lines[end]?.includes('|')) {
    const row = cells(lines[end])
    // Keep prose after the table, even if the agent omitted the blank line.
    if (row.length > header.length || (row.length < header.length && !lines[end].trimStart().startsWith('|'))) break
    rows.push(row)
    end++
  }
  return { header, align, rows, end }
}

export type ReplyTable = NonNullable<ReturnType<typeof replyTable>>
