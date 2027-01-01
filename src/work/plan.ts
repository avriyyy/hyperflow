export type Limits = {
  // Bytes on disk, in all files together, and in one upload.
  room: number
  upload: number
  files: number
  // Rows of a sheet that may be made into files at once.
  rows: number
  // Days earlier versions are kept, families of own fonts, published pages.
  history: number
  fonts: number
  pages: number
  // How often within a minute, so that nobody slows the server down for others.
  calls: number
  drawings: number
  searches: number
  // Own ways of working for agents.
  recipes: number
}
const MB = 1e6,
  GB = 1e9
// The same for everybody. The server has little to give, and agents pay for every word.
export const bounds = {
  // Milliseconds one search may take, and how many places it names.
  search: 300,
  found: 40,
  // Files a project names in one answer to an agent.
  listed: 200,
  // Characters in the rules of a project.
  rules: 4000,
  // Characters in a recipe, and how many inputs it can have.
  recipe: 8000,
  inputs: 8,
  // Files one edit may change together, and characters of a comparison.
  together: 40,
  compared: 24_000,
  // A sitting of an agent in milliseconds. After it a design is kept once more as it was.
  sitting: 600_000,
  // Days it is kept what agents did, and how designs were before.
  trail: 90,
  earlier: 14,
}
export const plans = {
  local: { room: 1e15, upload: 200 * MB, files: 1e9, rows: 1000, history: 365, fonts: 1000, pages: 0, calls: 6000, drawings: 600, searches: 900, recipes: 1000 },
} satisfies Record<string, Limits>
export const amount = (bytes: number) =>
  bytes < MB ? Math.ceil(bytes / 1000) + ' KB' : bytes < GB ? (bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0) + ' MB' : (bytes / GB).toFixed(1).replace(/\.0$/, '') + ' GB'
