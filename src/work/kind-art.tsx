import type { FileKind } from './model'

// A small drawing of each kind, so its button shows what comes out. The marked part has the color of the brand.
const drawings: Record<FileKind, React.ReactNode> = {
  slides: (
    <>
      <path d="M17 8.5h46" opacity=".45" />
      <rect x="10" y="13" width="60" height="36" rx="3.5" data-paper />
      <path d="M17 38h18M17 43h12" opacity=".6" />
      <rect x="17" y="21" width="24" height="5" rx="1.5" data-mark />
      <path d="M50 43V33M56 43V27M62 43V22" strokeWidth="4" strokeLinecap="butt" opacity=".35" />
    </>
  ),
  doc: (
    <>
      <path d="M24 4h24l10 10v38a3 3 0 0 1-3 3H24a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z" data-paper />
      <path d="M48 4v7a3 3 0 0 0 3 3h7" />
      <rect x="28" y="19" width="17" height="5" rx="1.5" data-mark />
      <path d="M28 31h23M28 37h23M28 43h23M28 49h13" opacity=".6" />
    </>
  ),
  sheet: (
    <>
      <rect x="9" y="8" width="62" height="42" rx="3.5" data-paper />
      <path d="M9 18.5h62M9 29h62M9 39.5h62M25 8v42M40.5 8v42M56 8v42" opacity=".45" />
      <rect x="40.5" y="29" width="15.5" height="10.5" data-mark />
    </>
  ),
  design: (
    <>
      <rect x="15" y="9" width="50" height="40" data-paper />
      <circle cx="30" cy="24" r="7.5" data-mark />
      <path d="M44 20h13M44 26h9M22 41h36" opacity=".6" />
      {[15, 65].map((x) => [9, 49].map((y) => <rect key={x + ' ' + y} x={x - 2.5} y={y - 2.5} width="5" height="5" data-paper />))}
    </>
  ),
  diagram: (
    <>
      <path d="M30 29h8a4 4 0 0 0 4-4v-7a4 4 0 0 1 4-4h4M30 29h8a4 4 0 0 1 4 4v7a4 4 0 0 0 4 4h4" opacity=".6" />
      <rect x="8" y="21" width="22" height="16" rx="3.5" data-mark />
      <rect x="50" y="6" width="22" height="16" rx="3.5" data-paper />
      <rect x="50" y="36" width="22" height="16" rx="8" data-paper />
    </>
  ),
  motion: (
    <>
      <rect x="19" y="5" width="42" height="26" rx="3.5" data-paper />
      <path d="M37 13.5v9l7.5-4.5Z" data-mark />
      <path d="M9 40h62M9 50h62" opacity=".35" />
      <path d="M18 40h20M34 50h26" strokeWidth="4" opacity=".6" />
      <path d="M46 35v20" data-line />
    </>
  ),
  circuit: (
    <>
      <path d="M10 20h12M10 38h12M58 20h12M58 38h12" opacity=".6" />
      <path d="M31 6v6M40 6v6M49 6v6M31 46v6M40 46v6M49 46v6" opacity=".35" />
      <rect x="22" y="12" width="36" height="34" rx="4" data-paper />
      <rect x="33" y="22" width="14" height="14" rx="2.5" data-mark />
    </>
  ),
}
// Where the drawing begins and how wide it is, so all of them stand flush with the words below.
const spans: Record<FileKind, [number, number]> = { design: [11.75, 56.5], slides: [9.25, 61.5], doc: [20.25, 38.5], sheet: [8.25, 63.5], diagram: [7.25, 65.5], motion: [8.25, 63.5], circuit: [9.25, 61.5] }
export const KindArt = ({ kind }: { kind: FileKind }) => (
  <svg className="w-art" viewBox={`${spans[kind][0]} 0 ${spans[kind][1]} 58`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {drawings[kind]}
  </svg>
)
