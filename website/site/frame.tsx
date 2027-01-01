import { useRef, type ReactNode } from 'react'
import { Bar, Links } from '../landing/frame'
import { useArrivals } from '../landing/motion'

// Around every page that explains the product: the bar, the parts coming in, the links at the end.
export function Frame({ path, children }: { path: string; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  useArrivals(page)
  return (
    <div className="landing site product" ref={page}>



      <Bar path={path} />
      <main>{children}</main>
      <footer className="ending">
        <Links path={path} />
      </footer>
    </div>
  )
}
