import type { Kind } from './kind'
import type { WorkKind } from './model'
import { slides } from '../kinds/slides/model'
import { doc } from '../kinds/doc/model'
import { sheet } from '../kinds/sheet/model'
import { diagram } from '../kinds/diagram/model'
import { motion } from '../kinds/motion/model'
import { circuit } from '../kinds/circuit/model'

export const models: Record<WorkKind, Kind> = { slides, doc, sheet, diagram, motion, circuit }
