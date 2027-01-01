import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

// What the whole file shares, such as its tokens and components, lies in the same card
// as the layers. Escape goes back to those.
export function Dock({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  return (
    <div
      className="w-dock"
      role="tabpanel"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) close()
        // Keys pressed here are not for the canvas.
        e.stopPropagation()
        e.nativeEvent.stopPropagation()
      }}
    >
      {children}
    </div>
  )
}
// A small window next to the row it belongs to.
export function Beside({ at, label, close, children }: { at: DOMRect; label: string; close(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [first] = useState(at)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showPopover()
    const place = () => {
      const { width, height } = el.getBoundingClientRect()
      // Beside the card at the left, or below the row when there is no room.
      const left = first.right + 16,
        fits = left + width + 8 <= innerWidth
      el.style.left = (fits ? left : Math.max(8, Math.min(innerWidth - width - 8, first.left))) + 'px'
      el.style.top = Math.max(8, Math.min(fits ? first.top - 8 : first.bottom + 6, innerHeight - height - 8)) + 'px'
    }
    place()
    const seen = new ResizeObserver(place)
    seen.observe(el)
    const away = (e: Event) => {
      const t = e.target as Element
      if (!el.contains(t) && !t.closest?.('.w-menu,dialog,.font-menu')) close()
    }
    // Also when nothing in it has the focus.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.w-menu,dialog[open]')) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    document.addEventListener('keydown', key, true)
    const timer = setTimeout(() => document.addEventListener('pointerdown', away, true))
    return () => {
      seen.disconnect()
      clearTimeout(timer)
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [])
  return (
    <div ref={ref} popover="manual" role="dialog" aria-label={label} className="w-beside">
      {children}
    </div>
  )
}
