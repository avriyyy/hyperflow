declare module 'pdfkit' {
  export interface PDFOutline {
    addItem(title: string, options?: { expanded?: boolean }): PDFOutline
  }
  export default class PDFDocument {
    constructor(options: { autoFirstPage: boolean; font: null; displayTitle: boolean; info: { Title: string } })
    on(event: 'data', callback: (data: Uint8Array) => void): void
    on(event: 'end' | 'error', callback: (error?: Error) => void): void
    addPage(options: { size: number[]; margin: number }): void
    outline: PDFOutline
    addNamedDestination(name: string, type: 'XYZ', x: number | null, y: number | null, zoom: number | null): void
    goTo(x: number, y: number, w: number, h: number, name: string): void
    link(x: number, y: number, w: number, h: number, url: string): void
    registerFont(name: string, data: ArrayBuffer): void
    font(name: string): {
      _font: {
        font: { hasGlyphForCodePoint(code: number): boolean }
        encode(text: string, features?: string[]): [string[], { advanceWidth: number; yOffset: number }[]]
      }
    }
    end(): void
  }
}
declare module 'svg-to-pdfkit' {
  import type PDFDocument from 'pdfkit'
  type Color = [rgb: number[], opacity: number]
  export default function paint(doc: PDFDocument, svg: Element, x: number, y: number, options: {
    fontCallback(family: string, bold: boolean, italic: boolean, options: { fauxBold: boolean; fauxItalic: boolean }): string
    imageCallback(id: string): string
    colorCallback(color?: Color, raw?: string): Color | undefined
  }): void
}
