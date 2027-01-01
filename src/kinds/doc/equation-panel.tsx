import { useEffect, useState } from 'react'
import { Button, Dialog, Row, Select, Switch, Text } from '../../work/parts'
import { latex, type Block } from './data'
import { formulaSvg, loadEquation, type EquationResult } from './equations'
import type { Prose } from './prose'

const pieces = [
  ['Fraction', '\\frac{a}{b}'], ['Square root', '\\sqrt{x}'], ['Power', 'x^{2}'],
  ['Subscript', 'x_{i}'], ['Sum', '\\sum_{i=1}^{n}'], ['Integral', '\\int_{a}^{b}'], ['Greek alpha', '\\alpha'],
] as const

export function EquationPanel({ engine: e, close, block }: {
  engine: Prose; close(): void; block?: Extract<Block, { type: 'equation' }>
}) {
  const [tex, setTex] = useState(block?.latex ?? ''), [display, setDisplay] = useState(true),
    [numbered, setNumbered] = useState(block?.numbered ?? false), [result, setResult] = useState<EquationResult>()
  useEffect(() => {
    let active = true
    setResult(undefined)
    if (!tex.trim()) return
    const parsed = latex.safeParse(tex)
    if (!parsed.success) { setResult({ error: parsed.error.issues[0].message }); return }
    const id = window.setTimeout(() => {
      void loadEquation(parsed.data, display).then((render) => { if (active) setResult(render) })
    }, 100)
    return () => { active = false; window.clearTimeout(id) }
  }, [tex, display])
  const formula = result && 'formula' in result ? result.formula : undefined
  function save() {
    if (!formula) return
    if (block) e.file.edit([{ id: block.id, set: { latex: tex.trim(), numbered } }], 'Edited equation')
    else if (display) e.insert('equation', { latex: tex.trim(), numbered })
    else e.inlineEquation(tex.trim())
    close()
  }
  return (
    <Dialog title={block ? 'Edit equation' : 'Insert equation'} close={close}>
      <div className="doc-source-form">
        {!block && <Select label="Position" options={[{ value: 'block', label: 'On its own line' }, { value: 'inline', label: 'In the paragraph' }]}
          value={display ? 'block' : 'inline'} set={(v) => setDisplay(v === 'block')} />}
        <Text area live label="LaTeX" value={tex} set={setTex} />
        <div className="doc-equation-pieces" aria-label="Common equation pieces">
          {pieces.map(([label, piece]) => <Button className="w-text" key={label} onClick={() => setTex(tex + piece)}>{label}</Button>)}
        </div>
        {formula && <svg className="doc-equation-preview" role="img" aria-label="Equation preview" viewBox={'0 0 ' + formula.w + ' ' + formula.h}
          width={Math.min(350, formula.w / 45)} height={Math.min(140, formula.h / 45)}
          dangerouslySetInnerHTML={{ __html: formulaSvg(formula, 0, 0, 1, 'currentColor') }} />}
        {result && 'error' in result && <p role="alert">{result.error}</p>}
        {display && <Switch label="Number equation" on={numbered} set={setNumbered} />}
        <Row><Button className="w-main" disabled={!formula} onClick={save}>{block ? 'Save equation' : 'Insert equation'}</Button></Row>
      </div>
    </Dialog>
  )
}
