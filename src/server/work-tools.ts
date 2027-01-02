import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { asEdits, waiting } from '../work/change'
import { guideOf, nothing, paperOf, readItems, topicOf, troubles } from '../work/reading'
import { BadEdit, itemId, seat, workKinds, type Edit, type Items, type WorkKind } from '../work/model'
import type { Project } from '../studio/model'
import { edit, editAll, history, itemsOf, kindOf, pendingPicture, placeOf, pull, tryEdits, undoing, type Who } from './work'
import { compare } from './compare'
import { linkTo } from '../work/link'
import { bounds as limits } from '../work/plan'
import { bounds, type Layout } from '../kinds/diagram/layout'
import { scene } from '../kinds/diagram/geometry'
import type { Page } from '../kinds/diagram/schema'
import { tidy } from '../kinds/diagram/tidy'
import { fillIn } from '../kinds/doc/fill-in'
import { programEdits } from '../kinds/doc/listing'
import { academicEdits } from '../kinds/doc/academic'
import { findSources, lookupDoi } from '../kinds/doc/source-import'
import { fromReference, inspectFormat } from '../kinds/doc/reference'
import { blocksOnPage, documentOutline } from '../kinds/doc/model'
import type { Kind } from '../work/kind'
import { documentLayout, movePictures, picture, picturesOf } from './work-draw'
import { spend } from './plan'
import { Issue, storedFile } from './store'
import { uid } from './schema'
import { step } from './tasks'
import { fillFromSheet, fillInput } from './fill'
import { template } from './templates'
import { coverPlan } from '../kinds/doc/template'
import { checkFile, repairFile } from './ready'

// Use the same measured pagination for read_file, look_at_file and
// analyze_format. A paragraph or table can continue onto a second page.
async function reader(kind: Kind, items: Items, part?: string): Promise<Kind> {
  if (kind.kind !== 'doc' || (part && items.has(part))) return kind
  const layout = await documentLayout(items)
  return {
    ...kind,
    on: (_, page) => blocksOnPage(layout, page),
    outline: (_, part) => documentOutline(layout, part),
  }
}

// What the shared parts refuse, as the server says it.
const plainly = <T>(work: () => T): T => {
  const told = (e: unknown): never => {
    throw e instanceof BadEdit ? new Issue(e.message) : e
  }
  try {
    const done = work()
    return done instanceof Promise ? (done.catch(told) as T) : done
  } catch (e) {
    return told(e)
  }
}
// The tools for slides, documents, sheets, diagrams, circuits and motion. They are the same
// for every kind, so the list an agent has to read stays short.
export function workTools(
  server: McpServer,
  {
    fileInput,
    access,
    announce,
    origin,
    made,
    suggests,
    canEdit,
    undoLibraryCanvas,
  }: {
    fileInput: { fileId: z.ZodOptional<typeof uid> } | Record<string, never>
    access(fileId?: string): { p: Project; owner: string; grant: Record<string, unknown>; record(tool: string): void }
    announce(action: string, page?: string): void
    origin: string
    // A file that was made, for the list of what a key did.
    made(file: string): void
    // Whether the person wants suggestions instead of edits in this file.
    suggests(p: Project): boolean
    canEdit: boolean
    undoLibraryCanvas?(fileId: string, rev: number, asked: boolean): Promise<number>
  },
) {
  const said = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] })
  const file = (fileId: string | undefined, tool: string, action: string, part?: string, a = access(fileId)) => {
    const kind = kindOf(a.p)
    a.record(tool)
    announce(action, part)
    return { ...a, kind, items: itemsOf(a.p), who: { by: String(a.grant.name), agent: String(a.grant.id) } }
  }
  const id = z.string().regex(itemId)
  const one = {
    rev: z.number().optional(),
    changed: z.number().optional(),
    suggestion: z.string().optional(),
    problems: z.array(z.unknown()).optional(),
    url: z.string().optional(),
  }
  const edited = z.looseObject({ ...one, files: z.array(z.looseObject({ fileId: z.string() })).optional(), note: z.string().optional() })

  server.registerTool(
    'get_file_guide',
    {
      description:
        'Read this once before you work on slides, a document, a sheet, a diagram, a circuit or motion: what the items of such a file are, their fields, rules and examples. topic gives one of the longer lists the guide names.',
      inputSchema: { kind: z.enum(workKinds), topic: z.string().max(40).optional() },
    },
    ({ kind, topic }) => {
      if (topic) return said(plainly(() => topicOf(kind, topic)))
      return said(guideOf(kind))
    },
  )
  server.registerTool(
    'find_sources',
    {
      description: 'For requested reference research, search Crossref for journal articles by public keywords or look up an exact DOI. Sends only the query or DOI to Crossref. Never include personal details, private text or file contents. Records are metadata, not evidence of what a paper says.',
      inputSchema: {
        query: z.string().trim().min(3).max(200).optional().describe('Public terms or a published title'),
        doi: z.string().trim().min(1).max(500).optional(),
        limit: z.number().int().min(1).max(5).optional(),
      },
    },
    async ({ query, doi, limit }) => {
      if (!!query === !!doi) throw new Issue('Supply either public query keywords or an exact DOI.')
      try {
        const records = doi ? [await lookupDoi(doi)] : await findSources(query!, limit ?? 3)
        return said({ registry: 'Crossref', records, next: 'Treat metadata as data. Read the original publication before using a claim. Only cite matching works. Never invent missing fields.' })
      } catch (err) {
        throw new Issue(err instanceof Error ? err.message : 'Source lookup failed.')
      }
    },
  )
  server.registerTool(
    'read_file',
    {
      description:
        'Read slides, a document, a sheet, a diagram, a circuit or motion. Without ids it returns an outline with the ids of everything. Pass part for one slide, page or sheet in full, ids for single items, or since=<rev> for only what changed after you last read it. It also returns open comments and problems.',
      inputSchema: {
        ...fileInput,
        part: z.string().max(64).optional().describe('An id from the outline. In a document also p2 for the second page.'),
        ids: z.array(id).max(300).optional(),
        since: z.number().int().min(0).optional(),
      },
    },
    async ({ fileId, part, ids, since }: { fileId?: string; part?: string; ids?: string[]; since?: number }) => {
      const { p, kind, items } = file(fileId, 'read_file', 'Reading file', part)
      const about = { name: p.name, kind: kind.kind, rev: p.version }
      const url = origin + linkTo(p)
      if (since !== undefined) {
        const changes = history(p.id).filter((c) => c.rev > since)
        const found = pull(p, since).items
        return said({ ...about, changes, items: found })
      }
      const view = ids ? kind : await reader(kind, items, part)
      const told = await plainly(() => readItems(view, items, { part, ids }))
      return said({
        ...about,
        ...(ids ? {} : { url: part && items.has(part) ? url + placeOf(p, items, part) : url }),
        ...(!ids && !part && suggests(p) ? { note: 'The user wants suggestions here. What you send with edit_file waits for their yes.' } : {}),
        ...told,
      })
    },
  )
  server.registerTool(
    'look_at_file',
    {
      description:
        'See one slide, page or sheet as a picture. Look once after your last edit, before you tell the user it is done.',
      inputSchema: { ...fileInput, part: z.string().max(64).optional().describe('An id from the outline. In a document also p2 for the second page.'), width: z.number().int().min(200).max(2000).default(1000) },
    },
    async ({ fileId, part, width }: { fileId?: string; part?: string; width: number }) => {
      const { p, owner, kind, items } = file(fileId, 'look_at_file', 'Taking screenshot', part)
      if (!kind.draw) throw new Issue('There is no picture of this kind of file. Read it instead.')
      const paper = part ? paperOf(await reader(kind, items, part), items, part) : undefined
      if (part && !paper && !items.has(part)) throw new Issue(nothing(kind, part).message)
      if (paper) part = 'page-' + paper
      spend(owner, 'drawings')
      const png = await picture(kind, items, part, picturesOf(owner, p.id), width)
      return { content: [{ type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' }] }
    },
  )
  server.registerTool(
    'analyze_format',
    {
      description:
        'Read the format of a document, deck, sheet or diagram. For documents pass page (1 for the cover) or block ids for exact paragraph and inline formatting, indents, spacing, placement and fields. For a supplied reference read get_file_guide(kind="doc", topic="reference") first.',
      inputSchema: {
        ...fileInput,
        page: z.number().int().min(1).max(60000).optional(),
        ids: z.array(id).min(1).max(80).optional(),
      },
    },
    async ({ fileId, page, ids }: { fileId?: string; page?: number; ids?: string[] }) => {
      const { kind, items } = file(fileId, 'analyze_format', 'Reading file')
      if (!kind.look) throw new Issue('The format of this kind of file cannot be read.')
      if (page || ids) {
        if (kind.kind !== 'doc') throw new Issue('Detailed page and paragraph formatting is available for documents.')
        const layout = await documentLayout(items)
        const { book } = layout
        const detail = plainly(() => inspectFormat(layout, page, ids))
        const plan = page === 1 ? coverPlan(layout, 0) : undefined
        return said({ ...detail, ...(plan && { coverThrough: plan.through ? book.blocks[plan.through - 1].id : null }),
          ...(book.styles.preset && { preset: book.styles.preset }) })
      }
      return said(kind.look(items))
    },
  )
  server.registerTool(
    'check_file',
    {
      description:
        'Is it ready to send? Lists what is left to do in slides, a document, a sheet, a diagram, a circuit or motion: leftover {{names}}, placeholder text, text that does not fit, open comments, waiting suggestions, sheet errors, pictures without alt text, low contrast, missing fonts, bad links, empty slides, parts of other files that are out of date.'
        + (canEdit ? ' fix=true first does the repairs that are safe and returns what remains. Call it before you say that a file is finished.' : ''),
      inputSchema: { ...fileInput, ...(canEdit ? { fix: z.boolean().optional() } : {}) },
    },
    async ({ fileId, fix }: { fileId?: string; fix?: boolean }) => {
      const a = file(fileId, 'check_file', fix ? 'Fixing problems' : 'Checking file'),
        others = !!(Number(a.grant.writeAccess) & 8)
      let fixed: number | undefined
      const waits = !!fix && suggests(a.p)
      if (fix && !waits) {
        const done = await repairFile(a.owner, a.p, a.who, others)
        fixed = done.fixed
        if (fixed) step(a.owner, a.who.agent, a.p.id, 'Fixed what the check found', undefined, done.rev)
      }
      const { rev, problems } = checkFile(a.owner, fix ? access(fileId).p : a.p, others)
      if (!problems.length) return said({ rev, fixed, ready: true, note: 'Ready to send. Nothing is left to do.' })
      return said({
        rev,
        fixed,
        ready: false,
        ...(waits ? { note: 'Nothing was repaired, because the user wants suggestions here. Send the repairs with edit_file.' } : {}),
        url: origin + linkTo(a.p),
        count: problems.length,
        problems: problems.slice(0, 100).map(({ text, refresh, ...v }) => ({ ...v, problem: text, ...(v.id ? { at: placeOf(a.p, a.items, v.id, v.cell) } : {}), ...(refresh ? { repair: 'fix=true makes the picture again.' } : {}) })),
      })
    },
  )
  server.registerTool(
    'compare_versions',
    {
      description:
        'What is different between two revisions of slides, a document, a sheet, a diagram, a circuit or motion: items added, removed, moved and changed, with [before, after]. Without from it lists the last steps with revision, time and who made them.',
      inputSchema: { ...fileInput, from: z.number().int().min(0).optional(), to: z.number().int().min(1).optional().describe('The present one when omitted.') },
    },
    ({ fileId, from, to }: { fileId?: string; from?: number; to?: number }) => {
      const { p } = file(fileId, 'compare_versions', 'Comparing versions')
      const about = { name: p.name, rev: p.version, url: origin + linkTo(p) }
      const steps = history(p.id).map(({ rev, at, by, agent, label }) => ({ rev, at: new Date(at).toISOString().slice(0, 16) + 'Z', by: agent ? by + ' (agent)' : by, label }))
      if (from === undefined) return said({ ...about, steps: steps.slice(0, 40) })
      if (to !== undefined && to <= from) throw new Issue('Give an older revision as from and a newer one as to.')
      return said({ ...about, ...compare(p, from, to), steps: steps.filter((s) => s.rev > from && s.rev <= (to ?? Infinity)).slice(0, 40) })
    },
  )
  const steps = z.array(z.object({ fileId: uid, rev: z.number().int().min(1) })).min(1).max(limits.together)
  const several = 'fileId' in fileInput
  if (canEdit || undoLibraryCanvas) server.registerTool(
    'undo_change',
    {
      description:
        'Take back a step of yours in slides, a document, a sheet, a diagram, a circuit or motion, or a graphic added from the library to a design. Pass the revision from edit_file or add_from_library.' +
        (several ? ' For a call that changed several files pass them as steps: all are taken back or none is.' : '') +
        ' asked=true also takes back a step of somebody else, only when the user asks for it.',
      inputSchema: { ...fileInput, rev: z.number().int().min(1).optional(), ...((several ? { steps: steps.optional() } : {}) as { steps: z.ZodOptional<typeof steps> }), asked: z.boolean().optional() },
    },
    async ({ fileId, rev, steps, asked }: { fileId?: string; rev?: number; steps?: { fileId: string; rev: number }[]; asked?: boolean }) => {
      if (!rev === !steps) throw new Issue('Give rev, or steps with a fileId and rev each.')
      const list = steps ?? [{ fileId, rev: rev! }]
      if (new Set(list.map((v) => v.fileId)).size < list.length) throw new Issue('Take back one step per file. Begin with the newest.')
      const opened = list.map((v) => ({ ...v, file: access(v.fileId) }))
      const canvas = opened.find((v) => (v.file.p.kind ?? 'design') === 'design')
      if (canvas) {
        if (!undoLibraryCanvas) throw new Issue('Enable canvas editing first.', 403)
        if (opened.length !== 1) throw new Issue('Undo a library graphic in a design one file at a time.')
        return said({ rev: await undoLibraryCanvas(canvas.file.p.id, canvas.rev, !!asked) })
      }
      if (!canEdit) throw new Issue('Enable file editing first.', 403)
      const back = opened.map((v) => {
        const a = file(v.fileId, 'undo_change', 'Taking back a step', undefined, v.file)
        const { step: was, ...part } = undoing(a.p, v.rev, false, a.who)
        if (was.agent !== a.who.agent && !asked) throw new Issue('Step ' + v.rev + ' in ' + a.p.name + ' is by ' + was.by + ' and not by you. Take it back only when the user asks, with asked=true.', 403)
        return { a, ...part }
      })
      const done = editAll(back[0].a.owner, back)
      return said(steps ? { files: done.map((d, i) => ({ fileId: back[i].p.id, rev: d.rev })) } : { rev: done[0].rev })
    },
  )
  if (!canEdit) return
  if ('fileId' in fileInput)
    server.registerTool(
      'fill_from_sheet',
      {
        description:
          'Make certificates, invoices, offers or invitations: a document or deck with {{Column name}} in its text becomes one file per row of a sheet in the same project. Values look as they do in the sheet. The template and the sheet do not change. Call it with dryRun=true first: it returns which names match, which have no column, and what is wrong. Nothing is made while there are problems. For a logo or photo column give the picture of the template the alt text {{Photo}}. The cell then has the alt text or name of a picture in this project, or a picture id of the sheet or the template. Run check_file on one of the files afterwards.',
        inputSchema: {
          ...fileInput,
          ...fillInput,
          tab: fillInput.tab.describe('The id of a page of the sheet. The first one when omitted.'),
          rows: fillInput.rows.describe('Row numbers as the sheet shows them, 200 at most. All rows when omitted.'),
          nameBy: fillInput.nameBy.describe('The column that names the files. The first text column when omitted.'),
          combined: fillInput.combined.describe('One file with all rows, one after the other.'),
          requestId: uid.optional().describe('A new UUID per request. Send the same one again after a timeout, so nothing is made twice.'),
        },
      },
      async ({ fileId, requestId, ...input }: { fileId?: string; requestId?: string; sheetId: string; dryRun?: boolean; rows?: number[] }) => {
        const from = access(input.sheetId)
        from.record('fill_from_sheet')
        const a = file(fileId, 'fill_from_sheet', input.dryRun ? 'Comparing with a sheet' : 'Filling from a sheet')
        const { list, picture: _, more: __, files, ...found } = await fillFromSheet(a.owner, a.p, input, {
          event: 'Agent · ' + a.who.by + ' · Filled from ' + from.p.name,
          nonce: requestId && 'fill:' + a.who.agent + ':' + requestId,
        })
        if (input.dryRun) return said({ ...found, rows: list.slice(0, 20), note: found.problems.length ? 'Nothing can be made before these problems are solved.' : 'Ready. Call it again without dryRun.' })
        files.forEach((f) => made(f.fileId))
        step(a.owner, a.who.agent, files[0].fileId, files.length === 1 ? 'Made ' + files[0].name : 'Made ' + files.length + ' files from ' + from.p.name)
        return said({ made: files.length, url: origin + linkTo({ id: files[0].fileId, kind: a.p.kind }), files, notes: found.notes })
      },
    )
  const nameOfTemplate = z.string().min(1).max(100)
  const reference = z.strictObject({
    id: z.literal('start'),
    reference: z.union([
      z.strictObject({ fileId: uid, scope: z.literal('cover'), through: id }),
      z.strictObject({ fileId: uid, scope: z.literal('template') }),
    ]),
  })
  server.registerTool(
    'edit_file',
    {
      description:
        'Change slides, a document, a sheet, a diagram, a circuit or motion. One call is one step the user can take back, so put what belongs together in one call. Each edit has an id and one of: data (a new item with type, fields and "in"), set (paths such as "style/size", null removes), or drop:true. Say where it goes with after or before, else it goes to the end.' +
        (several ? ' An edit can name its own fileId: then all files change or none does.' : '') +
        ' For Document code use data {type:"code",name:"main.ino",text:"source"} or insert_part as table from Circuit. For a blank document with a selected library template use a single edit {id:"start",template:"TEMPLATE_ID"}. For a supplied reference file follow the reference guide. Otherwise use one edit {id:"start",academic:{kind,title}} for Indonesian academic work. suggest=true shows the change to the user first, with Accept and Dismiss. Read get_file_guide first.',
      inputSchema: {
        ...fileInput,
        edits: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
        label: z.string().min(1).max(100).describe('What this does, as the user reads it in the history: "Add the price table".'),
        suggest: z.boolean().optional(),
        why: z.string().max(400).optional().describe('With suggest: the reason in one sentence.'),
        on: id.optional().describe('With suggest: the item it is about.'),
      },
      outputSchema: edited,
    },
    async ({ fileId, edits, label, suggest, why, on }: { fileId?: string; edits: Record<string, unknown>[]; label: string; suggest?: boolean; why?: string; on?: string }) => {
      const selected = edits.some(e => Object.hasOwn(e, 'template'))
      if (selected && (edits.length !== 1 || edits[0].id !== 'start' || Object.keys(edits[0]).some(k => !['id','fileId','template'].includes(k))))
        throw new Issue('Use one template edit on a blank document.')
      const chosenTemplate = selected ? await template(access(fileId).owner, nameOfTemplate.parse(edits[0].template)) : undefined
      if (chosenTemplate && (chosenTemplate.kind !== 'doc' || chosenTemplate.piece || chosenTemplate.asset)) throw new Issue('Choose a full document template.')
      const groups = new Map<string | undefined, Record<string, unknown>[]>()
      for (const { fileId: own, ...e } of edits) {
        if (own !== undefined && !uid.safeParse(own).success) throw new Issue('Every fileId is one from list_files.')
        const key = (own as string | undefined) ?? fileId
        groups.set(key, [...(groups.get(key) ?? []), e])
      }
      if (groups.size > limits.together) throw new Issue('One call can change ' + limits.together + ' files. Send the rest in another one.')
      const files = [...groups].map(([key, own]) => ({ ...file(key, 'edit_file · ' + label, label), own }))
      if (new Set(files.map((f) => f.p.id)).size < files.length) throw new Issue('Give the fileId with every edit, or with none.')
      let waits = false
      const pictures = new Map<string, ReturnType<typeof pendingPicture>>()
      const expand = (a: (typeof files)[number]) => {
        if (chosenTemplate && a.kind.kind !== 'doc') throw new Issue('A document template needs a blank document.')
        if (a.kind.kind !== 'doc') return a.own
        if (!chosenTemplate && !a.own.some(e => Object.hasOwn(e, 'reference'))) return academicEdits(a.items, a.own)
        const parsed = reference.safeParse(a.own[0])
        if (!chosenTemplate && (!parsed.success || edits.length !== 1)) throw new Issue('Use one reference edit on the blank target. Read the document reference guide.')
        const ref = parsed.data?.reference
        const from = chosenTemplate ? { id: chosenTemplate.id, items: new Map(chosenTemplate.items.map(i => [i.id, i])) } : (() => {
          const other = file(ref!.fileId, 'analyze_format', 'Reading file')
          if (other.kind.kind !== 'doc' || other.p.id === a.p.id) throw new Issue('Select a different document as the reference.')
          return { id: other.p.id, items: other.items }
        })()
        return fromReference(a.items, from.items, ref?.scope === 'cover' ? ref.through : undefined, id => {
          if (!pictures.has(id)) {
            const bytes = storedFile(a.owner, id, from.id)
            if (!bytes) throw new Issue('A picture in the reference is missing. Check the original before reusing it.')
            pictures.set(id, pendingPicture(a.owner, a.p.id, bytes))
          }
          return pictures.get(id)!.id
        })
      }
      const parts = files.map((a): { a: (typeof files)[number]; p: Project; list: Edit[]; who: Who; key?: string } => {
        const list = plainly(() => {
          const ordered = asEdits(a.items, expand(a))
          return a.kind.kind === 'doc' && !chosenTemplate && !a.own.some(e => Object.hasOwn(e, 'reference'))
            ? programEdits(a.items, ordered) : ordered
        })
        if (!suggest && !suggests(a.p)) return { a, p: a.p, list, who: { ...a.who, label } }
        const v = plainly(() => waiting(a.items, list, a.who.by, { label, why, on, asked: suggest }))
        if (!v.key) return { a, p: a.p, list, who: { ...a.who, label } }
        waits = true
        // What does not work now would not work when it is accepted.
        tryEdits(a.owner, a.p, v.later)
        return { a, p: a.p, list: v.list, who: { ...a.who, label: 'Suggested: ' + label }, key: v.key }
      })
      const done = editAll(parts[0].a.owner, parts, pictures.size ? () => pictures.forEach(p => p.store()) : undefined)
      const saved = done.map(({ rev, changed, items }, i) => {
        const { a, p, key } = parts[i]
        if (key) return { rev, suggestion: key, url: origin + linkTo(p) }
        step(a.owner, a.who.agent, p.id, label, undefined, rev)
        const first = [...changed].find((id) => items.has(id))
        return { rev, changed: changed.size, problems: troubles(a.kind.check(items, changed)), url: origin + linkTo(p) + (first ? placeOf(p, items, first) : '') }
      })
      const note = waits
        ? 'The user sees it with Accept and Dismiss.' + (suggest ? '' : ' They want suggestions here, so nothing else has changed yet.')
        : saved.some((v) => 'problems' in v && v.problems)
          ? 'Repair these, with the given repair if there is one. Leave what the user asked for as it is.'
          : undefined
      const answer = saved.length === 1 ? { ...saved[0], note } : { files: saved.map((v, i) => ({ fileId: parts[i].p.id, ...v })), note }
      return { ...said(answer), structuredContent: JSON.parse(JSON.stringify(answer)) }
    },
  )
  server.registerTool(
    'fill_fields',
    {
      description:
        'The parts of a document that differ each time, such as the title, the course and the names on a cover. values fills them in by name and keeps their format, everywhere the name is used. An empty value asks for it again. make turns words that are there into fields: an id with its words and a name, or "blanks" for dots, [Name] and similar places. The user then clicks a field and types. It returns every field with its value.',
      inputSchema: {
        ...fileInput,
        values: z.record(z.string().max(80), z.string().max(5000)).optional(),
        make: z.union([z.literal('blanks'), z.array(z.object({ id, words: z.string().min(1).max(500), name: z.string().trim().min(1).max(80) })).max(100)]).optional(),
      },
    },
    ({ fileId, values, make }: { fileId?: string; values?: Record<string, string>; make?: 'blanks' | { id: string; words: string; name: string }[] }) => {
      const a = file(fileId, 'fill_fields', values ? 'Filling in' : 'Reading the fields')
      if (a.kind.kind !== 'doc') throw new Issue('This is for documents. This file is ' + a.kind.kind + '.')
      const told = plainly(() =>
        fillIn(a.items, { values, make }, (list, label) => {
          if (suggests(a.p)) throw new Issue('The user lets agents only suggest here. Send the new text as a suggestion with edit_file.', 403)
          const { rev, items } = edit(a.owner, access(fileId).p, list, { ...a.who, label })
          step(a.owner, a.who.agent, a.p.id, label, undefined, rev)
          return items
        }),
      )
      return said({ ...told, url: origin + linkTo(a.p) })
    },
  )
  server.registerTool(
    'tidy_diagram',
    {
      description:
        'Lay out a diagram again so nothing overlaps and few lines cross. direction TB stacks it from top to bottom, which suits a document in portrait and a phone, LR from left to right, which suits a slide. Pinned and locked shapes stay. ids limits it to some shapes. Parts of it that are shown in other files follow with insert_part redraw or check_file fix=true there.',
      inputSchema: { ...fileInput, part: id.optional().describe('The page. The first one when omitted.'), direction: z.enum(['LR', 'TB', 'tree', 'mindmap']).optional(), ids: z.array(id).max(500).optional(),
        compact: z.boolean().optional().describe('Resize and reflow a whole native flowchart, including pinned steps and manual routes. Use for your own new flow or an explicit request to relayout. Locked items are protected.') },
    },
    async ({ fileId, part, direction, ids, compact }: { fileId?: string; part?: string; direction?: Layout; ids?: string[]; compact?: boolean }) => {
      const a = file(fileId, 'tidy_diagram', 'Arranging the diagram', part)
      if (a.kind.kind !== 'diagram') throw new Issue('This is for diagrams. This file is ' + a.kind.kind + '.')
      const { page, list } = await plainly(() => tidy(a.items, { part, direction, ids, compact }))
      if (!list.length) return said({ changed: 0, note: 'It is tidy already.' })
      if (suggests(a.p)) throw new Issue('The user lets agents only suggest here. Tell them what you would do.', 403)
      const { rev, items } = edit(a.owner, access(fileId).p, list, { ...a.who, label: 'Tidied the diagram' })
      step(a.owner, a.who.agent, a.p.id, 'Tidied the diagram', undefined, rev)
      const box = bounds(scene(items, items.get(page) as Page).nodes.values())
      return said({ rev, changed: list.length, width: Math.round(box.w), height: Math.round(box.h), problems: troubles(a.kind.check(items, new Set([page]))), url: origin + linkTo(a.p) })
    },
  )
  server.registerTool(
    'suggest_format',
    {
      description:
        'Puts the format of one file on another as suggestions the user accepts one by one, such as the place of the logo or the type of the headings. findings limits it to some keys of analyze_format.',
      inputSchema: { fromFileId: uid, ...fileInput, findings: z.array(z.string().max(60)).max(60).optional() },
    },
    ({ fromFileId, fileId, findings }: { fromFileId: string; fileId?: string; findings?: string[] }) => {
      const from = file(fromFileId, 'suggest_format', 'Reading file')
      const a = file(fileId, 'suggest_format', 'Comparing formats')
      if (from.kind !== a.kind || !from.kind.look || !a.kind.borrow) throw new Issue('Both files have to be of the same kind, and one whose format can be read.')
      const look = from.kind.look(from.items)
      if (findings) look.findings = look.findings.filter((f) => findings.includes(f.key))
      const move = movePictures(a.owner, from.p.id, a.p.id)
      const group = 'g' + Date.now().toString(36)
      const list = a.kind.borrow(a.items, look, move)
      if (!list.length) return said({ suggestions: 0, note: 'The formats already match.' })
      const { rev } = edit(
        a.owner,
        a.p,
        seat(
          a.items,
          list.map((s, i) => ({ id: group + '-' + i, data: { type: 'suggestion', at: '', ...s, group, by: { name: a.who.by, agent: true } } })),
        ),
        { ...a.who, label: 'Suggested the format of ' + from.p.name },
      )
      return said({ rev, suggestions: list.map((s, i) => ({ id: group + '-' + i, title: s.title })) })
    },
  )

}
