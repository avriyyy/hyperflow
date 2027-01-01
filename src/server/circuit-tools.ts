import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import sharp from 'sharp'
import { z } from 'zod'
import { judge } from '../kinds/circuit/control'
import { partOf } from '../kinds/circuit/parts/index'
import { still } from '../kinds/circuit/parts/still'
import type { Step } from '../kinds/circuit/sim/tried'
import type { Shown } from '../kinds/circuit/sim/types'
import type { Project } from '../studio/model'
import { itemId } from '../work/model'
import { tryCircuit, type BoardNow } from './circuit-run'
import { uid } from './schema'
import { Issue } from './store'
import { itemsOf } from './work'

const id = z.string().regex(itemId)
const scenario = z
  .array(
    z.object({
      at: z.number().min(0).max(120).describe('Seconds after the start.'),
      part: id.describe('The part, or the board for send.'),
      set: z.record(z.string().max(30), z.union([z.number(), z.string().max(60)])).optional().describe('What it feels: {"temperature":35}, {"turn":80}. A wrong name tells you the right ones.'),
      press: z.string().max(30).optional().describe('Press it: "0" for a button, or the number of the key.'),
      for: z.number().min(0.02).max(60).default(0.2).describe('How long it is held, in seconds.'),
      send: z.string().max(1000).optional().describe('Text for the serial port, with \\n at the end when the program waits for it.'),
    }),
  )
  .max(60)

async function png({ w, h, mono, rgb }: NonNullable<Shown['screen']>) {
  const data = mono ?? rgb
  if (!data) return
  const by = Math.max(1, Math.floor(480 / w))
  return (await sharp(data, { raw: { width: w, height: h, channels: mono ? 1 : 3 } }).resize(w * by, h * by, { kernel: 'nearest' }).png().toBuffer()).toString('base64')
}

export function circuitTools(server: McpServer, { fileInput, access, announce, signal, grant }: { grant: string; signal(file: string): AbortSignal | undefined; fileInput: { fileId: z.ZodOptional<typeof uid> } | Record<string, never>; access(fileId?: string): { p: Project; record(tool: string): void }; announce(action: string): void }) {
  server.registerTool(
    'run_circuit',
    {
      description:
        'Try a circuit: it compiles the program of every board and runs the whole circuit in the simulation, then says what came over serial, what each part did and when, and what burned out. steps is a scenario: press a button, change what a sensor feels, send a line. When the program keeps something at a value (a limit, two limits, a PID) loops says how well: rise, overshoot, settle, error, switches a minute, and plot as [seconds, value, target, output]. An item of the type world lets an actuator move what a sensor feels, so the loop closes. Use it after the code is written and check_file is clean, and again after each repair. If pending is true, repeat the same call to collect the result. Nothing in the file changes and no real board is touched.',
      inputSchema: { ...fileInput, seconds: z.number().min(0.1).max(120).default(5).describe('How long it runs, in seconds of the board.'), steps: scenario.default([]) },
    },
    async ({ fileId, seconds, steps }: { fileId?: string; seconds: number; steps: z.infer<typeof scenario> }) => {
      const { p, record } = access(fileId)
      if (p.kind !== 'circuit') throw new Issue('This is for circuits. This file is ' + p.kind + '.')
      record('run_circuit')
      announce('Trying the circuit')
      const items = itemsOf(p),
        list: Step[] = []
      for (const s of steps) {
        const item = items.get(s.part),
          part = item?.type === 'part' ? partOf.get(String(item.part)) : undefined
        if (!part) throw new Issue('There is no part "' + s.part + '" in this circuit.')
        for (const [name, value] of Object.entries(s.set ?? {})) {
          const can = part.feels?.[name]
          if (!can) throw new Issue(s.part + ' does not feel "' + name + '". ' + (part.feels ? 'It has ' + Object.keys(part.feels).join(', ') + '.' : 'Nothing can be set on it.'))
          if (can.kind === 'number' && !(typeof value === 'number' && value >= (can.min ?? -Infinity) && value <= (can.max ?? Infinity))) throw new Issue(`${name} of ${s.part} is a number from ${can.min} to ${can.max}${can.unit ? ' ' + can.unit : ''}.`)
          if (can.kind === 'choice' && !can.choices.some(([v]) => v === value)) throw new Issue(`${name} of ${s.part} is one of ${can.choices.map(([v]) => v).join(', ')}.`)
          list.push({ at: s.at, do: 'feel', part: s.part, name, value })
        }
        if (s.press !== undefined) list.push({ at: s.at, do: 'press', part: s.part, name: s.press, down: true }, { at: s.at + s.for, do: 'press', part: s.part, name: s.press, down: false })
        if (s.send !== undefined) {
          if (!part.chip) throw new Issue('Text goes to a board. ' + s.part + ' is not one.')
          list.push({ at: s.at, do: 'send', board: s.part, text: s.send })
        }
      }
      const { screens, loops: samples = [], programs, ...told } = await tryCircuit(p, seconds, list, signal(p.id), grant)
      // What a person reads in the Control tab.
      const loops = Object.entries((programs ?? {}) as Record<string, BoardNow>).flatMap(([board, b]) =>
        (b.loops ?? []).map(({ kind, line, file, value, limits, output, slots }) => {
          const all = samples.filter((s) => s.board === board).map(({ t, v }) => ({ t, value: v[slots.value], target: v[slots.limits.at(-1)!], ...(slots.output !== undefined && { output: v[slots.output] }) })),
            every = Math.max(1, Math.ceil(all.length / 12))
          return { board, kind, at: file + ':' + line, value: value.name, limits: limits.map((k) => k.name), pin: output?.pin, ...judge(kind, all), plot: all.filter((_, i) => i % every === 0 || i === all.length - 1).map((m) => [m.t, +m.value.toPrecision(4), +m.target.toPrecision(4), ...(m.output === undefined ? [] : [+m.output.toPrecision(4)])]) }
        }),
      )
      const idle = [...items.values()].filter((i) => i.type === 'part' && still.has(String(i.part))).map((i) => i.id)
      const pictures = await Promise.all((screens ?? []).slice(0, 3).map(async ([part, s]) => [part, await png(s)] as const))
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify({ ...told, programs: Object.fromEntries(Object.entries((programs ?? {}) as Record<string, BoardNow>).map(([id, { loops: _, ...b }]) => [id, b])), ...(loops.length && { loops }), ...(idle.length && { notSimulated: idle }), ...(pictures.length && { pictures: pictures.map(([part]) => part) }) }) },
          ...pictures.flatMap(([, data]) => (data ? [{ type: 'image' as const, data, mimeType: 'image/png' }] : [])),
        ],
      }
    },
  )
}
