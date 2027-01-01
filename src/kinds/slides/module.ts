import type { Module } from '../module'

export default {
  title: 'Slides',
  hint: 'Decks for PowerPoint',
  top: 'slide',
  here: 'This slide',
  mood: 'draw',
  opens: ['pptx'],
  firsts: ['Make a deck from a file I add', 'Turn my notes into slides', 'Outline a talk of ten minutes'],
  ideas: ['Cut every slide to one message', 'Add speaker notes', 'Make a slide that sums it up'],
  editor: () => import('./editor'),
  files: () => import('./files'),
} satisfies Module
