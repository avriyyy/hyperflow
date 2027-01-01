import { pieceChoice } from '../library/keep'
import { ArrowUpRight, ChevronDown, Circle, Frame, Hand, Image, MessageCircle, MousePointer2, Pencil, PenTool, Scaling, Slash, Square, Star, Triangle, Type, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Button, Menu } from '../work/parts'

export type ToolName = 'Move' | 'Hand' | 'Scale' | 'Frame' | 'Rectangle' | 'Ellipse' | 'Polygon' | 'Star' | 'Line' | 'Arrow' | 'Image' | 'Pen' | 'Pencil' | 'Text' | 'Comment'
type Tool = [name: ToolName, icon: LucideIcon, keys: string]
const groups: { label: string; tools: Tool[] }[] = [
  {
    label: 'Move',
    tools: [
      ['Move', MousePointer2, 'V'],
      ['Hand', Hand, 'H'],
      ['Scale', Scaling, 'K'],
    ],
  },
  { label: 'Frame', tools: [['Frame', Frame, 'F']] },
  {
    label: 'Shapes',
    tools: [
      ['Rectangle', Square, 'R'],
      ['Ellipse', Circle, 'O'],
      ['Polygon', Triangle, 'G'],
      ['Star', Star, 'A'],
      ['Line', Slash, 'L'],
      ['Arrow', ArrowUpRight, 'Shift L'],
      ['Image', Image, 'Ctrl Shift K'],
    ],
  },
  {
    label: 'Pen',
    tools: [
      ['Pen', PenTool, 'P'],
      ['Pencil', Pencil, 'Shift P'],
    ],
  },
  { label: 'Text', tools: [['Text', Type, 'T']] },
  { label: 'Comment', tools: [['Comment', MessageCircle, 'C']] },
]
// The key someone presses, for tools of the toolbar only.
export function toolFor(e: KeyboardEvent): ToolName | undefined {
  if (e.altKey) return
  const pressed = (e.ctrlKey || e.metaKey ? 'Ctrl ' : '') + (e.shiftKey ? 'Shift ' : '') + e.key.toUpperCase()
  return groups.flatMap((g) => g.tools).find(([, , keys]) => keys === pressed)?.[0]
}
// A group shows the tool it was last used with, and a press on it takes that one again.
export function CanvasTools({ now, pick, graphics, pieces }: { now: ToolName; pick(tool: ToolName): void; graphics(): void; pieces(): void }) {
  const [last, used] = useState<Record<string, ToolName>>({})
  return (
    <div className="w-tools bottom-tools" role="toolbar" aria-label="Canvas tools">
      {groups.map(({ label, tools }, i) => {
        const on = tools.some(([name]) => name === now)
        const [name, Icon, keys] = tools.find(([name]) => name === (on ? now : last[label])) ?? tools[0]
        const take = (to: ToolName) => {
          if (to !== 'Image') used({ ...last, [label]: to })
          pick(to)
        }
        return (
          <span key={label} className="w-tool" data-on={on ? '' : undefined} data-many={tools.length > 1 ? '' : undefined}>
            <Button on={on} tip={name} keys={keys} onClick={() => take(name)}>
              <Icon />
            </Button>
            {tools.length > 1 && (
              <Menu
                label={label + ' tools'}
                value={on ? now : name}
                options={[...tools.map(([value, Icon, hint]) => ({ value, label: value, icon: <Icon />, hint })), ...(label === 'Shapes' ? [{ value: 'graphics', label: 'Graphics…', icon: <Image /> }, pieceChoice] : [])]}
                pick={(v) => (v === 'graphics' ? graphics() : v === 'pieces' ? pieces() : take(v as ToolName))}
                button={(open) => (
                  <Button className="w-more" tip={'More ' + label.toLowerCase() + ' tools'} onClick={open}>
                    <ChevronDown />
                  </Button>
                )}
              />
            )}
            {i === 0 && <hr />}
          </span>
        )
      })}
    </div>
  )
}
