// Something the person can do something about, said in words for them.
export class Issue extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
