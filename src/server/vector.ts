import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { nestVector as nest } from '../studio/nest'
import { cleanVector } from '../studio/clean-vector'

const dom = {
  read: (source: string) =>
    new DOMParser({
      onError: () => {
        throw Error()
      },
    }).parseFromString(source, 'image/svg+xml').documentElement as unknown as Element,
  write: (root: Element) => new XMLSerializer().serializeToString(root as never),
}
export const vector = (source: string) => Buffer.from(cleanVector(source, dom))
export const nestVector = (
  source: string,
  p: { tint?: string; stroke?: number } | undefined,
  prefix: string,
) =>
  nest(source, p, prefix, {
    DOMParser: DOMParser as unknown as typeof globalThis.DOMParser,
    XMLSerializer: XMLSerializer as unknown as typeof globalThis.XMLSerializer,
  })
