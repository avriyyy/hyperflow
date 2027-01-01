import { delimiter } from 'node:path'

// AppImage bundles Python and libraries for the shell. Host toolchains need
// their own executables and standard library, including ESP32 partition tools.
export function toolchainEnv(env: NodeJS.ProcessEnv) {
  const root = env.APPDIR
  if (!root || !env.APPIMAGE) return env
  const clean = { ...env }
  for (const key of ['PATH', 'LD_LIBRARY_PATH', 'PYTHONHOME', 'PYTHONPATH']) {
    const paths = env[key]?.split(delimiter).filter(path => path && path !== root && !path.startsWith(root + '/'))
    if (paths?.length) clean[key] = paths.join(delimiter)
    else delete clean[key]
  }
  return clean
}
