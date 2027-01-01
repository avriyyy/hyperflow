export const home = '/app'
export const inside = (next: string | null | undefined) =>
  next && (next === home || next.startsWith('/app/')) ? next : undefined
