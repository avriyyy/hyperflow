import { newId, type Edit } from '../../work/model'
import { Button, Color, Num, Section, Select, Switch, Text, toast } from '../../work/parts'
import { contains, periods, rect, ruleOps, schema, styleOf, thresholdKinds, type Grid, type Rule } from './grid'
import { Styles } from './paste'

const names: Partial<Record<Rule['op'], string>> = {
  colorScale: 'Color scale', dataBar: 'Data bar', top: 'Top or bottom', duplicates: 'Duplicate values',
  unique: 'Unique values', contains: 'Text contains', date: 'Date occurs', greaterThan: 'Greater than',
  lessThan: 'Less than', equal: 'Equal to', notEqual: 'Not equal to', between: 'Between',
  greaterThanOrEqual: 'At least', lessThanOrEqual: 'At most',
}
const basicScale: NonNullable<Rule['stops']> = [{ type: 'min', color: '#f8696b' }, { type: 'max', color: '#63be7b' }]
const basicBar: NonNullable<Rule['bar']> = { min: { type: 'min' }, max: { type: 'max' }, color: '#638ec6' }
type Threshold = typeof basicBar.min
const options = (values: readonly string[]) => values.map((value) => ({ label: value.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase()), value }))
const numeric = (v: string) => v.trim() && Number.isFinite(+v) ? +v : v

function Limit({ label, value, set }: { label: string; value: Threshold; set: (v: Threshold) => void }) {
  return <>
    <Select label={label} options={options(thresholdKinds)} value={value.type}
      set={(type) => set({ ...value, type: type as Threshold['type'] })} />
    {value.type !== 'min' && value.type !== 'max' && <Text label="Threshold value" value={String(value.value ?? '')}
      set={(v) => set({ ...value, value: value.type === 'formula' ? v : Number(v) })} />}
  </>
}

export function ConditionalRules({ g, selection, run }: { g: Grid; selection: string; run: (edits: Edit[], label: string) => void }) {
  const a = rect(selection)
  const rules = g.rules.filter((t) => t.kind === 'format' && contains(rect(t.range), a.r, a.c))
  function change(rule: Rule, data: Partial<Rule>) {
    const { id: _id, type: _type, in: _in, at: _at, ...fields } = { ...rule, ...data }
    if (!schema.rule.safeParse(fields).success) return toast.show('Check the conditional format value.')
    run([{ id: rule.id, set: data }], 'Changed conditional format')
  }
  function add() {
    const palette = new Styles(g),
      s = palette.add({ fill: '#dcf5ea', color: '#175744' })
    run([...palette.edits, { id: newId(), data: { type: 'rule', at: 'a0', in: g.page.id, kind: 'format', range: selection, op: 'greaterThan', value: 0, s } }],
      'Added conditional format')
  }
  return <Section title="Conditional formats" fold="shut">
    {rules.map((t) => {
      const set = (p: Partial<Rule>) => change(t, p),
        stops = t.stops ?? basicScale,
        bar = t.bar ?? basicBar,
        visual = t.op === 'dataBar' || t.op === 'colorScale',
        style = styleOf(g.items, t.s)
      return <div key={t.id}>
        <Text label="Applies to" value={t.range} set={(v) => set({ range: v.toUpperCase() })} />
        <Select label="Rule" options={ruleOps.filter((op) => names[op]).map((op) => ({ value: op, label: names[op]! }))}
          value={t.op} set={(op) => set({
            op: op as Rule['op'],
            ...(op === 'colorScale' && { stops }),
            ...(op === 'dataBar' && { bar }),
          })} />
        {t.op === 'colorScale' && <>
          {stops.map((stop, i) => {
            const update = (data: Partial<typeof stop>) => set({ stops: stops.map((s, j) => i === j ? { ...s, ...data } : s) })
            return <div key={i}>
              <Color label={'Color ' + (i + 1)} value={stop.color} set={(color) => update({ color })} />
              <Limit label={'Threshold ' + (i + 1)} value={stop} set={update} />
            </div>
          })}
          <Switch label="Middle color" on={stops.length === 3} set={(v) => set({ stops: v
            ? [stops[0], { type: 'percentile', value: 50, color: '#ffeb84' }, stops.at(-1)!]
            : [stops[0], stops.at(-1)!] })} />
        </>}
        {t.op === 'dataBar' && <>
          <Color label="Bar color" value={bar.color} set={(color) => set({ bar: { ...bar, color } })} />
          <Color label="Negative bar color" value={bar.negativeColor} set={(negativeColor) => set({ bar: { ...bar, negativeColor } })}
            clear={() => set({ bar: { ...bar, negativeColor: undefined } })} />
          {(['min', 'max'] as const).map((k) => <Limit key={k} label={k === 'min' ? 'Minimum' : 'Maximum'} value={bar[k]}
            set={(value) => set({ bar: { ...bar, [k]: value } })} />)}
          <Switch label="Show value" on={bar.showValue !== false} set={(showValue) => set({ bar: { ...bar, showValue } })} />
        </>}
        {t.op === 'top' && <>
          <Num label={t.percent ? 'Percent' : 'Count'} value={t.rank ?? 10} min={1} max={t.percent ? 100 : 1000} set={(rank) => set({ rank })} />
          <Switch label="Bottom values" on={!!t.bottom} set={(bottom) => set({ bottom })} />
          <Switch label="Use percent" on={!!t.percent} set={(percent) => set({ percent })} />
        </>}
        {t.op === 'date' && <Select label="Date" options={options(periods)} value={t.period ?? 'today'}
          set={(period) => set({ period: period as Rule['period'] })} />}
        {!visual && !['top', 'duplicates', 'unique', 'date'].includes(t.op) && <Text
          label={t.op === 'contains' ? 'Text' : 'Value'} value={String(t.value ?? '')}
          set={(v) => set({ value: t.op === 'contains' ? v : numeric(v) })} />}
        {t.op === 'between' && <Text label="End value" value={String(t.end ?? '')} set={(v) => set({ end: numeric(v) })} />}
        {!visual && <Color label="Highlight" value={style.fill} set={(fill) => {
          const palette = new Styles(g),
            s = palette.add({ ...style, fill })
          run([...palette.edits, { id: t.id, set: { s } }], 'Changed conditional format color')
        }} />}
        <Button onClick={() => run([{ id: t.id, drop: true }], 'Deleted conditional format')}>Delete rule</Button>
      </div>
    })}
    <Button onClick={add}>Add rule</Button>
  </Section>
}
