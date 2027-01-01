import { useEffect } from 'react'
import { fontCSS, loadFonts } from './fonts'
import { paintOrder } from './gestures'
import type { Graphic, Placement } from './model'
import { isRich, segments } from './rich-text'
import { cornerPath, insets, paints, paintSVG } from './paint'
const line = (v?: Graphic['decoration']) =>
  v === 'strike' ? 'line-through' : v
export function Mini({ items }: { items: Placement[] }) {
  useEffect(() => {
    void loadFonts(items)
  }, [items])
  const x = Math.min(...items.map((i) => i.x)),
    y = Math.min(...items.map((i) => i.y)),
    w = Math.max(...items.map((i) => i.x + i.w)) - x,
    h = Math.max(...items.map((i) => i.y + i.h)) - y
  return (
    <svg
      aria-hidden="true"
      viewBox={[x - 10, y - 10, w + 20, h + 20].join(' ')}
    >
      {paintOrder(items).map((i) => {
        const g = i.graphic!
        const p = i.presentation,
          pad = insets(p)
        const fills = g.type === 'Shader' ? [] : [...paints(g)].reverse()
        const paintId = (n: number) => 'fill-' + i.id + '-' + n
        const visible = g.noFill && fills.length ? fills[0] : undefined
        const align =
          g.textAlign === 'center' ? 0.5 : g.textAlign === 'right' ? 1 : 0
        const vert =
          g.vertical === 'center' ? 0.5 : g.vertical === 'end' ? 1 : 0
        return (
          <g
            key={i.id}
            opacity={g.opacity}
            fill={
              g.type === 'Shader'
                ? 'url(#shader-' + i.id + ')'
                : visible
                  ? (visible.stops?.[0].color ?? visible.color)
                  : g.noFill
                    ? 'none'
                    : g.fill
            }
            fillOpacity={g.type === 'Shader' ? undefined : g.fillOpacity}
            style={p?.blend ? { mixBlendMode: p.blend } : undefined}
            transform={
              'rotate(' +
              g.rotation +
              ' ' +
              (i.x + i.w / 2) +
              ' ' +
              (i.y + i.h / 2) +
              ') translate(' +
              (p?.flipX ? 2 * i.x + i.w : 0) +
              ' ' +
              (p?.flipY ? 2 * i.y + i.h : 0) +
              ') scale(' +
              (p?.flipX ? -1 : 1) +
              ' ' +
              (p?.flipY ? -1 : 1) +
              ')'
            }
          >
            {g.type === 'Shader' && (
              <defs>
                <radialGradient
                  id={'shader-' + i.id}
                  cx="28%"
                  cy="22%"
                  r="106%"
                >
                  <stop stopColor="#fff7dd" />
                  <stop offset=".44" stopColor={g.fill} />
                  <stop offset="1" stopColor="#2a1960" />
                </radialGradient>
              </defs>
            )}
            {g.type === 'Text' && g.background && (
              <path d={cornerPath(i, g, i.x, i.y)} fill={g.background} />
            )}
            {g.type === 'Text' ? (
              <text
                x={i.x + pad.l + align * (i.w - pad.l - pad.r)}
                textAnchor={align === 1 ? 'end' : align ? 'middle' : 'start'}
                y={
                  i.y +
                  pad.t +
                  g.size +
                  vert * (i.h - pad.t - pad.b - g.size * (g.leading ?? 1.12))
                }
                letterSpacing={g.tracking ?? -0.04 * g.size}
                fontFamily={fontCSS(g).fontFamily}
                fontSize={g.size}
                fontWeight={fontCSS(g).fontWeight}
                fontStyle={g.italic ? 'italic' : undefined}
                textDecoration={isRich(g) ? undefined : line(g.decoration)}
              >
                {isRich(g)
                  ? segments(g).map(({ start, text, look }) => (
                      <tspan
                        key={start}
                        fill={look.color?.slice(0, 7)}
                        fontFamily={fontCSS(look).fontFamily}
                        fontSize={look.size}
                        fontWeight={fontCSS(look).fontWeight}
                        fontStyle={look.italic ? 'italic' : 'normal'}
                        letterSpacing={look.tracking}
                        textDecoration={line(look.decoration)}
                      >
                        {text}
                      </tspan>
                    ))
                  : g.content}
              </text>
            ) : (
              <>
                {fills.length > 0 && (
                  <defs
                    dangerouslySetInnerHTML={{
                      __html: fills
                        .map((v, n) =>
                          v.type === 'Solid'
                            ? ''
                            : paintSVG(v, paintId(n), i, i.x, i.y),
                        )
                        .join(''),
                    }}
                  />
                )}
                {[
                  ...(g.noFill ? [] : [undefined]),
                  ...fills.map((v, n) => ({
                    fill: v.type === 'Solid' ? v.color : `url(#${paintId(n)})`,
                    fillOpacity: v.type === 'Solid' ? (v.opacity ?? 1) : 1,
                  })),
                ].map((paint, n) =>
                  g.type === 'Ellipse' ? (
                    <ellipse
                      key={n}
                      cx={i.x + i.w / 2}
                      cy={i.y + i.h / 2}
                      rx={i.w / 2}
                      ry={i.h / 2}
                      {...paint}
                    />
                  ) : (
                    <path key={n} d={cornerPath(i, g, i.x, i.y)} {...paint} />
                  ),
                )}
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}
