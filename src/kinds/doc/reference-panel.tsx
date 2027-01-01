import { useState } from 'react'
import { Button, Dialog, Select } from '../../work/parts'
import type { CrossReference } from './data'
import type { Prose } from './prose'
import { targetText } from './structure'

export function ReferencePanel({ engine: e, close }: { engine: Prose; close(): void }) {
  const [id, setId] = useState(''), [format, setFormat] = useState<NonNullable<CrossReference['format']>>('label')
  const options = [...e.layout.structure.targets].map(([id, target]) => ({
    value: id,
    label: targetText(target) || (target.kind === 'image' ? 'Uncaptioned figure' : 'Uncaptioned ' + target.kind),
    group: target.kind === 'heading' ? 'Headings' : target.kind === 'image' ? 'Figures' : target.kind === 'table' ? 'Tables' : 'Equations',
  }))
  return (
    <Dialog title="Insert cross-reference" close={close}>
      <div className="doc-source-form">
        <Select label="Target" value={id} options={options} search="Find a heading or caption" set={setId} />
        <Select label="Show" value={format} options={[
          { value: 'label', label: 'Number or label' }, { value: 'title', label: 'Title' }, { value: 'page', label: 'Page number' },
        ]} set={(v) => setFormat(v as typeof format)} />
        {id && <output>{e.layout.referenceText({ id, format })}</output>}
        <Button className="w-main" disabled={!id} onClick={() => { close(); e.crossReference({ id, format }) }}>Insert cross-reference</Button>
      </div>
    </Dialog>
  )
}
