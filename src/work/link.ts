import type { FileKind } from './model'

// The address of a place in a file: a part such as a slide, an item on it, or a cell.
export const linkTo = (file: { id: string; kind?: FileKind }, part?: string, item?: string, cell?: string) =>
  file.kind && file.kind !== 'design'
    ? '/app/file/' + file.id + placeIn(file.kind, part, item, cell)
    : '/app/projects/' + file.id + '/canvas' + placeIn('design', part, item)
// The same without the file, for lists that name the file once.
export const placeIn = (kind: FileKind, part?: string, item?: string, cell?: string) =>
  (part ? '/' + part : '') + (cell ? '#' + (part ?? item) + '!' + cell : item && item !== part ? '#' + (kind === 'design' ? 'nodeId=' : '') + item : '')
