export const layouts = [
  'title',
  'section',
  'statement',
  'two columns',
  'picture and text',
  'three points',
  'quote',
  'big number',
  'chart with finding',
  'table',
  'timeline',
  'team',
  'closing',
  'blank',
] as const
export const roles = ['title', 'subtitle', 'heading', 'body', 'number', 'caption', 'picture', 'logo', 'chart', 'table'] as const
export const chartTypes = ['bar', 'column', 'line', 'area', 'pie', 'donut'] as const
export const shapes = ['rect', 'ellipse', 'triangle', 'line', 'arrow', 'star', 'path'] as const
export const presets = { '16:9': [1920, 1080], '4:3': [1440, 1080], vertical: [1080, 1920], square: [1080, 1080] }
