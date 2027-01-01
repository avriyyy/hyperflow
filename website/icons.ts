import { Clapperboard, Cpu, FileText, PenTool, Presentation, Table2, Workflow } from 'lucide-react'
import type { FileKind } from '../src/work/model'

// Keep the public pages independent of the editors and their desktop dependencies.
const icons = { design: PenTool, slides: Presentation, doc: FileText, sheet: Table2, diagram: Workflow, motion: Clapperboard, circuit: Cpu }
export const about = (kind: FileKind) => ({ icon: icons[kind] })
