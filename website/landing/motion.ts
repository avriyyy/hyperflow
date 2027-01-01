import { useEffect, useLayoutEffect, type RefObject } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

export const useBrowserLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect
export { gsap, ScrollTrigger }
// Same curve as the rest of the app, see motion.css.
export const ease = 'power4.out'

// The page is complete without any of this: a scene only starts once the
// script runs and the visitor has not asked for less motion.
export function useScene(build: (mm: { wide: boolean }) => void | (() => void)) {
  useBrowserLayout(() => {
    gsap.registerPlugin(ScrollTrigger)
    const mm = gsap.matchMedia()
    mm.add({ wide: '(min-width: 860px)', moves: '(prefers-reduced-motion: no-preference)' }, (c) => {
      const { wide, moves } = c.conditions as { wide: boolean; moves: boolean }
      if (moves) return build({ wide }) ?? undefined
    })
    return () => mm.revert()
    // A scene is built once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
// Everything below the first screen comes in once, part by part.
export function useArrivals(page: RefObject<HTMLElement | null>) {
  useScene(() => {
    const parts = [...page.current!.querySelectorAll('[data-in]')].filter((e) => e.getBoundingClientRect().top > innerHeight)
    gsap.set(parts, { y: 28, opacity: 0 })
    // Watched by the browser, so it does not matter how the page grows.
    const look = new IntersectionObserver(
      (list) => {
        const now = list.filter((e) => e.isIntersecting || e.boundingClientRect.top < 0).map((e) => e.target)
        now.forEach((e) => look.unobserve(e))
        if (now.length) gsap.to(now, { y: 0, opacity: 1, duration: 0.7, ease, stagger: 0.08, clearProps: 'transform,opacity' })
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    parts.forEach((e) => look.observe(e))
    return () => look.disconnect()
  })
}
