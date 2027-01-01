import type { Module } from '../module'

export default {
  title: 'Motion',
  hint: 'Animation in code, saved as video',
  top: 'scene',
  refs: ['media', 'scene', 'layer', 'lut'],
  here: 'This scene',
  mood: 'cut',
  opens: ['zip'],
  firsts: ['Make a short intro with my logo', 'Turn my slides into a video', 'Count down to a launch'],
  ideas: ['Make the title come in word by word', 'Add captions', 'Make a version for a phone'],
  editor: () => import('./editor'),
  files: () => import('./files'),
} satisfies Module
