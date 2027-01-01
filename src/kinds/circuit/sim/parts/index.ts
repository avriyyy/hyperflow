import type { Models } from '../types'
import { bus } from './bus'
import { core } from './core'
import { plain } from './plain'
import { power } from './power'
import { radio } from './radio'
import { screens } from './screens'

export const models: Models = { ...core, ...plain, ...power, ...screens, ...bus, ...radio }
