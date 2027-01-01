// Metadata for the six installers attached to a GitHub release.
export type Os = 'linux' | 'windows' | 'mac'
export type Download = { os: Os; kind: string; url: string; bytes: number; sha256: string; arch?: 'x64' | 'arm64' }
export type Release = { version: string; date: string; files: Download[] }
export const osName: Record<Os, string> = { linux: 'Linux', windows: 'Windows', mac: 'macOS' }
// The computer of the visitor, as far as the browser says. A phone or a Chromebook has none of the three.
export type Machine = { os?: Os; phone?: boolean; arm?: boolean; name?: string; kind?: string }
const linuxes: [RegExp, string, string][] = [
  [/ubuntu/i, 'Ubuntu', 'deb'],
  [/debian/i, 'Debian', 'deb'],
  [/mint/i, 'Linux Mint', 'deb'],
  [/fedora/i, 'Fedora', 'rpm'],
  [/suse/i, 'openSUSE', 'rpm'],
  [/red hat|rhel|centos/i, 'Red Hat', 'rpm'],
]
export function machineOf(agent: string): Machine {
  // Android says "Linux" too, and the iPhone "like Mac OS X".
  if (/android|iphone|ipad|ipod|mobile/i.test(agent)) return { phone: true }
  if (/cros/i.test(agent)) return {}
  const arm = /aarch64|arm64|armv\d/i.test(agent) || undefined
  if (/windows/i.test(agent)) return { os: 'windows', arm }
  if (/mac os|macintosh/i.test(agent)) return { os: 'mac' }
  if (!/linux|x11/i.test(agent)) return {}
  const known = linuxes.find(([word]) => word.test(agent))
  return { os: 'linux', arm, name: known?.[1], kind: known?.[2] }
}
export const osOf = (agent: string) => machineOf(agent).os
// What the page can find out once it runs there. An iPad calls itself a Mac, and a Mac does not say which chip it has.
export async function lookAgain(m: Machine): Promise<Machine> {
  if (m.os === 'mac' && navigator.maxTouchPoints > 1) return { phone: true }
  const more = (navigator as { userAgentData?: { getHighEntropyValues(of: string[]): Promise<{ architecture?: string }> } }).userAgentData
  const chip = await more?.getHighEntropyValues(['architecture']).catch(() => undefined)
  return chip?.architecture ? { ...m, arm: chip.architecture === 'arm' } : m
}
// The one that most people on this system can open without a question.
const best: Record<Os, string[]> = { linux: ['deb', 'rpm', 'AppImage'], windows: ['exe'], mac: ['dmg'] }
export const filesFor = (r: Release | undefined, os: Os) => best[os].flatMap((k) => r?.files.filter((f) => f.os === os && f.kind === k) ?? [])
export const pickFor = (r: Release | undefined, os: Os | undefined) => (os ? filesFor(r, os)[0] : undefined)
