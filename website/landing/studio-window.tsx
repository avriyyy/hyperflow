import { useEffect, useRef } from 'react'
import { film, posterOf, Reels, soon } from '../films'

const wide = '(min-width: 860px)'
// A moment to get the other film ready while the first one plays on.
const ahead = 0.3

// The real app, filmed from a request to a document and slides. The picture is there first,
// and stays for those who do not want things to move. Both films are cut from
// one recording, picture by picture, so a window that is made smaller goes on
// with the same movement.
export function Studio() {
  const large = useRef<HTMLVideoElement>(null),
    small = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const size = matchMedia(wide),
      still = matchMedia('(prefers-reduced-motion: reduce)')
    const films = [large.current!, small.current!]
    const wanted = () => films[size.matches ? 0 : 1]
    // One may run already, see below.
    let on = films.find((f) => !f.paused) ?? wanted(),
      seen = false,
      stop = () => {}
    // A page from the server does not carry this over.
    for (const v of films) v.muted = true
    const show = (v: HTMLVideoElement) => {
      for (const f of films) f.toggleAttribute('data-on', f === v)
      if (v !== on) on.pause()
      on = v
    }
    const run = () => {
      if (seen && !still.matches) on.play().catch(() => {})
      else on.pause()
    }
    const change = () => {
      stop()
      on.parentElement!.toggleAttribute('data-ran', true)
      const next = wanted()
      if (next === on) return
      const from = on
      let over = false,
        frame = 0,
        late = 0,
        lead = ahead
      const swap = () => {
        // Not playing: the same picture, and it waits.
        if (from.paused) {
          if (Math.abs(next.currentTime - from.currentTime) > 0.05) return seek(0)
          show(next)
          return run()
        }
        // How far the first film is past the point where the other one waits.
        const long = from.duration
        const gap = () => (((from.currentTime - next.currentTime) % long) + long) % long
        const past = gap()
        if (past > long / 2) return void (frame = requestAnimationFrame(swap))
        // Getting there took too long, so it aims further on.
        if (past > 0.12) return seek((lead = Math.min(3, lead * 2)))
        next
          .play()
          .then(() => {
            if (over) return
            // A busy device may take long to start it. Then it is better to try
            // again than to jump back, but not forever.
            const off = gap()
            if (Math.min(off, long - off) > 0.12 && late++ < 3) {
              next.pause()
              return seek((lead = Math.min(3, lead * 2)))
            }
            show(next)
            run()
          })
          .catch(() => {})
      }
      const seek = (by: number) => {
        next.addEventListener('seeked', () => !over && swap(), { once: true })
        next.currentTime = (from.currentTime + by) % (from.duration || 1)
      }
      // Until then the first film stays and fills the new shape.
      const ready = () => {
        next.pause()
        seek(from.paused ? 0 : lead)
      }
      stop = () => {
        over = true
        cancelAnimationFrame(frame)
        next.removeEventListener('canplay', ready)
        if (next !== on) next.pause()
      }
      // A film that is still on its way from an earlier change is there already,
      // and does not say so a second time.
      if (next.readyState >= 2 || next.seeking) return ready()
      next.addEventListener('canplay', ready, { once: true })
      // Asking for more than the start of a film takes this on some phones.
      next.play().catch(() => {})
    }
    const playing = (e: Event) => e.currentTarget === on && show(on)
    for (const v of films) {
      v.addEventListener('playing', playing)
    }
    const watch = new IntersectionObserver(
      ([e]) => {
        seen = e.isIntersecting
        run()
      },
      { threshold: 0.25 },
    )
    watch.observe(on.parentElement!)
    // Nothing plays yet, so there is nothing to go on with.
    const turn = () => {
      if (on.hasAttribute('data-on')) return change()
      on.pause()
      on = wanted()
      run()
    }
    if (on !== wanted()) turn()
    size.addEventListener('change', turn)
    still.addEventListener('change', run)
    // Whoever changes the size of the window will soon need the other film. The
    // bars of a phone come and go too, but only change the height.
    let width = innerWidth
    const early = () => {
      if (innerWidth === width || still.matches) return
      width = innerWidth
      const other = films.find((f) => f !== on)!
      if (other.preload !== 'none') return
      other.preload = 'auto'
      other.load()
    }
    addEventListener('resize', early)
    return () => {
      stop()
      watch.disconnect()
      size.removeEventListener('change', turn)
      still.removeEventListener('change', run)
      removeEventListener('resize', early)
      for (const v of films) {
        v.removeEventListener('playing', playing)
        v.pause()
      }
    }
  }, [])
  const plays = { preload: 'none', loop: true, muted: true, playsInline: true, disablePictureInPicture: true, 'aria-hidden': true, tabIndex: -1 }
  return (
    <div className="studio-window">
      <div className="studio-film" role="img" aria-label="Hyperflow. Somebody asks for a page that introduces Hyperflow, an agent writes it as a document and then draws two slides of it">
        <picture>
          <source media={wide} srcSet={posterOf('work-2x')} width={2304} height={1440} />
          <img src={film('work-phone').poster} alt="" width={1000} height={1250} fetchPriority="high" />
        </picture>
        <video ref={large} {...plays}>
          <Reels name="work" />
        </video>
        <video ref={small} src={film('work-phone').src} {...plays} />
        <span {...soon(`l[matchMedia('${wide}').matches?0:1]`)} />
      </div>
    </div>
  )
}
