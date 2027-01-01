import type { Format } from '../../work/files'
import type { Items, Item } from '../../work/model'
import { calculated } from './calc'
import { read, write } from './convert-data'
function convert<T>(ext: string, data: Items | Uint8Array) {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('./convert.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(Error(e.message))
    }
    worker.postMessage({ ext, data })
  })
}
export const formats: Format[] = [
  ['xlsx', 'Excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['csv', 'CSV', 'text/csv'],
  ['tsv', 'TSV', 'text/tab-separated-values'],
].map(([ext, title, mime]) => ({
  ext,
  title,
  mime,
  async read(bytes) {
    return typeof window === 'undefined' ? read(bytes, ext) : convert<{ items: Item[]; notes: string[] }>(ext, bytes)
  },
  async write(items) {
    return typeof window === 'undefined'
      ? write(items, ext, calculated(items))
      : convert<{ data: Uint8Array | string; notes: string[] }>(ext, items)
  },
}))
