import { attr, every, kid, kids, type Element } from '../../work/xml'
import type { Item } from '../../work/model'
import { direction, directions, duration, entrance, exit, maxCueTime, steps, timeline } from './animation'
import type { Box } from './layout'
import type { Animation } from './schema'

const preset = {
  appear: 1, fade: 10, 'fly in': 2, zoom: 23, wipe: 22, pulse: 26, 'fade out': 10, 'fly out': 2,
}
const directionCode = { down: 1, up: 2, left: 4, right: 8 }
const type = { 'on click': 'clickEffect', 'with previous': 'withEffect', 'after previous': 'afterEffect' } as const

export function writeTiming(boxes: Box[], ids: Map<string, number>) {
  const list = steps(boxes).filter((s) => ids.has(s.box.id))
  if (!list.length) return ''
  let id = 2
  const builds = new Map<string, string>(),
    groups = new Map<Animation, number>()
  const conditions = (delay: number | 'indefinite') => '<p:stCondLst><p:cond delay="' + delay + '"/></p:stCondLst>'
  const parallel = (attrs: string, children: string, delay: number | 'indefinite') =>
    '<p:par><p:cTn id="' + ++id + '" ' + attrs + ' fill="hold">' + conditions(delay) +
    '<p:childTnLst>' + children + '</p:childTnLst></p:cTn></p:par>'
  const nodes = timeline(list).map((group, click) => {
    if (!group.length) return ''
    const children = group.map(({ box, animation: a, paragraph, at }) => {
      const spid = ids.get(box.id)!
      let grpId = 0
      if (paragraph !== undefined) {
        if (!groups.has(a)) groups.set(a, groups.size + 1)
        grpId = groups.get(a)!
        const key = spid + ':' + grpId
        builds.set(key, '<p:bldP spid="' + spid + '" grpId="' + grpId + '" build="' + (a.paragraph === 'each' ? 'p' : 'whole') + '" animBg="0"/>')
      }
      const target = '<p:tgtEl><p:spTgt spid="' + spid + '">' + (paragraph === undefined ? '' :
        '<p:txEl><p:pRg st="' + paragraph + '" end="' + paragraph + '"/></p:txEl>') + '</p:spTgt></p:tgtEl>'
      const ms = Math.max(1, duration(a))
      function behavior(time: number, property?: string, reversal = false) {
        return '<p:cBhvr><p:cTn id="' + ++id + '" dur="' + time + '" fill="hold"' + (reversal ? ' autoRev="1"' : '') + '/>' + target +
          (property ? '<p:attrNameLst><p:attrName>' + property + '</p:attrName></p:attrNameLst>' : '') + '</p:cBhvr>'
      }
      const set = (visible: boolean) => '<p:set>' + behavior(1, 'style.visibility') +
        '<p:to><p:strVal val="' + (visible ? 'visible' : 'hidden') + '"/></p:to></p:set>'
      const dir = direction(a),
        flying = a.effect === 'fly in' || a.effect === 'fly out'
      let motion = ''
      if (flying) {
        const same = dir === 'left' || dir === 'right' ? '#ppt_x' : '#ppt_y'
        const far = { left: '0-#ppt_w/2', right: '1+#ppt_w/2', up: '0-#ppt_h/2', down: '1+#ppt_h/2' }[dir]
        const values = exit(a.effect) ? [same, far] : [far, same]
        motion = '<p:anim calcmode="lin" valueType="num">' + behavior(ms, same.slice(1)) + '<p:tavLst>' +
          values.map((v, i) => '<p:tav tm="' + i * 100000 + '"><p:val><p:strVal val="' + v + '"/></p:val></p:tav>').join('') + '</p:tavLst></p:anim>'
      } else if (a.effect === 'zoom' || a.effect === 'pulse') {
        const pulse = a.effect === 'pulse'
        motion = '<p:animScale>' + behavior(pulse ? Math.max(1, Math.round(ms / 2)) : ms, undefined, pulse) +
          '<p:from x="' + (pulse ? 100000 : 10000) + '" y="' + (pulse ? 100000 : 10000) + '"/>' +
          '<p:to x="' + (pulse ? 112000 : 100000) + '" y="' + (pulse ? 112000 : 100000) + '"/></p:animScale>'
      } else if (a.effect !== 'appear') {
        motion = '<p:animEffect transition="' + (exit(a.effect) ? 'out' : 'in') + '" filter="' + (a.effect === 'wipe' ? 'wipe(' + dir + ')' : 'fade') +
          '">' + behavior(ms) + '</p:animEffect>'
      }
      const effects = (entrance(a.effect) ? set(true) : '') + motion +
        (exit(a.effect) ? parallel('dur="1"', set(false), ms) : '')
      return parallel('presetID="' + preset[a.effect] + '" presetClass="' + (entrance(a.effect) ? 'entr' : exit(a.effect) ? 'exit' : 'emph') +
        '" presetSubtype="' + (flying || a.effect === 'wipe' ? directionCode[dir] : 0) + '" grpId="' + grpId +
        '" nodeType="' + type[a.start ?? 'on click'] + '" dur="' + ms + '"', effects, at)
    }).join('')
    return parallel('', children, click ? 'indefinite' : 0)
  }).join('')
  if (!nodes) return ''
  const event = (name: string) => '<p:' + name + 'CondLst><p:cond evt="on' + (name === 'prev' ? 'Prev' : 'Next') +
    '" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:' + name + 'CondLst>'
  return '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
    '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' + nodes +
    '</p:childTnLst></p:cTn>' + event('prev') + event('next') + '</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>' +
    (builds.size ? '<p:bldLst>' + [...builds.values()].join('') + '</p:bldLst>' : '') + '</p:timing>'
}
const ms = (v?: string, limit = 600000) => v && /^\d+$/.test(v) ? Math.min(limit, Number(v)) : undefined
function effectOf(node: Element, kind: string | undefined, notes: Set<string>): Animation['effect'] {
  const id = Number(attr(node, 'presetID')),
    filter = attr(every(node, 'animEffect')[0], 'filter')
  if (kind === 'exit') {
    if (id === 2 || filter?.startsWith('fly')) return 'fly out'
    if (id === 10 || filter === 'fade') return 'fade out'
  } else if (kind === 'emph') {
    if (id === 26 || id === 6) return 'pulse'
  } else {
    if (id === 1 || (!id && every(node, 'set').length && !filter)) return 'appear'
    if (id === 2 || filter?.startsWith('fly')) return 'fly in'
    if (id === 10 || filter === 'fade') return 'fade'
    if ([23, 53].includes(id) || filter?.startsWith('zoom')) return 'zoom'
    if (id === 22 || filter?.startsWith('wipe')) return 'wipe'
  }
  notes.add('An unsupported animation was replaced with a similar effect.')
  return kind === 'exit' ? 'fade out' : kind === 'emph' ? 'pulse' : 'fade'
}
export function readTiming(timing: Element | undefined, shapes: Map<string, Item>, notes: Set<string>) {
  if (!timing) return
  const tree = kid(timing, 'tnLst')
  const nodes = every(tree, 'cTn').filter((e) => attr(e, 'presetClass') || /^(click|after|with)Effect$/.test(attr(e, 'nodeType') ?? ''))
  const builds = new Set(every(kid(timing, 'bldLst'), 'bldP').filter((b) => attr(b, 'build') === 'p').map((b) => attr(b, 'spid') + ':' + attr(b, 'grpId')))
  const found = new Set<string>()
  let previousAt = 0,
    previousDuration = 0
  for (const [order, node] of nodes.slice(0, 8000).entries()) {
    const target = every(node, 'spTgt')[0],
      spid = attr(target, 'spid'),
      shape = spid ? shapes.get(spid) : undefined
    if (!shape) {
      notes.add('An animation without a supported target was omitted.')
      continue
    }
    const effects = (shape.animations as Animation[] | undefined) ?? []
    if (effects.length >= 100) continue
    const kind = attr(node, 'presetClass'),
      effect = effectOf(node, kind, notes),
      condition = kid(node, 'stCondLst', 'cond'),
      nodeType = attr(node, 'nodeType'),
      start = nodeType === 'afterEffect' ? 'after previous' : nodeType === 'withEffect' ? 'with previous' : 'on click'
    const relative = ms(attr(condition, 'delay'), maxCueTime) ?? 0
    const wrapper = node.parentNode?.parentNode?.parentNode
    const group = wrapper?.nodeType === 1 ? wrapper as Element : undefined
    const ourGroup = attr(group, 'fill') === 'hold' && kids(kid(group, 'childTnLst'), 'par').some((p) => kid(p, 'cTn') === node)
    const prior = start === 'on click' ? 0 : previousAt + (start === 'after previous' ? previousDuration : 0)
    const at = ourGroup && relative >= prior ? relative : relative + prior
    const behavior = every(node, 'cBhvr').map((b) => kid(b, 'cTn'))
    const measured = Math.max(0, ...behavior.map((b) => (ms(attr(b, 'dur')) ?? 0) * (attr(b, 'autoRev') === '1' ? 2 : 1)))
    const time = ms(attr(node, 'dur')) ?? (measured || duration({ effect }))
    previousAt = at
    previousDuration = time
    const range = kid(target, 'txEl', 'pRg'),
      p = ms(attr(range, 'st')),
      last = ms(attr(range, 'end')),
      build = spid + ':' + attr(node, 'grpId')
    if (p !== undefined && builds.has(build)) {
      if (found.has(build)) continue
      found.add(build)
    }
    const code = Number(attr(node, 'presetSubtype')),
      dir = directions.find((d) => directionCode[d] === code)
    const animation: Animation = {
      effect, order, start,
      duration: effect === 'appear' && time === 1 ? 0 : Math.min(600000, time),
      delay: Math.min(600000, Math.max(0, at - prior)),
      ...(dir && ['fly in', 'fly out', 'wipe'].includes(effect) ? { direction: dir } : {}),
    }
    if (p !== undefined && p < 8000) {
      animation.paragraph = builds.has(build) ? 'each' : p
      if (last !== undefined && last > p && !builds.has(build)) notes.add('A paragraph range animation was applied to its first paragraph.')
    }
    shape.animations = [...effects, animation]
  }
  if (!nodes.length && tree) notes.add('An unsupported animation sequence was omitted.')
}
