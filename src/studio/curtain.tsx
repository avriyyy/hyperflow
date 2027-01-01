import { useEffect, useState } from 'react'

// The desktop app opens with its logo, which draws itself on a page of its own while the engine
// starts: desktop/window. This one shows it at the same place until there is something to see. Then
// it moves to the corner where the logo always is, and the workspace comes up behind it.
// `head` runs before anything is painted. Only the first page of a window begins like this.
export const head = `{const d=document.documentElement;if('__TAURI_INTERNALS__' in window){let t;try{t=localStorage.getItem('studio-theme');if(!sessionStorage.opened)d.dataset.opening='';sessionStorage.opened=1}catch{}d.dataset.studioTheme=t==='Dark'||t==='System'&&matchMedia('(prefers-color-scheme:dark)').matches?'Dark':'Light'}}`

let up: () => void = () => {}
export function Curtain() {
  const [on, set] = useState(true)
  useEffect(() => {
    const root = document.documentElement
    if (root.dataset.opening !== '') return set(false)
    up = () => {
      up = () => {}
      clearTimeout(late)
      const logo = document.querySelector<SVGElement>('.curtain svg')!,
        from = logo.getBoundingClientRect(),
        to = document.querySelector('.w-space .hf-mark')?.getBoundingClientRect()
      if (to?.width && to.left >= 0) {
        // The mark in the corner is cut from the same square drawing.
        logo.style.setProperty('--to', `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${(to.height * 1.0435) / from.height})`)
        logo.dataset.home = ''
      }
      root.dataset.opening = 'up'
      setTimeout(() => {
        delete root.dataset.opening
        set(false)
      }, 720)
    }
    // Something is wrong or very slow. What the page says about it must be seen.
    const late = setTimeout(() => up(), 6000)
    return () => clearTimeout(late)
  }, [])
  return on ? (
    <div className="curtain" aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <path d="M9.89 42.3V32.89A8.88 8.88 0 0 1 18.77 24H29.23A8.88 8.88 0 0 0 38.11 15.11V5.7" />
        <path d="M9.89 12.24V5.7" />
        <path d="M38.11 35.76V42.3" />
      </svg>
    </div>
  ) : null
}
// Stands beside whatever is worth seeing.
export function Ready() {
  useEffect(() => {
    // Two frames, so it has been painted once and moves without a stutter.
    requestAnimationFrame(() => requestAnimationFrame(() => up()))
  }, [])
  return null
}
