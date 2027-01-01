import { useEffect, type RefObject } from 'react'
import marks from './films.json'

// A film never changes at its address, so a browser fetches it only once.
export const film = (name: string, folder = 'films') => {
  const v = '?v=' + (marks as Record<string, string>)[name]
  return { src: `/${folder}/${name}.mp4${v}`, poster: `/${folder}/${name}.webp${v}` }
}

const calm = '(prefers-reduced-motion: reduce)'

// A page is there long before its scripts are. This one is part of the page and
// starts the film next to it at once. `pick` chooses among several.
export const soon = (pick = 'l[0]') => ({
  hidden: true,
  dangerouslySetInnerHTML: {
    __html: `<script>(l=>{const v=${pick},at=v.getBoundingClientRect();if(matchMedia('${calm}').matches||at.top>innerHeight*2)return;v.preload='auto';v.muted=true;if(at.top>innerHeight*.8)return;v.addEventListener('playing',()=>v.toggleAttribute('data-on',true),{once:true});v.play().catch(()=>{})})(document.currentScript.parentNode.parentNode.querySelectorAll('video'))</script>`,
  },
})

// A film that works like a moving picture: it plays without sound while it is
// in view, starts over by itself, and stays still for those who asked for that.
// Among several at the same place only the one that is `on` plays, from its beginning.
export function useMoving(video: RefObject<HTMLVideoElement | null>, on = true) {
  useEffect(() => {
    const v = video.current
    if (!v || !on) return
    v.currentTime = 0
    // Set here too, because a page from the server does not carry it over.
    v.muted = true
    const still = matchMedia(calm)
    let seen = false
    const play = () => {
      if (seen && !still.matches) v.play().catch(() => {})
      else v.pause()
    }
    const watch = new IntersectionObserver(
      ([e]) => {
        seen = e.isIntersecting
        play()
      },
      { threshold: 0.25 },
    )
    // It is fetched a little before it is needed.
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || still.matches) return
        v.preload = 'auto'
        near.disconnect()
      },
      { rootMargin: '100%' },
    )
    watch.observe(v)
    near.observe(v)
    still.addEventListener('change', play)
    return () => {
      watch.disconnect()
      near.disconnect()
      still.removeEventListener('change', play)
      v.pause()
    }
  }, [video, on])
}
