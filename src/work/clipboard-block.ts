import { program } from './program'
import type { Table } from './kind'

// Native editors and other apps get HTML, terminals get plain source or TSV.
// WebKit on Linux also supports setting both flavours in a copy event.
export async function copyBlock(element: HTMLTableElement | HTMLPreElement) {
  const plain = element instanceof HTMLTableElement
    ? Array.from(element.rows, row => Array.from(row.cells, cell => cell.textContent).join('\t')).join('\n')
    : element.textContent ?? ''
  const html = element.outerHTML
  if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })])
      return
    } catch { /* Try the native copy event. */ }
  }
  let copied = false
  const put = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData.setData('text/plain', plain)
    event.clipboardData.setData('text/html', html)
    copied = true
  }
  window.addEventListener('copy', put, true)
  try {
    document.execCommand('copy')
  } finally {
    window.removeEventListener('copy', put, true)
  }
  if (!copied) throw Error('Clipboard unavailable')
}

// Read text only from an inert fragment. Never insert clipboard markup in the editor.
export function pastedBlock(data: DataTransfer, target: 'doc' | 'slides'): Table | undefined {
  const html = data.getData('text/html')
  if (!/<(table|pre)[\s>]/i.test(html)) return
  const template = document.createElement('template')
  template.innerHTML = html
  const code = template.content.querySelector('pre[data-hyperflow-code]')
  if (code) {
    const text = data.getData('text/plain').replace(/\r\n/g, '\n') || code.textContent || ''
    if (!text || text.length > 100000 || text.split('\n').length > 1000) return
    return program(code.getAttribute('data-hyperflow-code')?.slice(0, 40) || 'Code', text)
  }
  const table = template.content.querySelector('table')
  if (!table?.rows.length || table.rows.length > (target === 'doc' ? 1000 : 200)) return
  const grid = Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent ?? ''))
  const n = Math.max(...grid.map(r => r.length))
  if (!n || n > (target === 'doc' ? 80 : 40) || grid.some(row => row.some(c => c.length > (target === 'doc' ? 100000 : 4000)))) return
  for (const row of grid) while (row.length < n) row.push('')
  const align = Array.from(table.rows[0].cells, cell => {
    const a = cell.style.textAlign || cell.align
    return a === 'right' || a === 'center' ? a : 'left'
  })
  return { title: 'Table', head: grid[0], rows: grid.slice(1), align }
}
