import { useState } from 'react'

const fields = [
  ['title', 'Title', 'Title of your work', 'How people and agents share one page'],
  ['name', 'Name', 'Your name', 'Avriyyy'],
  ['id', 'Student number', 'Student number', ''],
  ['year', 'Year', 'Year', '2027'],
] as const
type Key = (typeof fields)[number][0]
// A cover with places to fill in. The title stands on the second page as well.
export default function Try() {
  const [now, set] = useState(() => Object.fromEntries(fields.map((f) => [f[0], f[3]])) as Record<Key, string>)
  const [at, look] = useState<Key>()
  const gap = (key: Key) => (
    <span className="gap" data-empty={!now[key] || undefined} data-at={at === key || undefined}>
      {now[key] || fields.find((f) => f[0] === key)![2]}
    </span>
  )
  return (
    <div className="try-doc">
      <form className="try-side" aria-label="Fill in the cover" onSubmit={(e) => e.preventDefault()}>
        {fields.map(([key, label, , ]) => (
          <label key={key}>
            {label}
            <input
              value={now[key]}
              maxLength={key === 'title' ? 90 : 34}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => set({ ...now, [key]: e.target.value })}
              onFocus={() => look(key)}
              onBlur={() => look(undefined)}
            />
          </label>
        ))}
        <p>The paper, the font and the places stay as they are.</p>
      </form>
      <div className="try-papers">
        <div className="paper paper-next">
          <p className="paper-head">
            {gap('title')}
            <span>i</span>
          </p>
          <b>Contents</b>
          <ol>
            {[
              ['Preface', 'ii'],
              ['1  Introduction', '1'],
              ['1.1  Work with an agent today', '2'],
              ['2  How we measured', '7'],
              ['3  What we found', '15'],
              ['References', '28'],
            ].map(([text, page]) => (
              <li key={text}>
                <span>{text}</span>
                <i />
                <span>{page}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="paper paper-cover">
          <p>THESIS</p>
          <strong>{gap('title')}</strong>
          <p>
            Submitted by
            <br />
            {gap('name')}
            <br />
            {gap('id')}
          </p>
          <p>
            FACULTY OF DESIGN
            <br />
            {gap('year')}
          </p>
        </div>
      </div>
    </div>
  )
}
