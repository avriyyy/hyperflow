// Only the preview, clock and playhead change between cuts. The editor
// catches up when playback stops or enters another scene.
export class Transport {
  frame = 0
  private listeners = new Set<(n: number) => void>()
  move(frame: number) {
    if (frame === this.frame) return
    this.frame = frame
    for (const update of this.listeners) update(frame)
  }
  on(update: (n: number) => void) {
    this.listeners.add(update)
    return () => {
      this.listeners.delete(update)
    }
  }
}
