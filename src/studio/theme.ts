import { api } from './client'

export type Theme = 'Light' | 'Dark' | 'System'
export const themeNow = () => localStorage.getItem('studio-theme') as Theme | null
export function wear(value: Theme) {
  localStorage.setItem('studio-theme', value)
  document.documentElement.dataset.studioTheme =
    value === 'Dark' || (value === 'System' && matchMedia('(prefers-color-scheme:dark)').matches) ? 'Dark' : 'Light'
}
export async function chooseTheme(value: Theme) {
  await api('theme', { value })
  wear(value)
}
