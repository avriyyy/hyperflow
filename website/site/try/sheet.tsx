import { useState, type CSSProperties } from 'react'

const start: [string, number, number][] = [
  ['Stickers', 200, 1],
  ['T-shirts', 30, 14],
  ['Posters', 24, 9],
  ['Music', 1, 310],
]
const money = (n: number) => '$' + n.toLocaleString('en-US')
type At = [row: number, col: string]
export default function Try() {
  const [rows, set] = useState(start),
    [at, pick] = useState<At>([4, 'D'])
  const totals = rows.map(([, n, price]) => n * price),
    sum = totals.reduce((a, b) => a + b, 0),
    top = Math.max(1, ...totals)
  const formula = at[1] !== 'D' ? String(rows[at[0]]?.[at[1] === 'B' ? 1 : 2] ?? '') : at[0] === 4 ? '=SUM(D2:D5)' : `=B${at[0] + 2}*C${at[0] + 2}`
  const change = (row: number, col: 1 | 2, value: string) => {
    const n = Math.min(99999, Number(value.replace(/\D/g, '')))
    set(rows.map(([name, amount, price], i) => (i !== row ? rows[i] : col === 1 ? [name, n, price] : [name, amount, n])))
  }
  const cell = (row: number, col: 1 | 2) => (
    <td data-at={(at[0] === row && at[1] === ' BC'[col]) || undefined}>
      <input
        inputMode="numeric"
        aria-label={`${rows[row][0]}, ${col === 1 ? 'amount' : 'price'}`}
        value={rows[row][col]}
        onChange={(e) => change(row, col, e.target.value)}
        onFocus={(e) => {
          pick([row, ' BC'[col]])
          e.target.select()
        }}
      />
    </td>
  )
  const result = (row: number, value: number) => (
    <td data-at={(at[0] === row && at[1] === 'D') || undefined}>
      <button type="button" onClick={() => pick([row, 'D'])} onFocus={() => pick([row, 'D'])}>
        {money(value)}
      </button>
    </td>
  )
  return (
    <div className="try-sheet">
      <div className="sheet-grid">
        <p className="sheet-bar">
          <span>
            {at[1]}
            {at[0] + 2}
          </span>
          <output>{formula}</output>
        </p>
        <table>
          <thead>
            <tr>
              {['Item', 'Amount', 'Price in $', 'Total'].map((t) => (
                <th key={t} scope="col">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name], i) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {cell(i, 1)}
                {cell(i, 2)}
                {result(i, totals[i])}
              </tr>
            ))}
            <tr className="sheet-sum">
              <th scope="row">Sum</th>
              <td />
              <td />
              {result(4, sum)}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="sheet-chart" role="img" aria-label={'Totals: ' + rows.map((r, i) => r[0] + ' ' + money(totals[i])).join(', ')}>
        <b>Where the money goes</b>
        {rows.map(([name], i) => (
          <p key={name} style={{ '--w': totals[i] / top } as CSSProperties}>
            <span>{name}</span>
            <i />
            <em>{sum ? Math.round((totals[i] / sum) * 100) : 0}%</em>
          </p>
        ))}
      </div>
    </div>
  )
}
