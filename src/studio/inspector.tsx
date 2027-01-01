import { useState, type ReactNode } from 'react'
import { IconPicker } from './icon-picker'
import { useIconPaint } from './vector'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Eye,
  EyeOff,
  LayoutGrid,
  Square,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  RemoveFormatting,
  ArrowUpToLine,
  ArrowDownToLine,
  Minus,
  Plus,
  Lock,
  Unlock,
  MoveHorizontal,
  MoveVertical,
  Scaling,
  Blend,
  PanelTop,
  SquareRoundCorner,
  WrapText,
  ChevronDown,
  Link2,
  Ruler,
  Scan,
  ArrowDown,
  ArrowRight,
  AlignHorizontalSpaceBetween,
} from 'lucide-react'
import { Effects } from './effects'
import { Font } from '../work/font'
import { familyOf } from './fonts'
import { Fills } from './fills'
import { Action, Color, Field } from './fields'
import {
  blends,
  cornerKeys,
  corners,
  hasCorners,
  hasSides,
  insets,
} from './paint'
import { layoutChange, parentOf } from './layout'
import {
  maxSize,
  minSize,
  type Placement,
  type Graphic,
  type Asset,
  type Sizing,
  type Theme,
  type Token,
} from './model'
import {
  isRich,
  rangeLook,
  resetSpans,
  spanKeys,
  styleAll,
  withContent,
} from './rich-text'
import { useTextEditing } from './text-editing'
import { bind, cleanBindings, tokenValue, type TokenField } from './tokens'
import { TokenContext, TokenInput } from './token-field'

const spacingName = (key: 'px' | 'py' | 'mx' | 'my') =>
  (key[1] === 'x' ? 'Horizontal ' : 'Vertical ') +
  (key[0] === 'p' ? 'padding' : 'margin')
const cornerNames = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const sides = [
  ['pt', 't', 'Top'],
  ['pr', 'r', 'Right'],
  ['pb', 'b', 'Bottom'],
  ['pl', 'l', 'Left'],
] as const
const axes = ['Left', 'Center', 'Right'],
  vertical = ['Top', 'Middle', 'Bottom']
export function Inspector({
  item: i,
  items,
  tokens,
  asset,
  icons,
  change,
  align,
  multiple,
  component,
  colors,
  themes,
}: {
  item: Placement
  items: Placement[]
  tokens: Token[]
  asset?: Asset
  icons: Asset[]
  change: (items: Placement[]) => void
  align: (a: 'x' | 'y', v: number) => void
  multiple: boolean
  // What the canvas knows about a component, and the colours below a selection.
  component?: ReactNode
  colors?: ReactNode
  themes?: { list: Theme[]; set(id?: string): void }
}) {
  const [more, tellMore] = useState(false)
  const g = i.graphic,
    p = i.presentation || {},
    parent = parentOf(i, items)
  const ink = useIconPaint(asset, i)
  const icon = !g && asset?.kind === 'Logo',
    frame = g?.type === 'Frame',
    text = g?.type === 'Text',
    ratio = p.ratio ?? icon
  const patch = (v: Partial<Placement>) =>
    change(items.map((x) => (x === i ? { ...x, ...v } : x)))
  const layout = (v: Partial<Placement>) => change(layoutChange(items, i, v))
  const style = (v: Partial<NonNullable<Placement['presentation']>>) =>
    patch({ presentation: { ...p, ...v } })
  const arrange = (v: Partial<NonNullable<Placement['presentation']>>) =>
    layout({ presentation: { ...p, ...v } })
  // While someone types, the text on the canvas is newer than the layer.
  const live = useTextEditing(i.id)
  const words = live?.g ?? g
  const range = live && live.end > live.start ? live : undefined
  const look =
    text && words
      ? rangeLook(words, range?.start ?? 0, range?.end ?? words.content.length)
      : undefined
  const graphic = (v: Partial<Graphic>) => {
    if (!g) return
    const next = (now: Graphic) => {
      const styled = text ? styleAll(now, v) : { ...now, ...v }
      return v.content === undefined ? styled : withContent(now, v.content)
    }
    if (live) live.patch(next)
    else layout({ graphic: next(g) })
  }
  // Styles the selected letters, or the whole text without a selection.
  const letters = (v: Parameters<NonNullable<typeof live>['apply']>[0]) => {
    if (range) range.apply(v)
    else
      graphic({
        ...v,
        ...('decoration' in v
          ? { decoration: v.decoration === 'none' ? undefined : v.decoration }
          : {}),
      } as Partial<Graphic>)
  }
  const connect = (field: TokenField, token?: Token) => {
    const own = (spanKeys as readonly string[]).includes(field)
    const value = token && { [field]: tokenValue(field, token) }
    if (range && own && field !== 'leading')
      return range.apply(
        value ?? { [field]: look?.[field as 'fill'] },
        token && { [field]: token.id },
      )
    if (live && own)
      return live.patch(
        (now) =>
          value
            ? styleAll(now, { ...value, ...(field === 'fill' ? { noFill: undefined } : {}) })
            : now,
        { [field]: token?.id },
      )
    // Every word follows the variable, also the ones styled apart.
    const base = token && own && g?.spans ? { ...i, graphic: styleAll(g, value!) } : i
    layout(bind(base, field, token))
  }
  // Variables of the selected letters, for the inputs that style them.
  const shown = range ? { ...i, tokens: look?.tokens } : i
  // Switching between one value and several keeps values and variables.
  const toggleCorners = () => {
    if (!g) return
    const t = i.tokens || {}
    const split = !hasCorners(g)
    layout({
      graphic: {
        ...g,
        ...(split ? {} : { radius: corners(g)[0] }),
        ...Object.fromEntries(
          cornerKeys.map((key, n) => [key, split ? corners(g)[n] : undefined]),
        ),
      },
      tokens: cleanBindings({
        ...t,
        radius: split ? undefined : t.radiusTL,
        ...Object.fromEntries(
          cornerKeys.map((key) => [key, split ? t.radius : undefined]),
        ),
      }),
    })
  }
  const toggleSides = () => {
    const t = i.tokens || {}
    const split = !hasSides(p)
    const box = insets(p)
    layout({
      presentation: {
        ...p,
        px: split ? p.px : box.l,
        py: split ? p.py : box.t,
        pt: split ? box.t : undefined,
        pr: split ? box.r : undefined,
        pb: split ? box.b : undefined,
        pl: split ? box.l : undefined,
      },
      tokens: cleanBindings({
        ...t,
        px: split ? undefined : t.pl,
        py: split ? undefined : t.pt,
        pt: split ? t.py : undefined,
        pr: split ? t.px : undefined,
        pb: split ? t.py : undefined,
        pl: split ? t.px : undefined,
      }),
    })
  }
  const angle = g?.rotation ?? p.angle ?? 0
  const rotate = (value: number) =>
    g ? graphic({ rotation: value }) : style({ angle: value })
  const flow = p.flow || 'Freeform'
  const size = (axis: 'w' | 'h', n: number) => {
    const other = axis === 'w' ? 'h' : 'w'
    layout({
      presentation: {
        ...p,
        [axis === 'w' ? 'width' : 'height']: {
          ...(axis === 'w' ? p.width : p.height),
          mode: 'Fixed',
        },
      },
      [axis]: n,
      ...(ratio
        ? { [other]: Math.max(minSize, Math.min(maxSize, (n * i[other]) / i[axis])) }
        : {}),
    })
  }
  const spacing = (key: 'px' | 'py' | 'mx' | 'my') => (
    <TokenInput field={key} name={spacingName(key)}>
      <Field
        name={spacingName(key)}
        icon={key[1] === 'x' ? <MoveHorizontal /> : <MoveVertical />}
        unit="px"
        value={p[key] || 0}
        onChange={(n) => arrange({ [key]: n })}
      />
    </TokenInput>
  )
  const anchor = (axis: 'x' | 'y', factor: number) => {
    const dim = axis === 'x' ? 'w' : 'h'
    layout({
      presentation: {
        ...p,
        [axis === 'x' ? 'horizontal' : 'vertical']: undefined,
        [axis === 'x' ? 'anchorX' : 'anchorY']: factor,
      },
      ...(parent
        ? { [axis]: parent[axis] + (parent[dim] - i[dim]) * factor }
        : {}),
    })
  }
  const padding = (
    <>
      <small className="prop-toggle">
                    Padding
                    <Action name="Individual sides" active={hasSides(p)} press={toggleSides}>
                      <PanelTop />
                    </Action>
                  </small>
                {hasSides(p) ? (
                  <div className="prop-quad">
                    {sides.map(([key, side, name]) => (
                      <TokenInput
                        key={key}
                        field={key}
                        name={name + ' padding'}
                      >
                        <Field
                          name={name + ' padding'}
                          icon={name[0]}
                          unit="px"
                          value={insets(p)[side]}
                          onChange={(n) => arrange({ [key]: n })}
                        />
                      </TokenInput>
                    ))}
                  </div>
                ) : (
                  <div className="prop-row">
                    {spacing('px')}
                    {spacing('py')}
                  </div>
                )}
    </>
  )
  const alignment = (
    <div className="prop-row">
      {[
        [AlignStartVertical, AlignCenterVertical, AlignEndVertical],
        [AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal],
      ].map((group, n) => (
        <div key={n} className="segments">
          {group.map((Icon, k) => (
            <Action
              key={k}
              name={'Align ' + (n ? vertical : axes)[k]}
              press={() =>
                parent && !multiple
                  ? anchor(n ? 'y' : 'x', k / 2)
                  : align(n ? 'y' : 'x', k / 2)
              }
            >
              <Icon />
            </Action>
          ))}
        </div>
      ))}
    </div>
  )
  if (multiple)
    return (
      <div className="property-stack">
        <section>
          <div className="prop-title">Align</div>
          {alignment}
        </section>
        {component}
        {colors}
      </div>
    )
  const ax = p.anchorX ?? 0,
    ay = p.anchorY ?? 0
  const inFlow = !!parent?.presentation?.flow && parent.presentation.flow !== 'Freeform'
  const limited = !!(p.mx || p.my || p.width?.min || p.width?.max || p.height?.min || p.height?.max || p.horizontal || p.vertical || (text && (p.px || p.py || hasSides(p))) || ax || ay)
  return (
    <TokenContext value={{ tokens, item: i, bind: connect }}>
      <div className="property-stack">
        <section>
          <div className="prop-title">
            Layout
            <Action name={ratio ? 'Unlock aspect ratio' : 'Lock aspect ratio'} active={!!ratio} press={() => style({ ratio: !ratio })}>
              <Link2 />
            </Action>
            <Action name={(more ? 'Hide' : 'Show') + ' constraints'} active={more} press={() => tellMore(!more)}>
              <Ruler />
              {limited && !more && <i className="prop-dot" />}
            </Action>
            <Action name={i.locked ? 'Unlock' : 'Lock'} active={!!i.locked} press={() => patch({ locked: !i.locked })}>
              {i.locked ? <Lock /> : <Unlock />}
            </Action>
          </div>
          <fieldset disabled={i.locked}>
            {parent && alignment}
            <div className="prop-row">
              {(['x', 'y'] as const).map((a) => (
                <Field
                  key={a}
                  name={a.toUpperCase() + ' position'}
                  icon={a.toUpperCase()}
                  min={-100000}
                  max={100000}
                  value={i[a] - (parent?.[a] || 0)}
                  onChange={(v) => layout({ [a]: Math.max(-100000, Math.min(100000, v + (parent?.[a] || 0))) })}
                />
              ))}
            </div>
            <div className="prop-row">
              {(['width', 'height'] as const).map((key) => {
                const horizontal = key === 'width',
                  d = horizontal ? 'w' : 'h',
                  title = horizontal ? 'Width' : 'Height',
                  spec = p[key] || {},
                  mode = spec.mode || 'Fixed'
                const set = (patch: Sizing) =>
                  arrange({ [key]: { ...spec, ...patch } })
                const modes = parent
                  ? ['Fixed', 'Relative', 'Hug', 'Fill', 'Auto', 'Calculate']
                  : ['Fixed', 'Hug', 'Auto']
                return (
                  <div className="size-control" data-mode={mode} key={key}>
                    <TokenInput
                      field={d}
                      name={title}
                      off={mode === 'Relative' || mode === 'Calculate'}
                    >
                      <Field
                        name={title}
                        icon={horizontal ? 'W' : 'H'}
                        value={
                          mode === 'Relative' || mode === 'Calculate'
                            ? (spec.percent ?? 100)
                            : i[d]
                        }
                        min={
                          mode === 'Relative' || mode === 'Calculate' ? 0 : minSize
                        }
                        max={
                          mode === 'Relative' || mode === 'Calculate'
                            ? 1000
                            : maxSize
                        }
                        onChange={(n) =>
                          mode === 'Relative' || mode === 'Calculate'
                            ? set({ percent: n })
                            : size(d, n)
                        }
                      />
                    </TokenInput>
                    <select
                      aria-label={title + ' mode'}
                      value={mode}
                      onChange={(e) => {
                        const m = e.target.value
                        if (m === 'min' || m === 'max')
                          set({ [m]: m === 'min' ? minSize : maxSize })
                        else
                          set({
                            mode: m as Sizing['mode'],
                            ...((m === 'Relative' || m === 'Calculate') &&
                            parent
                              ? {
                                  percent: Math.min(
                                    1000,
                                    (100 * i[d]) /
                                      Math.max(
                                        1,
                                        parent[d] -
                                          2 *
                                            ((horizontal
                                              ? parent.presentation?.px
                                              : parent.presentation?.py) || 0),
                                      ),
                                  ),
                                  offset: 0,
                                }
                              : {}),
                          })
                      }}
                    >
                      {modes.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      {spec.min === undefined && (
                        <option value="min">Add min {key}</option>
                      )}
                      {spec.max === undefined && (
                        <option value="max">Add max {key}</option>
                      )}
                    </select>
                    <span>
                      {mode === 'Fixed' ? '' : mode === 'Relative' ? '%' : mode === 'Calculate' ? 'Calc' : mode}
                      <ChevronDown />
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="prop-row">
              <Field name="Rotation" min={-360} max={360} unit="°" icon="∠" value={angle} onChange={rotate} />
              <div className="segments">
                <Action name="Rotate" press={() => rotate((angle + 90) % 360)}>
                  <RotateCw />
                </Action>
                <Action name="Flip Horizontal" active={!!p.flipX} press={() => style({ flipX: !p.flipX })}>
                  <FlipHorizontal2 />
                </Action>
                <Action name="Flip Vertical" active={!!p.flipY} press={() => style({ flipY: !p.flipY })}>
                  <FlipVertical2 />
                </Action>
              </div>
            </div>
            {(['width', 'height'] as const).map((key) => {
              const spec = p[key]
              if (!spec) return null
              return (['min', 'max', 'offset'] as const).map((k) => {
                if (
                  k === 'offset'
                    ? spec.mode !== 'Calculate'
                    : spec[k] === undefined
                )
                  return null
                const name =
                  (k === 'offset' ? 'Offset' : k === 'min' ? 'Min' : 'Max') +
                  ' ' +
                  key
                return (
                  <div key={key + k} className="prop-row">
                    <Field
                      name={name}
                      icon={name}
                      unit="px"
                      value={spec[k] ?? 0}
                      min={
                        k === 'offset'
                          ? -maxSize
                          : k === 'max'
                            ? (spec.min ?? minSize)
                            : minSize
                      }
                      max={k === 'min' ? (spec.max ?? maxSize) : maxSize}
                      onChange={(value) =>
                        arrange({ [key]: { ...spec, [k]: value } })
                      }
                    />
                    {k !== 'offset' && (
                      <Action
                        name={'Remove ' + name}
                        press={() =>
                          arrange({ [key]: { ...spec, [k]: undefined } })
                        }
                      >
                        <Minus />
                      </Action>
                    )}
                  </div>
                )
              })
            })}
            {more && (
              <>
                <small>Constraints</small>
            <div className="position-grid">
              {(['x', 'y'] as const).map((axis) => (
                <select
                  key={axis}
                  aria-label={
                    axis === 'x' ? 'Horizontal anchor' : 'Vertical anchor'
                  }
                  value={
                    axis === 'x' ? (p.horizontal ?? ax) : (p.vertical ?? ay)
                  }
                  onChange={(e) => {
                    const v = e.target.value
                    const key = axis === 'x' ? 'horizontal' : 'vertical'
                    if (v === 'both' || v === 'scale') style({ [key]: v })
                    else
                      style({
                        [key]: undefined,
                        [axis === 'x' ? 'anchorX' : 'anchorY']: +v,
                      })
                  }}
                >
                  {(axis === 'x' ? axes : vertical).map((v, k) => (
                    <option key={v} value={k / 2}>
                      {v}
                    </option>
                  ))}
                  <option value="both">
                    {axis === 'x' ? 'Left & Right' : 'Top & Bottom'}
                  </option>
                  <option value="scale">Scale</option>
                </select>
              ))}
              <div className="anchors">
                {['top', 'left', 'right', 'bottom'].map((name, k) => (
                  <Action
                    key={name}
                    name={'Anchor to ' + name}
                    active={
                      (k === 0 || k === 3 ? p.vertical : p.horizontal) ===
                        'both' ||
                      (k === 0 || k === 3 ? ay : ax) === (k < 2 ? 0 : 1)
                    }
                    press={() =>
                      anchor(k === 0 || k === 3 ? 'y' : 'x', k < 2 ? 0 : 1)
                    }
                  >
                    <Minus />
                  </Action>
                ))}
              </div>
              <Field
                name="Z-index"
                icon="Z"
                value={items.indexOf(i)}
                max={items.length - 1}
                onChange={(n) => {
                  const rest = items.filter((x) => x !== i)
                  rest.splice(Math.floor(n), 0, i)
                  change(rest)
                }}
              />
            </div>
                {text && padding}
                {parent && !icon && (
                  <>
                    <small>Margin</small>
                    <div className="prop-row">
                      {spacing('mx')}
                      {spacing('my')}
                    </div>
                  </>
                )}
              </>
            )}
            {(text || inFlow) && (
              <div className="prop-row prop-checks">
                {text && (
                  <label className="prop-check">
                    <input type="checkbox" checked={g?.clip ?? true} onChange={(e) => graphic({ clip: e.target.checked })} />
                    Clip content
                  </label>
                )}
                {inFlow && !frame && (
                  <label className="prop-check">
                    <input type="checkbox" checked={!!p.absolute} onChange={(e) => arrange({ absolute: e.target.checked || undefined })} />
                    Absolute position
                  </label>
                )}
              </div>
            )}
          </fieldset>
        </section>
        <fieldset disabled={i.locked}>
          {frame && (
            <section>
              <div className="prop-title">
                Auto layout
                {flow === 'Flex' && (
                  <>
                    <Action name="Wrap" active={!!p.wrap} press={() => arrange({ wrap: !p.wrap })}>
                      <WrapText />
                    </Action>
                    <Action name="Space between" active={!!p.distribute} press={() => arrange({ distribute: !p.distribute })}>
                      <AlignHorizontalSpaceBetween />
                    </Action>
                  </>
                )}
                <Action name={flow === 'Freeform' ? 'Add auto layout' : 'Remove auto layout'} press={() => arrange({ flow: flow === 'Freeform' ? 'Flex' : 'Freeform' })}>
                  {flow === 'Freeform' ? <Plus /> : <Minus />}
                </Action>
              </div>
              {flow !== 'Freeform' && (
                <div className="layout-alignment">
                  <div className="nine">
                    {Array.from({ length: 9 }, (_, k) => (
                      <Action
                        key={k}
                        name={
                          'Align ' +
                          vertical[Math.floor(k / 3)].toLowerCase() +
                          ' ' +
                          axes[k % 3].toLowerCase()
                        }
                        active={(p.align || 0) === k}
                        press={() => arrange({ align: k })}
                      >
                        <i />
                      </Action>
                    ))}
                  </div>
                  <div>
                    <div className="segments">
                      {(
                        [
                          ['Column', ArrowDown, flow === 'Flex' && !!p.column, { flow: 'Flex', column: true }],
                          ['Row', ArrowRight, flow === 'Flex' && !p.column, { flow: 'Flex', column: false }],
                          ['Grid', LayoutGrid, flow === 'Grid', { flow: 'Grid' }],
                          ['Block', Square, flow === 'Block', { flow: 'Block' }],
                        ] as const
                      ).map(([name, Icon, on, to]) => (
                        <Action key={name} name={name} active={on} press={() => arrange(to)}>
                          <Icon />
                        </Action>
                      ))}
                    </div>
                    {flow !== 'Block' &&
                      (flow === 'Grid' || !p.column || p.wrap) && (
                        <TokenInput field="gap" name="Horizontal gap">
                          <Field
                            name="Horizontal gap"
                            value={p.gap ?? 8}
                            icon={<MoveHorizontal />}
                            onChange={(gap) => arrange({ gap })}
                          />
                        </TokenInput>
                      )}
                    {(flow !== 'Flex' || p.column || p.wrap) && (
                      <TokenInput field="rowGap" name="Vertical gap">
                        <Field
                          name="Vertical gap"
                          value={p.rowGap ?? 8}
                          icon={<MoveVertical />}
                          onChange={(rowGap) => arrange({ rowGap })}
                        />
                      </TokenInput>
                    )}
                  </div>
                </div>
              )}
              {flow !== 'Freeform' && (
                <>
                  {padding}
                </>
              )}
              <div className="prop-row prop-checks">
                <label className="prop-check">
                  <input type="checkbox" checked={!!g?.clip} onChange={(e) => graphic({ clip: e.target.checked })} />
                  Clip content
                </label>
                {inFlow && (
                  <label className="prop-check">
                    <input type="checkbox" checked={!!p.absolute} onChange={(e) => arrange({ absolute: e.target.checked || undefined })} />
                    Absolute position
                  </label>
                )}
              </div>
            </section>
          )}
          {component}
          {text && g && words && look && (
            <section>
              <div className="prop-title">
                Text
                {range ? (
                  <small className="prop-note">Selected text</small>
                ) : (
                  isRich(words) && (
                    <Action
                      name="Reset mixed styles"
                      press={() =>
                        live
                          ? live.patch(resetSpans)
                          : layout({ graphic: resetSpans(g) })
                      }
                    >
                      <RemoveFormatting />
                    </Action>
                  )
                )}
              </div>
              <TokenContext value={{ tokens, item: shown, bind: connect }}>
                <TokenInput field="family" name="Font family">
                  <Font
                    label="Font family"
                    bare
                    value={look.family ?? 'Mixed'}
                    used={items.flatMap((v) =>
                      v.graphic?.type === 'Text' ? [familyOf(v.graphic)] : [],
                    )}
                    set={(family) => family && letters({ family })}
                  />
                </TokenInput>
                <div className="prop-row">
                  <TokenInput field="weight" name="Weight">
                    <Field
                      name="Weight"
                      min={100}
                      max={900}
                      value={look.weight ?? words.weight}
                      mixed={look.weight === undefined}
                      onChange={(weight) => letters({ weight })}
                    />
                  </TokenInput>
                  <TokenInput field="size" name="Size">
                    <Field
                      name="Size"
                      icon="Aa"
                      min={6}
                      max={240}
                      value={look.size ?? words.size}
                      mixed={look.size === undefined}
                      onChange={(size) => letters({ size })}
                    />
                  </TokenInput>
                </div>
                <div className="prop-row">
                  <div className="segments">
                    <Action
                      name="Bold"
                      active={(look.weight ?? 0) >= 600}
                      press={() =>
                        letters({ weight: (look.weight ?? 0) >= 600 ? 400 : 700 })
                      }
                    >
                      <Bold />
                    </Action>
                    <Action
                      name="Italic"
                      active={!!look.italic}
                      press={() => letters({ italic: look.italic ? undefined : true })}
                    >
                      <Italic />
                    </Action>
                    {(
                      [
                        ['underline', 'Underline', Underline],
                        ['strike', 'Strikethrough', Strikethrough],
                      ] as const
                    ).map(([line, name, Icon]) => (
                      <Action
                        key={line}
                        name={name}
                        active={look.decoration === line}
                        press={() =>
                          letters({
                            decoration: look.decoration === line ? 'none' : line,
                          })
                        }
                      >
                        <Icon />
                      </Action>
                    ))}
                  </div>
                </div>
                <div className="prop-row">
                  <div>
                    <small>Line height</small>
                    <TokenContext value={{ tokens, item: i, bind: connect }}>
                      <TokenInput field="leading" name="Line height">
                        <Field
                          name="Line height"
                          icon={<MoveVertical />}
                          min={0.5}
                          max={8}
                          value={words.leading ?? 1.12}
                          onChange={(leading) => graphic({ leading })}
                        />
                      </TokenInput>
                    </TokenContext>
                  </div>
                  <div>
                    <small>Letter spacing</small>
                    <TokenInput field="tracking" name="Letter spacing">
                      <Field
                        name="Letter spacing"
                        icon={<MoveHorizontal />}
                        min={-100}
                        max={500}
                        unit="px"
                        value={look.tracking ?? words.tracking ?? -0.04 * words.size}
                        mixed={look.tracking === undefined}
                        onChange={(tracking) => letters({ tracking })}
                      />
                    </TokenInput>
                  </div>
                </div>
              </TokenContext>
              <small>Alignment</small>
              <div className="prop-row">
                <div className="segments">
                  {(['left', 'center', 'right', 'justify'] as const).map(
                    (a, k) => {
                      const Icon = [
                        AlignLeft,
                        AlignCenter,
                        AlignRight,
                        AlignJustify,
                      ][k]
                      return (
                        <Action
                          key={a}
                          name={'Text ' + a}
                          active={(g.textAlign ?? 'left') === a}
                          press={() => graphic({ textAlign: a })}
                        >
                          <Icon />
                        </Action>
                      )
                    },
                  )}
                </div>
                <div className="segments">
                  {(['start', 'center', 'end'] as const).map((a, k) => {
                    const Icon = [
                      ArrowUpToLine,
                      AlignCenterHorizontal,
                      ArrowDownToLine,
                    ][k]
                    return (
                      <Action
                        key={a}
                        name={'Vertical ' + a}
                        active={(g.vertical ?? 'start') === a}
                        press={() => graphic({ vertical: a })}
                      >
                        <Icon />
                      </Action>
                    )
                  })}
                </div>
              </div>
              <textarea
                aria-label="Text content"
                key={words.content}
                defaultValue={words.content}
                maxLength={6000}
                onBlur={(e) => {
                  if (e.target.value !== words.content)
                    graphic({ content: e.target.value })
                }}
              />
            </section>
          )}
          {g ? (
            <>
              {range && look ? (
                <section>
                  <div className="prop-title">
                    Text color
                    <small className="prop-note">Selected text</small>
                  </div>
                  <TokenContext value={{ tokens, item: shown, bind: connect }}>
                    <TokenInput field="fill" name="Text color">
                      <Color
                        name="Text color"
                        value={look.fill ?? g.fill}
                        mixed={look.fill === undefined}
                        update={(fill) => letters({ fill })}
                      />
                    </TokenInput>
                  </TokenContext>
                </section>
              ) : (
                <Fills
                  g={words ?? g}
                  mixed={text && look?.fill === undefined}
                  update={graphic}
                />
              )}
              {text && (
                <section>
                  <div className="prop-title">
                    Background Fill
                    <Action
                      name="Toggle background fill"
                      press={() =>
                        graphic({
                          background: g.background ? undefined : '#ffffff',
                        })
                      }
                    >
                      {g.background ? <Minus /> : <Plus />}
                    </Action>
                  </div>
                  {g.background && (
                    <TokenInput field="background" name="Background Fill">
                      <Color
                        name="Background Fill"
                        value={g.background}
                        update={(background) => graphic({ background })}
                      />
                    </TokenInput>
                  )}
                </section>
              )}
              <Effects g={g} update={graphic} />
            </>
          ) : (
            <>
              {icon && (
                <>
                  <section>
                    <div className="prop-title">Icon</div>
                    <IconPicker
                      asset={asset}
                      item={i}
                      icons={icons}
                      patch={patch}
                    />
                    <div className="prop-title">
                      Colors
                      <Action
                        name="Reset icon color"
                        press={() => style({ tint: undefined })}
                      >
                        <Minus />
                      </Action>
                    </div>
                    <TokenInput field="tint" name="Icon color">
                      <Color
                        name="Icon color"
                        value={p.tint || ink?.color || '#000000'}
                        update={(tint) => style({ tint })}
                      />
                    </TokenInput>
                  </section>
                  <section>
                    <div className="prop-title">Stroke</div>
                    <TokenInput field="stroke" name="Stroke width">
                      <Field
                        name="Stroke width"
                        value={p.stroke ?? ink?.stroke ?? 0}
                        max={12}
                        icon={<Scaling />}
                        onChange={(stroke) => style({ stroke })}
                      />
                    </TokenInput>
                  </section>
                </>
              )}
              {asset &&
                (!icon ||
                  (!i.detached &&
                    !asset.unlisted &&
                    asset.versions.length > 1)) && (
                  <section>
                    <div className="prop-title">Revision</div>
                    <select
                      aria-label="Revision"
                      value={i.pin || ''}
                      onChange={(e) =>
                        patch({ pin: e.target.value || undefined })
                      }
                    >
                      <option value="">Follow latest</option>
                      {asset.versions.map((r, k) => (
                        <option key={r.id} value={r.id}>
                          v{k + 1}
                          {r.id === asset.approved ? ' · Approved' : ''}
                        </option>
                      ))}
                    </select>
                  </section>
                )}
            </>
          )}
          {colors}
          <section>
            <div className="prop-title">
              Appearance
              {g && g.type !== 'Ellipse' && (
                <Action name="Individual corners" active={hasCorners(g)} press={toggleCorners}>
                  <SquareRoundCorner />
                </Action>
              )}
              <Action name="Toggle visibility" press={() => patch({ hidden: !i.hidden })}>
                {i.hidden ? <EyeOff /> : <Eye />}
              </Action>
            </div>
            <div className="prop-row">
              <TokenInput field={g ? 'opacity' : 'alpha'} name="Opacity">
                <Field
                  name="Opacity"
                  icon={<Blend />}
                  max={100}
                  unit="%"
                  value={(g?.opacity ?? p.alpha ?? 1) * 100}
                  onChange={(v) => (g ? graphic({ opacity: v / 100 }) : style({ alpha: v / 100 }))}
                />
              </TokenInput>
              {g && g.type !== 'Ellipse' && !hasCorners(g) && (
                <TokenInput field="radius" name="Corner radius">
                  <Field name="Corner radius" icon={<Scan />} max={1500} value={g.radius} onChange={(radius) => graphic({ radius })} />
                </TokenInput>
              )}
            </div>
            {g && g.type !== 'Ellipse' && hasCorners(g) && (
              <div className="prop-quad">
                {([0, 1, 3, 2] as const).map((n) => (
                  <TokenInput
                    key={n}
                    field={cornerKeys[n]}
                    name={cornerNames[n] + ' radius'}
                  >
                    <Field
                      name={cornerNames[n] + ' radius'}
                      icon={'⌜⌝⌟⌞'[n]}
                      max={1500}
                      value={corners(g)[n]}
                      onChange={(value) => graphic({ [cornerKeys[n]]: value })}
                    />
                  </TokenInput>
                ))}
              </div>
            )}
            <label className="prop-pick">
              Blend mode
              <select
                value={p.blend ?? 'normal'}
                onChange={(e) =>
                  style({
                    blend:
                      e.target.value === 'normal'
                        ? undefined
                        : (e.target.value as NonNullable<typeof p.blend>),
                  })
                }
              >
                {blends.map((v) => (
                  <option key={v} value={v}>
                    {v[0].toUpperCase() + v.slice(1).replace('-', ' ')}
                  </option>
                ))}
              </select>
            </label>
            {g && (
              <label className="prop-pick">
                Mask
                <select aria-label="Mask shape" value={g.mask ?? ''} onChange={(e) => graphic({ mask: (e.target.value || undefined) as Graphic['mask'] })}>
                  <option value="">None</option>
                  <option value="circle">Ellipse</option>
                  <option value="diamond">Diamond</option>
                </select>
              </label>
            )}
            {themes && (
              <label className="prop-pick">
                Theme
                <select aria-label="Theme" value={i.theme ?? ''} onChange={(e) => themes.set(e.target.value || undefined)}>
                  <option value="">Same as the file</option>
                  {themes.list.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>
        </fieldset>
      </div>
    </TokenContext>
  )
}
