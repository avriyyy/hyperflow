import { toast } from '../../work/parts'

export function pickFile(accept: string, save: (f: File) => Promise<void>) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.onchange = () => {
    const f = input.files?.[0]
    if (f) void save(f).catch((e) => toast.show(e instanceof Error ? e.message : String(e)))
  }
  input.click()
}
