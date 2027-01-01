import type { Module } from '../module'

export default {
  title: 'Circuit',
  hint: 'Boards, sensors and their firmware',
  refs: ['on', 'for', 'a', 'b'],
  mood: 'draw',
  firsts: ['Blink an LED with an Arduino Uno', 'Measure temperature with an ESP32', 'Switch a fan when it gets warm'],
  ideas: ['Check my wiring', 'Write the firmware for this', 'Add a screen that shows the readings'],
  opens: [],
  files: () => import('./files'),
  editor: () => import('./editor'),
} satisfies Module
