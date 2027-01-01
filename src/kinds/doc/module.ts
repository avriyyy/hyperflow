import type { Module } from '../module'

export default {
  title: 'Document',
  hint: 'Pages for Word and Markdown',
  refs: ['id'],
  here: 'This page',
  mood: 'type',
  opens: ['docx', 'pdf', 'md', 'txt'],
  firsts: ['Write a report from a file I add', 'Use the format of another document', 'Write a letter with me'],
  ideas: ['Make this shorter without losing facts', 'Copy the format of another document', 'Add a table of contents'],
  editor: () => import('./editor'),
  files: () => import('./files'),
} satisfies Module
