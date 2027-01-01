import type { Module } from '../module'

export default {
  title: 'Sheet',
  hint: 'Tables, formulas and charts for Excel',
  top: 'sheet',
  refs: ['s', 'style'],
  here: 'This sheet',
  mood: 'calculate',
  opens: ['xlsx', 'csv', 'tsv'],
  firsts: ['Plan my budget for this month', 'Put a file I add into a table', 'Make a schedule for my team'],
  ideas: ['Check the formulas for mistakes', 'Sum this up per month with a chart', 'Clean up names and dates'],
  editor: () => import('./editor'),
  files: () => import('./files'),
} satisfies Module
