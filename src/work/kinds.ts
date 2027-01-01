import { Clapperboard, Cpu, FileText, PenTool, Presentation, Table2, Workflow, type LucideIcon } from 'lucide-react'
import { lazy } from 'react'
import { modules } from '../kinds/modules'
import type { FileKind, WorkKind } from './model'

const icons: Record<FileKind, LucideIcon> = { design: PenTool, slides: Presentation, doc: FileText, sheet: Table2, diagram: Workflow, motion: Clapperboard, circuit: Cpu }
// What the lists show. The editors themselves load when a file is opened.
export const kindList = (Object.keys(modules) as FileKind[]).map((kind) => ({ kind, title: modules[kind].title, hint: modules[kind].hint, icon: icons[kind], beta: kind === 'circuit' }))
export const about = (kind?: FileKind) => kindList.find((k) => k.kind === (kind ?? 'design'))!
export const editors = {
  slides: lazy(modules.slides.editor),
  doc: lazy(modules.doc.editor),
  sheet: lazy(modules.sheet.editor),
  diagram: lazy(modules.diagram.editor),
  motion: lazy(modules.motion.editor),
  circuit: lazy(modules.circuit.editor),
} satisfies Record<WorkKind, unknown>
export const urlOf = (file: { id: string; kind?: FileKind }, part?: string) =>
  file.kind && file.kind !== 'design' ? '/app/file/' + file.id + (part ? '/' + part : '') : '/app/projects/' + file.id + '/canvas'
