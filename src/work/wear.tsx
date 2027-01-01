import { useContext, useState } from 'react'
import { api, loadAccount, message } from '../studio/client'
import { plain, stamp } from './brand'
import type { WorkFile } from './file'
import type { Brand } from './kind'
import { Files } from './part-picker'
import { Button, toast } from './parts'

// Stands under the properties while the file has another look than its project.
export function Wear({ file, brand }: { file: WorkFile; brand?: Brand }) {
  const self = useContext(Files)?.projects.find((p) => p.id === file.id)
  const [busy, wait] = useState(false)
  if (!self || !brand || plain(brand, file.about.kind) || file.about.kind === 'motion' || self.brand === stamp(brand, file.about.kind)) return null
  async function use() {
    wait(true)
    try {
      await file.flush()
      await api('brand/use', { project: file.id })
      await loadAccount()
    } catch (e) {
      toast.show(message(e))
    }
    wait(false)
  }
  return (
    <footer className="w-wear">
      <span aria-hidden="true">
        {brand.colors.slice(0, 4).map((c, i) => (
          <i key={i} style={{ background: c.value }} />
        ))}
      </span>
      <p>{self.brand ? 'The style of ' + self.folder + ' changed.' : self.folder + ' has its own style.'}</p>
      <Button disabled={busy} onClick={() => void use()}>
        {busy ? 'Working…' : self.brand ? 'Update' : 'Use it'}
      </Button>
    </footer>
  )
}
