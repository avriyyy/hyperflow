import type { Items } from '../../work/model'
import { readText, writeText } from './delimited'
import { readBook } from './read'
import { writeBook } from './xlsx'
import type { Values } from './grid'

export const read = (bytes: Uint8Array, ext: string) => (ext === 'xlsx' ? readBook(bytes) : readText(bytes, ext === 'tsv'))
export const write = (items: Items, ext: string, values: Values) =>
  ext === 'xlsx' ? writeBook(items, values) : writeText(items, ext === 'tsv' ? '\t' : ',', values)
