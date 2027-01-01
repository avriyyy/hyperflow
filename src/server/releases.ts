import { z } from 'zod'
import installed from '../../engine/version.json'

const repository = 'avriyyy/hyperflow'
const releases = 'https://github.com/' + repository + '/releases'
const stable = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/
const published = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  body: z.string().nullish(),
  assets: z.array(z.object({ name: z.string(), state: z.string(), size: z.number() })).optional(),
})

export type DesktopRelease = {
  version: string
  page: string
  notes: string
  packages: { label: string; url: string }[]
}
export type ReleaseCheck = { update: DesktopRelease | null; failed: boolean; retryIn: number }

// Only offer packages built for this OS. Construct links from known names, never from release text.
export function updateFor(data: unknown, current = installed.version, os = process.platform, arch = process.arch): DesktopRelease | null {
  const release = published.parse(data)
  const tag = release.tag_name
  if (release.draft || release.prerelease || !stable.test(tag)) return null
  const version = tag.slice(1)
  const before = current.split('.').map(Number)
  const after = version.split('.').map(Number)
  const i = after.findIndex((n, i) => n !== before[i])
  if (i < 0 || after[i] < before[i]) return null

  const packages: DesktopRelease['packages'] = []
  function offer(label: string, name: string) {
    if (release.assets?.some(a => a.name === name && a.state === 'uploaded' && a.size > 0))
      packages.push({ label, url: `${releases}/download/${tag}/${name}` })
  }
  const prefix = 'Hyperflow_' + version
  if (os === 'darwin' && arch === 'arm64') offer('Download for Apple silicon', prefix + '_aarch64.dmg')
  if (os === 'darwin' && arch === 'x64') offer('Download for Intel', prefix + '_x64.dmg')
  if (os === 'win32' && arch === 'x64') offer('Download for Windows', prefix + '_x64-setup.exe')
  if (os === 'linux' && arch === 'x64') {
    offer('DEB', prefix + '_amd64.deb')
    offer('RPM', `Hyperflow-${version}-1.x86_64.rpm`)
    offer('AppImage', prefix + '_amd64.AppImage')
  }
  return { version, page: releases + '/tag/' + tag, notes: (release.body ?? '').trim().slice(0, 4000), packages }
}

async function latest() {
  const response = await fetch('https://api.github.com/repos/' + repository + '/releases/latest', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Hyperflow-Desktop' },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  })
  if (!response.ok) throw Error('Could not check GitHub Releases')
  return updateFor(await response.json())
}

// Keep the schedule in the engine so navigating or reloading the window cannot restart the clock.
export function releaseChecker(read = latest) {
  let next = Date.now() + 20_000
  let update: DesktopRelease | null = null
  let failed = false
  let pending: Promise<void> | undefined
  return async (manual = false): Promise<ReleaseCheck> => {
    if (manual || Date.now() >= next) {
      pending ??= read()
        .then(
          value => {
            update = value
            failed = false
          },
          () => {
            failed = true
          },
        )
        .finally(() => {
          next = Date.now() + (failed ? 15 * 60_000 : 6 * 3600_000)
          pending = undefined
        })
    }
    await pending
    return { update, failed, retryIn: Math.max(0, next - Date.now()) }
  }
}

export const checkRelease = releaseChecker()
