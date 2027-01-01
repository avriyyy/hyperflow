import { parse } from '@babel/parser'

// Reads the markup a React file would draw. The code is never run: only the
// few harmless parts of the language that such files use are worked out here.
export type Markup = {
  tag: string
  attrs: Record<string, string>
  children: (Markup | string)[]
  // The component this element is the outside of.
  name?: string
  // Where a component comes from that is not part of the code.
  from?: string
}
type Node = { type: string; [key: string]: any }
type Scope = { vars: Map<string, unknown>; up?: Scope }
type Closure = { closure: true; node: Node; scope: Scope; name: string }
type Native = { native: (...args: unknown[]) => unknown }
type Outside = { outside: string; from: string }

export class Unreadable extends Error {}
const stop = (what: string): never => {
  throw new Unreadable(what)
}
const is = <T>(v: unknown, key: string): v is T =>
  !!v && typeof v === 'object' && Object.hasOwn(v, key)
const isMarkup = (v: unknown): v is Markup =>
  is(v, 'tag') && is(v, 'attrs') && is(v, 'children')
const dashed = (v: string) => v.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
// SVG attributes that React writes in camel case. The rest already is.
const svgNames =
  /^(stroke|fill|clip(Path|Rule)|stop|font|flood|text(Anchor|Decoration|Rendering)|dominantBaseline|alignmentBaseline|baselineShift|color(Interpolation|Rendering)|mask(Type)|vectorEffect|paintOrder|shapeRendering|letterSpacing|wordSpacing|pointerEvents|marker(Start|Mid|End)|lightingColor|enableBackground|imageRendering)/
export const attributeName = (v: string) =>
  v === 'className'
    ? 'class'
    : v === 'htmlFor'
      ? 'for'
      : v === 'xlinkHref'
        ? 'xlink:href'
        : svgNames.test(v)
          ? dashed(v)
          : v
const unitless =
  /^(opacity|zIndex|fontWeight|lineHeight|flex|flexGrow|flexShrink|order|scale|zoom|aspectRatio|gridColumn|gridRow|fillOpacity|strokeOpacity|WebkitLineClamp|--.*)$/
const styleText = (v: object) =>
  Object.entries(v)
    .filter(([, x]) => typeof x === 'string' || typeof x === 'number')
    .map(
      ([k, x]) =>
        (k.startsWith('--') ? k : dashed(k)) +
        ':' +
        (typeof x === 'number' && x && !unitless.test(k) ? x + 'px' : x),
    )
    .join(';')

const largest = 200000
const arrays: Record<string, (list: unknown[], args: any[], run: Run) => unknown> = {
  map: (l, [f], run) => l.map((v, k) => run(f, [v, k, l])),
  flatMap: (l, [f], run) => l.flatMap((v, k) => run(f, [v, k, l]) as unknown),
  filter: (l, [f], run) => l.filter((v, k) => run(f, [v, k, l])),
  find: (l, [f], run) => l.find((v, k) => run(f, [v, k, l])),
  some: (l, [f], run) => l.some((v, k) => run(f, [v, k, l])),
  every: (l, [f], run) => l.every((v, k) => run(f, [v, k, l])),
  reduce: (l, [f, start], run) =>
    l.reduce((a, v, k) => run(f, [a, v, k, l]), start),
  includes: (l, [v]) => l.includes(v),
  indexOf: (l, [v]) => l.indexOf(v),
  join: (l, [v]) => l.map((x) => (x == null ? '' : words(x))).join(words(v ?? ',')),
  slice: (l, [a, b]) => l.slice(a, b),
  concat: (l, v) => l.concat(...v),
  reverse: (l) => [...l].reverse(),
  fill: (l, [v]) => l.map(() => v),
  keys: (l) => [...l.keys()],
  at: (l, [v]) => l.at(v),
}
const strings: Record<string, (text: string, args: any[]) => unknown> = {
  split: (t, [v]) => t.split(words(v)),
  trim: (t) => t.trim(),
  toUpperCase: (t) => t.toUpperCase(),
  toLowerCase: (t) => t.toLowerCase(),
  includes: (t, [v]) => t.includes(words(v)),
  startsWith: (t, [v]) => t.startsWith(words(v)),
  endsWith: (t, [v]) => t.endsWith(words(v)),
  indexOf: (t, [v]) => t.indexOf(words(v)),
  charAt: (t, [v]) => t.charAt(Number(v) || 0),
  slice: (t, [a, b]) => t.slice(a, b),
  repeat: (t, [n]) =>
    n >= 0 && n * t.length <= largest ? t.repeat(n) : stop('A text is too long'),
  padStart: (t, [n, v]) => (n <= 1000 ? t.padStart(n, words(v ?? ' ')) : stop('A text is too long')),
  toString: (t: string) => t,
}
function words(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || v == null) return String(v)
  if (Array.isArray(v)) return v.map((x) => (x == null ? '' : words(x))).join()
  return stop('Only plain text can go here')
}
// What clsx, cn and similar helpers make of their input.
const joined = (v: unknown): string =>
  !v || v === true
    ? ''
    : Array.isArray(v)
      ? v.map(joined).filter(Boolean).join(' ')
      : typeof v === 'object'
        ? Object.entries(v)
            .filter(([, on]) => on)
            .map(([k]) => k)
            .join(' ')
        : words(v)
type Run = (f: unknown, args: unknown[]) => unknown

const known: Record<string, unknown> = {
  undefined: undefined,
  NaN,
  Infinity,
  String: { native: (v: unknown) => words(v) } satisfies Native,
  Number: { native: (v: unknown) => Number(v) } satisfies Native,
  Boolean: { native: (v: unknown) => !!v } satisfies Native,
}
const spaces: Record<string, Record<string, (...args: any[]) => unknown>> = {
  Object: {
    keys: (v) => Object.keys(v ?? {}),
    values: (v) => Object.values(v ?? {}),
    entries: (v) => Object.entries(v ?? {}),
  },
  Array: { isArray: (v) => Array.isArray(v) },
  Math: Object.fromEntries(
    ['abs', 'ceil', 'floor', 'round', 'min', 'max', 'sin', 'cos', 'sqrt', 'pow'].map((k) => [
      k,
      (...v: number[]) => (Math[k as 'min'] as (...n: number[]) => number)(...v),
    ]),
  ),
}

// The elements of a module, a component or a loose piece of JSX, together with
// the stylesheets among them.
export function readJSX(code: string): (Markup | string)[] {
  const options = {
    sourceType: 'module' as const,
    plugins: ['jsx' as const, 'typescript' as const],
  }
  let body: Node[]
  try {
    body = parse(code, options).program.body
  } catch (error) {
    // Several elements next to each other only parse inside a fragment.
    const at = code.search(/<[a-z>]/i)
    if (at < 0) throw error
    body = parse(code.slice(0, at) + '<>' + code.slice(at) + '</>', options).program.body
  }
  let steps = 0,
    depth = 0
  const top: Scope = { vars: new Map() }
  const find = (name: string, scope?: Scope): Scope | undefined =>
    !scope ? undefined : scope.vars.has(name) ? scope : find(name, scope.up)

  const run: Run = (f, args) => {
    if (is<Native>(f, 'native')) return f.native(...args)
    if (!is<Closure>(f, 'closure')) return stop('This function is unknown')
    if (++depth > 120) stop('The components never end')
    const scope: Scope = { vars: new Map(), up: f.scope }
    f.node.params.forEach((p: Node, k: number) => assign(p, args[k], scope, args.slice(k)))
    const result =
      f.node.body.type === 'BlockStatement'
        ? block(f.node.body.body, scope)?.value
        : value(f.node.body, scope)
    depth--
    return result
  }
  // Fills a name, or the names inside { a, b = 1, ...rest } and [a, b].
  function assign(p: Node, v: unknown, scope: Scope, rest: unknown[] = []) {
    if (p.type === 'Identifier') scope.vars.set(p.name, v)
    else if (p.type === 'AssignmentPattern')
      assign(p.left, v === undefined ? value(p.right, scope) : v, scope)
    else if (p.type === 'RestElement') assign(p.argument, rest, scope)
    else if (p.type === 'ArrayPattern') {
      const list = Array.isArray(v) ? v : []
      p.elements.forEach(
        (e: Node | null, k: number) => e && assign(e, list[k], scope, list.slice(k)),
      )
    } else if (p.type === 'ObjectPattern') {
      const taken = new Set<string>()
      for (const e of p.properties) {
        if (e.type === 'RestElement')
          assign(
            e.argument,
            Object.fromEntries(Object.entries(v ?? {}).filter(([k]) => !taken.has(k))),
            scope,
          )
        else {
          const key = keyOf(e, scope)
          taken.add(key)
          assign(e.value, member(v ?? {}, key), scope)
        }
      }
    } else stop('This parameter is unknown')
  }
  const keyOf = (e: Node, scope: Scope) =>
    e.computed ? words(value(e.key, scope)) : words(e.key.name ?? e.key.value)
  function member(v: unknown, key: string | number): unknown {
    if (typeof v === 'string') return key === 'length' ? v.length : /^\d+$/.test(String(key)) ? v[Number(key)] : undefined
    if (Array.isArray(v)) return key === 'length' ? v.length : v[Number(key)]
    // Own values only, so nothing reaches the objects of the app.
    return v && typeof v === 'object' && Object.hasOwn(v, key) ? (v as Record<string, unknown>)[key] : undefined
  }
  const closure = (node: Node, scope: Scope, name = ''): Closure => ({
    closure: true,
    node,
    scope,
    name,
  })
  function declare(s: Node, scope: Scope) {
    if (s.type === 'FunctionDeclaration' && s.id)
      scope.vars.set(s.id.name, closure(s, scope, s.id.name))
    if (s.type === 'ImportDeclaration')
      for (const v of s.specifiers)
        scope.vars.set(v.local.name, {
          outside: v.imported?.name ?? v.local.name,
          from: s.source.value,
        } satisfies Outside)
  }
  function block(list: Node[], scope: Scope): { value: unknown } | undefined {
    for (const s of list) declare(s, scope)
    for (const s of list) {
      if (++steps > 400000) stop('This code is too long')
      if (s.type === 'ReturnStatement')
        return { value: s.argument ? value(s.argument, scope) : undefined }
      if (s.type === 'VariableDeclaration')
        for (const d of s.declarations) {
          const v = d.init ? value(d.init, scope) : undefined
          if (is<Closure>(v, 'closure') && !v.name && d.id.name) v.name = d.id.name
          assign(d.id, v, scope)
        }
      else if (s.type === 'IfStatement') {
        const next = value(s.test, scope) ? s.consequent : s.alternate
        const found =
          next &&
          block(next.type === 'BlockStatement' ? next.body : [next], {
            vars: new Map(),
            up: scope,
          })
        if (found) return found
      } else if (
        !/^(FunctionDeclaration|ImportDeclaration|EmptyStatement|TS\w+|ExpressionStatement)$/.test(s.type)
      )
        stop('This statement is unknown')
    }
  }
  function call(e: Node, scope: Scope): unknown {
    const args = () => list(e.arguments, scope)
    const f = e.callee
    if (f.type === 'MemberExpression' || f.type === 'OptionalMemberExpression') {
      const key = f.computed ? words(value(f.property, scope)) : f.property.name
      const owner = f.object.type === 'Identifier' && !find(f.object.name, scope) && f.object.name
      if (owner === 'React') return hook(key, args())
      if (owner === 'Array' && key === 'from') {
        const [v, change] = args()
        const n = Array.isArray(v) ? 0 : Number(member(v, 'length')) || 0
        if (n > 2000) stop('A list is too long')
        const all = Array.isArray(v) ? v : Array.from({ length: n }, () => undefined)
        return change ? all.map((x, k) => run(change, [x, k])) : all
      }
      if (owner && Object.hasOwn(spaces, owner) && Object.hasOwn(spaces[owner], key))
        return spaces[owner][key](...args())
      const target = value(f.object, scope)
      if (target == null && (f.optional || e.optional)) return undefined
      if (is<Outside>(target, 'outside')) return hook(key, args())
      if (Array.isArray(target) && Object.hasOwn(arrays, key)) {
        if (target.length > 5000) stop('A list is too long')
        return arrays[key](target, args(), run)
      }
      if (typeof target === 'string' && Object.hasOwn(strings, key))
        return strings[key](target, args())
      if (typeof target === 'number' && key === 'toFixed')
        return target.toFixed(Math.min(20, Number(args()[0]) || 0))
      if (typeof target === 'number') return words(target)
      return run(member(target, key), args())
    }
    const target = value(f, scope)
    if (is<Outside>(target, 'outside')) return hook(target.outside, args())
    return run(target, args())
  }
  // Helpers from other packages that have a plain meaning.
  function hook(name: string, args: unknown[]): unknown {
    if (/^(memo|forwardRef|useCallback)$/.test(name)) return args[0]
    if (name === 'useMemo') return run(args[0], [])
    if (name === 'useState')
      return [is(args[0], 'closure') ? run(args[0], []) : args[0], { native: () => undefined }]
    if (name === 'useRef') return { current: args[0] }
    if (/^(cn|clsx|cx|classNames|twMerge|twJoin|classnames|default)$/.test(name)) return joined(args)
    if (/^use/.test(name)) return undefined
    return stop(name + ' is not part of this code')
  }
  const list = (nodes: (Node | null)[], scope: Scope) =>
    nodes.flatMap((n) => {
      if (n?.type !== 'SpreadElement') return [n ? value(n, scope) : undefined]
      const v = value(n.argument, scope)
      return Array.isArray(v) ? v : []
    })
  function value(e: Node, scope: Scope): unknown {
    if (++steps > 400000) stop('This code is too long')
    switch (e.type) {
      case 'StringLiteral':
      case 'NumericLiteral':
      case 'BooleanLiteral':
        return e.value
      case 'NullLiteral':
        return null
      case 'TemplateLiteral': {
        let text = ''
        e.quasis.forEach((q: Node, k: number) => {
          text += q.value.cooked ?? q.value.raw
          if (e.expressions[k]) text += words(value(e.expressions[k], scope))
        })
        return text.length > 2000000 ? stop('A text is too long') : text
      }
      case 'Identifier': {
        const at = find(e.name, scope)
        if (at) return at.vars.get(e.name)
        if (Object.hasOwn(known, e.name)) return known[e.name]
        if (/^(cn|clsx|cx|classNames|twMerge|memo|forwardRef|use[A-Z]\w*)$/.test(e.name))
          return { outside: e.name, from: '' } satisfies Outside
        return stop(e.name + ' is not part of this code')
      }
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'TSTypeAssertion':
        return value(e.expression, scope)
      case 'ArrayExpression':
        return list(e.elements, scope)
      case 'ObjectExpression': {
        const made: [string, unknown][] = []
        for (const p of e.properties)
          if (p.type === 'SpreadElement')
            made.push(...Object.entries(value(p.argument, scope) ?? {}))
          else if (p.type === 'ObjectMethod')
            made.push([keyOf(p, scope), closure(p, scope)])
          else made.push([keyOf(p, scope), value(p.value, scope)])
        return Object.fromEntries(made)
      }
      case 'MemberExpression':
      case 'OptionalMemberExpression': {
        const v = value(e.object, scope)
        const key = e.computed ? (value(e.property, scope) as string) : e.property.name
        if (is<Outside>(v, 'outside')) return { outside: key, from: v.from } satisfies Outside
        return member(v, key)
      }
      case 'CallExpression':
      case 'OptionalCallExpression':
        return call(e, scope)
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        return closure(e, scope, e.id?.name)
      case 'ConditionalExpression':
        return value(value(e.test, scope) ? e.consequent : e.alternate, scope)
      case 'LogicalExpression': {
        const left = value(e.left, scope)
        const enough =
          e.operator === '&&' ? !left : e.operator === '||' ? !!left : left != null
        return enough ? left : value(e.right, scope)
      }
      case 'UnaryExpression': {
        const v = value(e.argument, scope)
        if (e.operator === '!') return !v
        if (e.operator === '-') return -Number(v)
        if (e.operator === '+') return Number(v)
        if (e.operator === 'typeof') return typeof v
        return undefined
      }
      case 'BinaryExpression': {
        const a = value(e.left, scope) as number,
          b = value(e.right, scope) as number
        switch (e.operator) {
          case '+':
            return typeof a === 'number' && typeof b === 'number' ? a + b : words(a) + words(b)
          case '-':
            return a - b
          case '*':
            return a * b
          case '/':
            return a / b
          case '%':
            return a % b
          case '===':
          case '==':
            return a === b
          case '!==':
          case '!=':
            return a !== b
          case '<':
            return a < b
          case '>':
            return a > b
          case '<=':
            return a <= b
          case '>=':
            return a >= b
        }
        return stop('This sum is unknown')
      }
      case 'JSXText':
        return lines(e.value)
      case 'JSXExpressionContainer':
        return e.expression.type === 'JSXEmptyExpression' ? null : value(e.expression, scope)
      case 'JSXFragment':
        return kids(e.children, scope)
      case 'JSXElement':
        return element(e, scope)
    }
    return stop('This part of the code is unknown')
  }
  // React drops line breaks and the spaces around them.
  const lines = (text: string) =>
    text
      .split(/\r?\n/)
      .map((l, k, all) =>
        (k ? l.replace(/^[ \t]+/, '') : l).replace(k < all.length - 1 ? /[ \t]+$/ : /$^/, ''),
      )
      .filter(Boolean)
      .join(' ')
  const plainAttributes = (props: Record<string, unknown>) => {
    const attrs: Record<string, string> = {}
    for (const [k, v] of Object.entries(props)) {
      if (k === 'children' || v == null || v === false) continue
      if (k === 'style' && typeof v === 'object') attrs.style = styleText(v)
      else if (typeof v !== 'object') attrs[attributeName(k)] = v === true ? '' : words(v)
    }
    return attrs
  }
  let made = 0
  const kids = (nodes: Node[], scope: Scope) => {
    const out: (Markup | string)[] = []
    const add = (v: unknown) => {
      if (v == null || typeof v === 'boolean' || v === '') return
      if (Array.isArray(v)) return v.forEach(add)
      if (isMarkup(v)) return void out.push(v)
      if (typeof v === 'object') return
      const text = words(v)
      // Neighbouring texts are one text on the page.
      if (typeof out.at(-1) === 'string') out.push(out.pop() + text)
      else out.push(text)
    }
    nodes.forEach((n) => add(value(n, scope)))
    return out
  }
  function element(e: Node, scope: Scope): unknown {
    if (++made > 6000) stop('This code has too many elements')
    const props: Record<string, unknown> = Object.create(null)
    for (const a of e.openingElement.attributes)
      if (a.type === 'JSXSpreadAttribute') Object.assign(props, value(a.argument, scope))
      else {
        const key = a.name.type === 'JSXNamespacedName' ? a.name.namespace.name + ':' + a.name.name.name : a.name.name
        // Handlers do nothing on a canvas.
        if (/^on[A-Z]|^(ref|key)$/.test(key)) continue
        props[key] = a.value ? value(a.value, scope) : true
      }
    const inside = kids(e.children, scope)
    if (inside.length || !('children' in props))
      props.children = inside.length === 1 ? inside[0] : inside
    const name = e.openingElement.name
    const label = name.type === 'JSXMemberExpression' ? name.property.name : name.name
    const own = name.type === 'JSXMemberExpression' || /^[A-Z]/.test(label)
    if (!own) {
      const attrs = plainAttributes(props)
      const all: (Markup | string)[] = []
      const add = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(add)
        else if (isMarkup(v)) all.push(v)
        else if (typeof v === 'string' || typeof v === 'number') all.push(words(v))
      }
      add(props.children)
      const raw = props.dangerouslySetInnerHTML
      if (label === 'style' && is<{ __html: string }>(raw, '__html')) all.push(words(raw.__html))
      return { tag: label, attrs, children: all } satisfies Markup
    }
    const component =
      name.type === 'JSXMemberExpression'
        ? value({ type: 'MemberExpression', object: { type: 'Identifier', name: name.object.name }, property: { name: label } }, scope)
        : find(label, scope)?.vars.get(label)
    if (is<Outside>(component, 'outside') || component === undefined)
      // Its code is somewhere else. What it wraps can still be read.
      return /^[a-z]/.test(label)
        ? // Elements such as motion.div only move.
          ({ tag: label, attrs: plainAttributes(props), children: inside } satisfies Markup)
        : ({
            tag: 'x-missing',
            attrs: plainAttributes(props),
            children: inside,
            // Lists can hand a component around under another name.
            name: component?.outside ?? label,
            ...(component ? { from: component.from } : {}),
          } satisfies Markup)
    const result = run(component, [props])
    if (isMarkup(result) && !result.name) return { ...result, name: label }
    return result
  }

  for (const s of body) declare(s.declaration && s.type.startsWith('Export') ? s.declaration : s, top)
  let page: unknown
  const loose: unknown[] = []
  for (const s of body) {
    const inner: Node | undefined = s.type.startsWith('Export') ? s.declaration : s
    if (!inner) continue
    if (s.type === 'ExportDefaultDeclaration')
      page = /Function/.test(inner.type) ? closure(inner, top, inner.id?.name) : value(inner, top)
    else if (inner.type === 'ExpressionStatement') {
      if (/^JSX/.test(inner.expression.type)) loose.push(value(inner.expression, top))
    } else if (inner.type === 'VariableDeclaration')
      for (const d of inner.declarations) {
        // Settings for other tools can fail to load without harm.
        try {
          block([{ type: 'VariableDeclaration', declarations: [d] }], top)
        } catch (error) {
          if (!(error instanceof Unreadable)) throw error
        }
      }
  }
  if (page === undefined && !loose.length)
    page = [...top.vars].filter(([k, v]) => /^[A-Z]/.test(k) && is(v, 'closure')).at(-1)?.[1]
  const out: (Markup | string)[] = []
  const add = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(add)
    else if (isMarkup(v)) out.push(v)
    else if (typeof v === 'string' && v.trim()) out.push(v)
  }
  const drawn = is<Closure>(page, 'closure') ? run(page, [Object.create(null)]) : page
  add(drawn)
  loose.forEach(add)
  const outer = out.filter((v): v is Markup => typeof v !== 'string' && !/^(link|style|title|meta)$/.test(v.tag))
  if (outer.length === 1 && !outer[0].name && is<Closure>(page, 'closure')) outer[0].name = page.name
  return out
}
