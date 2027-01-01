import { useEffect, useState } from 'react'
import { fileUrl, latest, type Asset, type Placement } from './model'
import { cornerPath, paints, paintSVG } from './paint'

export function shapeVector(i: Placement) {
  const g = i.graphic!
  const shape = (attributes: string) =>
    g.type === 'Ellipse'
      ? '<ellipse cx="' +
        i.w / 2 +
        '" cy="' +
        i.h / 2 +
        '" rx="' +
        i.w / 2 +
        '" ry="' +
        i.h / 2 +
        '" ' +
        attributes +
        '/>'
      : '<path d="' + cornerPath(i, g) + '" ' + attributes + '/>'
  const paint = (color: string, opacity = 1) =>
    'fill="' + color + '" fill-opacity="' + opacity + '"'
  const fills = [...paints(g)].reverse()
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    i.w +
    ' ' +
    i.h +
    '" opacity="' +
    g.opacity +
    '"><defs>' +
    fills
      .map((p, n) => (p.type === 'Solid' ? '' : paintSVG(p, 'fill-' + n, i)))
      .join('') +
    '</defs>' +
    (g.noFill ? '' : shape(paint(g.fill, g.fillOpacity))) +
    fills
      .map((p, n) =>
        shape(
          p.type === 'Solid'
            ? paint(p.color, p.opacity)
            : 'fill="url(#fill-' + n + ')"',
        ),
      )
      .join('') +
    '</svg>'
  )
}
export async function vectorUrl(file: string, p: Placement['presentation']) {
  const url = fileUrl(file)
  if (!p?.tint && p?.stroke === undefined) return url
  const response = await fetch(url)
  if (!response.ok) throw Error('Unable to load icon')
  const doc = new DOMParser().parseFromString(
    await response.text(),
    'image/svg+xml',
  )
  const svg = doc.documentElement
  if (svg.localName !== 'svg') throw Error('Invalid SVG')
  if (p.tint) {
    svg.setAttribute('color', p.tint)
    if (!svg.hasAttribute('fill')) svg.setAttribute('fill', p.tint)
  }
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    // A mask is about light and dark, so its shapes keep their colours.
    if (el.closest('mask')) continue
    if (p.tint)
      for (const attr of ['fill', 'stroke', 'stop-color']) {
        const val = el.getAttribute(attr)
        if (val && val !== 'none' && !val.startsWith('url('))
          el.setAttribute(attr, p.tint)
      }
    if (p.stroke !== undefined) {
      el.setAttribute('stroke-width', String(p.stroke))
      if (p.stroke && !el.hasAttribute('stroke') && el === svg)
        el.setAttribute('stroke', p.tint || 'currentColor')
    }
  }
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(new XMLSerializer().serializeToString(svg))
  )
}
// Copies of the same icon often mount together.
const loading = new Map<string, Promise<string>>()
function sharedVector(file: string, p: Placement['presentation']) {
  const key = JSON.stringify([file, p?.tint, p?.stroke])
  const pending = loading.get(key)
  if (pending) return pending
  const request = vectorUrl(file, p).finally(() => loading.delete(key))
  loading.set(key, request)
  return request
}
export function VectorImage({
  file,
  p,
  name,
  className = 'vector-icon',
}: {
  file: string
  p: Placement['presentation']
  name: string
  className?: string
}) {
  const [url, set] = useState(fileUrl(file))
  useEffect(() => {
    let active = true
    sharedVector(file, p)
      .then((src) => {
        if (active) set(src)
      })
      .catch(() => {
        if (active) set(fileUrl(file))
      })
    return () => {
      active = false
    }
  }, [file, p?.stroke, p?.tint])
  return <img className={className} draggable={false} src={url} alt={name} />
}

function iconRevision(asset: Asset, item: Placement) {
  return asset.versions.find((r) => r.id === item.pin) ?? latest(asset)
}
export function IconPreview({
  asset,
  item,
}: {
  asset: Asset
  item: Placement
}) {
  const { file, vector } = iconRevision(asset, item)
  if (!file) return null
  if (vector)
    return (
      <VectorImage
        file={file}
        p={item.presentation}
        name=""
        className="symbol-preview"
      />
    )
  const tint = item.presentation?.tint
  if (tint)
    return (
      <span
        className="symbol-preview"
        style={{
          background: tint,
          mask: 'url(' + fileUrl(file) + ') center/contain no-repeat',
        }}
      />
    )
  return (
    <img
      className="symbol-preview"
      draggable={false}
      src={fileUrl(file)}
      alt=""
    />
  )
}

export function useIconPaint(asset: Asset | undefined, item: Placement) {
  const rev = asset?.kind === 'Logo' ? iconRevision(asset, item) : undefined
  const file = rev?.vector ? rev.file : undefined
  const [paint, set] = useState<{
    file: string
    color: string
    stroke: number
  }>()
  useEffect(() => {
    if (!file) return
    let live = true
    fetch(fileUrl(file))
      .then((r) => r.text())
      .then((text) => {
        if (!live) return
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
        const shape = doc.querySelector(
          'path,circle,rect,ellipse,line,polygon,polyline',
        )
        if (!shape) return
        const attr = (k: string) =>
          shape.closest('[' + k + ']')?.getAttribute(k)
        const outline = attr('stroke')
        const stroked = !!outline && outline !== 'none'
        const raw = stroked ? outline : attr('fill')
        const ink = raw === 'currentColor' ? attr('color') : raw
        const color = ink?.replace(
          /^#([a-f\d])([a-f\d])([a-f\d])$/i,
          '#$1$1$2$2$3$3',
        )
        set({
          file,
          color: color && /^#[a-f\d]{6}$/i.test(color) ? color : '#000000',
          stroke: stroked ? parseFloat(attr('stroke-width') || '1') || 0 : 0,
        })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [file])
  return paint?.file === file ? paint : undefined
}
