// Writes exact Tailwind values as the names of the default scale, such as
// gap-2 for gap-[8px]. Only names that mean the same in Tailwind 3 and 4.
const steps = new Set([
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24,
  28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96,
])
const spaced =
  /^(left|top|w|h|min-w|min-h|max-w|max-h|mx|my|px|py|pt|pr|pb|pl|gap-x|gap-y)-\[(-?[\d.]+)px\]$/
const scales: Record<string, Record<string, string>> = {
  'text-[length:': {
    '12px': 'text-xs',
    '14px': 'text-sm',
    '16px': 'text-base',
    '18px': 'text-lg',
    '20px': 'text-xl',
    '24px': 'text-2xl',
    '30px': 'text-3xl',
    '36px': 'text-4xl',
    '48px': 'text-5xl',
    '60px': 'text-6xl',
    '72px': 'text-7xl',
    '96px': 'text-8xl',
    '128px': 'text-9xl',
  },
  'font-[': {
    100: 'font-thin',
    200: 'font-extralight',
    300: 'font-light',
    400: 'font-normal',
    500: 'font-medium',
    600: 'font-semibold',
    700: 'font-bold',
    800: 'font-extrabold',
    900: 'font-black',
  },
  'leading-[': {
    1: 'leading-none',
    1.25: 'leading-tight',
    1.375: 'leading-snug',
    1.5: 'leading-normal',
    1.625: 'leading-relaxed',
    2: 'leading-loose',
  },
  'rounded-[': {
    '6px': 'rounded-md',
    '8px': 'rounded-lg',
    '12px': 'rounded-xl',
    '16px': 'rounded-2xl',
    '24px': 'rounded-3xl',
    '9999px': 'rounded-full',
  },
  'blur-[': { '12px': 'blur-md', '16px': 'blur-lg', '24px': 'blur-xl' },
  'backdrop-blur-[': {
    '12px': 'backdrop-blur-md',
    '16px': 'backdrop-blur-lg',
    '24px': 'backdrop-blur-xl',
  },
  'bg-[': { '#ffffff': 'bg-white', '#000000': 'bg-black' },
  'text-[color:': { '#ffffff': 'text-white', '#000000': 'text-black' },
}
const short = (name: string) => {
  const space = spaced.exec(name)
  if (space) {
    const [, prefix, size] = space
    const step = Math.abs(Number(size)) / 4
    return steps.has(step)
      ? (Number(size) < 0 ? '-' : '') + prefix + '-' + step
      : name
  }
  const arbitrary = /^([a-z-]+-\[(?:length:|color:)?)(.+)\]$/.exec(name)
  if (!arbitrary) return name
  const [, start, value] = arbitrary
  const named = scales[start]?.[value.toLowerCase()]
  if (named) return named
  if (
    (start === 'text-[color:' && value.startsWith('#')) ||
    (start === 'text-[length:' && /^[\d.]+px$/.test(value))
  )
    return 'text-[' + value + ']'
  if (start === 'opacity-[') {
    const percent = Math.round(Number(value) * 1000) / 10
    if (percent % 5 === 0) return 'opacity-' + percent
  }
  if (/^[wh]-\[$/.test(start) && value === '100%') return start[0] + '-full'
  return name
}
const pairs = [
  ['w-', 'h-', 'size-'],
  ['px-', 'py-', 'p-'],
  ['gap-x-', 'gap-y-', 'gap-'],
]
export function tidy(className: string) {
  const list = className.split(' ').filter(Boolean).map(short)
  // Two equal sides are one class, at the place of the first.
  for (const [a, b, both] of pairs) {
    const first = list.findIndex((v) => v.startsWith(a))
    const second =
      first < 0 ? -1 : list.indexOf(b + list[first].slice(a.length))
    if (second < 0) continue
    list[Math.min(first, second)] = both + list[first].slice(a.length)
    list.splice(Math.max(first, second), 1)
  }
  return list.join(' ')
}
