import type { FileKind } from '../work/model'
import type { Module } from './module'
import design from './design/module'
import slides from './slides/module'
import doc from './doc/module'
import sheet from './sheet/module'
import diagram from './diagram/module'
import motion from './motion/module'
import circuit from './circuit/module'

// Every kind of file, in the order the lists show them.
export const modules = { design, slides, doc, sheet, diagram, motion, circuit } satisfies Record<FileKind, Module>
export const moduleOf = (kind: FileKind): Module => modules[kind]
