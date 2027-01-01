import type { Module } from '../module'

export default {
  title: 'Diagram',
  hint: 'Flows and maps for draw.io and SVG',
  top: 'page',
  refs: ['id', 'source', 'target', 'edgeParent'],
  here: 'This page',
  mood: 'draw',
  opens: ['drawio', 'xml', 'excalidraw', 'mmd', 'mermaid'],
  firsts: ['Draw how my app works', 'Turn my notes into a flow', 'Draw the tables of a database'],
  ideas: ['Turn my notes into a flow', 'Tidy up the lines', 'Find steps that are missing'],
  editor: () => import('./editor'),
  files: () => import('./files'),
} satisfies Module
