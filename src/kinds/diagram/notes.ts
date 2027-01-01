export class Notes {
  counts = new Map<string, number>()
  add(message: string) {
    this.counts.set(message, (this.counts.get(message) ?? 0) + 1)
  }
  list() {
    return [...this.counts].map(([message, count]) => count === 1 ? message : message + ' (' + count + ')')
  }
}
