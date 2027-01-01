// Only numbers and + - * / ( ). Nothing is run as code.
export function sum(text: string): number | undefined {
  const parts = text.replace(',', '.').match(/\d*\.?\d+|[-+*/()]/g)
  if (!parts || parts.join('') !== text.replace(',', '.').replace(/\s|px|%|°|pt|s$/g, '')) return
  let i = 0
  const one = (): number => {
    const p = parts[i++]
    if (p === '-') return -one()
    if (p === '+') return one()
    if (p === '(') {
      const v = add()
      i++
      return v
    }
    return Number(p)
  }
  const times = () => {
    let v = one()
    while (parts[i] === '*' || parts[i] === '/') v = parts[i++] === '*' ? v * one() : v / one()
    return v
  }
  function add(): number {
    let v = times()
    while (parts![i] === '+' || parts![i] === '-') v = parts![i++] === '+' ? v + times() : v - times()
    return v
  }
  const v = add()
  return i === parts.length && Number.isFinite(v) ? v : undefined
}
