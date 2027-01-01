import { desktop } from './desktop'

// Two fingers on a touchpad come as Ctrl and the wheel in Chrome and on Windows. WebKit has events of its own on a Mac
// and none on Linux, where the window calls hyperflowPinch. Here they all become the same event, so a canvas knows one.
const pinched = new WeakMap<Event, number>()

/** What a turn of the wheel with Ctrl multiplies the zoom by. `speed` is for a mouse; fingers are followed exactly. */
export const zoomBy = (e: WheelEvent, speed: number) => pinched.get(e) ?? Math.exp(-e.deltaY * (e.deltaMode ? 16 : 1) * speed)

export function pinch(by: number, x: number, y: number) {
  if (!(by > 0)) return
  const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, ctrlKey: true, deltaY: -100 * Math.log(by), clientX: x, clientY: y })
  pinched.set(e, by)
  ;(document.elementFromPoint(x, y) ?? document.body).dispatchEvent(e)
}

if (desktop) {
  let scale = 1
  type Gesture = Event & { scale: number; clientX: number; clientY: number }
  const on = (name: string, f: (e: Gesture) => void) => addEventListener(name, (e) => (e.preventDefault(), f(e as Gesture)), { passive: false })
  on('gesturestart', () => (scale = 1))
  on('gesturechange', (e) => (pinch(e.scale / scale, e.clientX, e.clientY), (scale = e.scale)))
  on('gestureend', () => {})
  // Outside a canvas nothing grows: the app is not a web page.
  addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false })
  Object.assign(window, { hyperflowPinch: pinch })
}
