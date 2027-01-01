import { z } from "zod";
import { layout, mode, name, text, themes, tokens, uid } from "../server/schema";
import { syncInstances } from "./instances";
import { Issue } from "./issue";
import { reflow } from "./layout";
import { isImage, kinds, maxLayers, tokens as readTokens, type Asset, type Board, type Kind, type Project, type Revision, type Token } from "./model";
import { applyTokens, keepModes, resolveTokens, settleTokens } from "./tokens";

const id = () => crypto.randomUUID() as string;
// What can be done to a design, for whoever keeps it: the app on a computer, and the site in the
// browser. It changes the file it is given and knows neither a database nor a server.
export type Keep = (bytes: Uint8Array) => string;
// Everything a pasted design brings along.
export type Art = { id: string; title: string; icon: boolean; bytes: Uint8Array };

export function board(name = 'Page 1'): Board {
  return { id: id(), name, items: [], x: 0, y: 0, zoom: 1 }
}
export function create(name: string, context: string): Project {
  return {
    id: id(),
    name,
    context,
    version: 0,
    updated: Date.now(),
    boards: [board()],
    tokens: [],
    assets: [],
    events: [],
    archived: false,
  }
}
// PNG stores its size at a fixed offset. Everything raster is saved as PNG.
function natural(bytes?: Uint8Array) {
  if (!bytes || bytes[0] !== 0x89 || bytes.length < 24)
    return { w: 316, h: 238 }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const w = view.getUint32(16),
    h = view.getUint32(20)
  const k = Math.min(1, 3000 / Math.max(w, h))
  return {
    w: Math.max(2, Math.round(w * k)),
    h: Math.max(2, Math.round(h * k)),
  }
}
export function saveTokens(p: Project, next: Token[], skip?: Board) {
  try {
    p.tokens = resolveTokens(keepModes(next, p.themes))
  } catch (e) {
    throw new Issue((e as Error).message)
  }
  for (const page of p.boards) {
    if (page === skip) continue
    const items = applyTokens(page.items, p.tokens)
    if (items !== page.items)
      page.items = settleTokens(reflow(page.items, items), p.tokens, true)
  }
}
export function revise(
  keep: Keep,
  p: Project,
  title: string,
  kind: Kind,
  body: string,
  source: string,
  options: {
    bytes?: Uint8Array
    asset?: Asset
    refs?: string[]
    boardId?: string
    newId?: string
  } = {},
) {
  const { bytes, asset, refs, boardId, newId } = options
  if (kind === 'Design tokens')
    try {
      readTokens(body)
    } catch {
      throw new Issue('Invalid design token JSON.')
    }
  if (
    isImage(kind) !== Boolean(bytes) ||
    (!bytes && !body.trim()) ||
    body.length > 150000
  )
    throw new Issue('Invalid content or size.')
  if (newId && p.assets.some((a) => a.id === newId))
    throw new Issue('Asset already exists.', 409)
  const a: Asset = asset ?? {
    id: newId ?? id(),
    title,
    kind,
    deleted: false,
    tags: '',
    folder: '',
    versions: [],
  }
  const r: Revision = { id: id(), body, source, created: Date.now(), refs }
  if (bytes) {
    if (bytes[0] === 60) r.vector = true
    r.file = keep(bytes)
  }
  a.versions.push(r)
  if (!asset) {
    p.assets.push(a)
    const b = p.boards.find((b) => b.id === boardId)
    if (b) {
      if (b.items.length >= maxLayers)
        throw new Issue('Canvas full. Create a new canvas.')
      const n = b.items.length
      b.items.push({
        id: id(),
        asset: a.id,
        x: Math.round((48 - b.x) / b.zoom) + (n % 2) * 352,
        y: Math.round((108 - b.y) / b.zoom) + Math.floor(n / 2) * 280,
        ...natural(bytes),
      })
    }
  }
  return a
}
export function unlistIcon(p: Project, a: Asset) {
  a.unlisted = true
  for (const page of p.boards)
    for (const item of page.items) {
      if (item.asset !== a.id || item.graphic) continue
      item.detached = true
      item.pin ??= a.versions.at(-1)!.id
    }
}
export function placePage(p: Project, page: string, index: number) {
  const moved = p.boards.find((b) => b.id === page && b.mode !== 'paper')
  if (!moved) throw new Issue('Page unavailable.', 404)
  // Old document pages are not in the list anyone sees.
  const rest = p.boards.filter((b) => b !== moved && b.mode !== 'paper')
  rest.splice(index, 0, moved)
  p.boards = [...rest, ...p.boards.filter((b) => b.mode === 'paper')]
  return rest
}
export function removePage(p: Project, id: string) {
  const page = p.boards.find((b) => b.id === id && b.mode !== 'paper')
  if (!page) throw new Issue('Page unavailable.', 404)
  const rest = p.boards.filter((b) => b !== page)
  if (!rest.some((b) => b.mode !== 'paper'))
    throw new Issue('A file needs at least one page.')
  // Instances of components from the deleted page stay as plain layers.
  for (const other of rest)
    if (other.items.some((i) => i.sourceLayer))
      other.items = syncInstances(page.items, [], other.items)
  p.boards = rest
  if (p.thumbnail === page.id) {
    p.thumbnail = undefined
    p.thumbnailLayers = undefined
  }
  return page
}
export function moveLayers(p: Project, from: string, target: string, list: string[]) {
  const a = p.boards.find((v) => v.id === from),
    b = p.boards.find((v) => v.id === target)
  if (!a || !b || a === b || a.mode === 'paper' || b.mode === 'paper')
    throw new Issue('Invalid page.')
  const ids = new Set(list)
  const moved = a.items
    .filter((i) => ids.has(i.id))
    .map((i) => ({
      ...i,
      parentFrame: i.parentFrame && ids.has(i.parentFrame) ? i.parentFrame : undefined,
    }))
  if (moved.length !== ids.size || b.items.some((i) => ids.has(i.id)))
    throw new Issue('Invalid selection.')
  b.items = layout.parse({ ...b, items: [...b.items, ...moved] }).items
  a.items = a.items.filter((i) => !ids.has(i.id))
}

// Undefined when this is nothing one does to the content of a file. `board` is there when only that
// page changed, with only the layers that did.
export function act(p: Project, path: string, input: any, keep: Keep, bytes?: Uint8Array, art: Art[] = []): { event: string; board?: Board } | undefined {
    const a = p.assets.find((a) => a.id === input.asset);
    let event = "";
    switch (path) {
      case "rename":
        p.name = name.parse(input.name);
        event = "File renamed";
        break;
      case "context":
        p.context = text.parse(input.context);
        event = "Context confirmed";
        break;
      case "board":
        p.boards.push({
          ...board(name.parse(input.name)),
          mode: mode.parse(input.mode),
        });
        event = "Canvas created";
        break;
      case "movePage":
        placePage(p, String(input.page), z.number().int().min(0).parse(input.index));
        event = "Pages reordered";
        break;
      case "removeBoard": {
        const page = removePage(p, String(input.board));
        event = "Page deleted · " + page.name;
        break;
      }
      case "moveLayers": {
        moveLayers(
          p,
          String(input.from),
          String(input.target),
          z.array(uid).min(1).parse(input.ids),
        );
        event = "Moved layers";
        break;
      }
      case "layout": {
        const b = layout.parse(input.board);
        const idx = p.boards.findIndex((v) => v.id === b.id);
        const assets = new Map(p.assets.map((a) => [a.id, a]));
        if (
          idx < 0 ||
          (p.boards[idx].mode || "canvas") !== (b.mode || "canvas") ||
          new Set(b.items.map((v) => v.id)).size !== b.items.length ||
          b.items.some(
            (i) => {
              const a = assets.get(i.asset);
              return !i.graphic && (!a || (i.pin && !a.versions.some((r) => r.id === i.pin)));
            },
          )
        )
          throw new Issue("Invalid canvas reference.");
        const changed = b.items;
        if (input.patch !== undefined) {
          const { removed, order } = z.object({
            removed: z.array(uid).max(maxLayers),
            order: z.array(uid).max(maxLayers).optional(),
          }).parse(input.patch);
          const layers = new Map(p.boards[idx].items.map((i) => [i.id, i]));
          for (const id of removed)
            if (!layers.delete(id)) throw new Issue("Unknown layer.");
          for (const i of changed) layers.set(i.id, i);
          if (layers.size > maxLayers) throw new Issue("Canvas layer limit reached.");
          if (order && (order.length !== layers.size || new Set(order).size !== layers.size ||
              order.some((id) => !layers.has(id)))) throw new Issue("Invalid layer order.");
          b.items = order ? order.map((id) => layers.get(id)!) : [...layers.values()];
        }
        // Variables travel with the page being edited but belong to the file.
        // Apply them first so instances on other pages compare current values.
        if (input.board.tokens !== undefined) {
          const next = tokens.parse(input.board.tokens);
          if (input.board.themes !== undefined) {
            const list = themes.parse(input.board.themes);
            if (list.length) p.themes = list;
            else delete p.themes;
          }
          if (JSON.stringify(next) !== JSON.stringify(p.tokens))
            saveTokens(p, next, p.boards[idx]);
        }
        let compact = input.patch !== undefined && input.board.tokens === undefined;
        for (const page of p.boards)
          if (page !== p.boards[idx] && page.items.some((i) => i.sourceLayer)) {
            compact = false;
            page.items = settleTokens(
              syncInstances(p.boards[idx].items, b.items, page.items),
              p.tokens,
              true,
            );
          }
        event = "Canvas saved";
        if (compact) {
          // Inherited themes need the complete frame tree, including unchanged parents.
          const before = b.items;
          b.items = settleTokens(before, p.tokens);
          const updates = new Set(changed.map((i) => i.id));
          const settled = b.items.filter((i, k) => updates.has(i.id) || i !== before[k]);
          p.boards[idx] = b;
          return { event, board: { ...b, items: settled } };
        }
        b.items = settleTokens(b.items, p.tokens);
        p.boards[idx] = b;
        break;
      }
      case "asset": {
        if (input.asset && (!a || a.deleted))
          throw new Issue("Asset unavailable.");
        const kind = a?.kind || z.enum(kinds).parse(input.kind);
        const refs = z
          .array(uid)
          .max(80)
          .parse(input.refs || []);
        if (
          refs.some(
            (id) =>
              !p.assets.some(
                (other) =>
                  other !== a && !other.deleted && other.approved === id,
              ),
          )
        )
          throw new Issue("Choose an approved reference.");
        revise(
          keep,
          p,
          name.parse(input.title),
          kind,
          text.parse(input.body || ""),
          bytes ? "Upload" : "Manual",
          {
            asset: a,
            bytes,
            refs,
            boardId: input.boardId,
            newId: uid.optional().parse(input.newId),
          },
        );
        event = a ? "New revision · " + a.title : "Created · " + input.title;
        break;
      }
      case "importArt": {
        const from = input.from === "code" ? "code" : input.from === "drawing" ? "drawing" : "Figma";
        for (const v of art) {
          const kept = p.assets.find((old) => old.id === v.id);
          // The same drawing was pasted before and went to the trash.
          if (kept) kept.deleted = false;
          else
            revise(keep, p, v.title, v.icon ? "Logo" : "Image", "", from, {
              bytes: v.bytes,
              newId: v.id,
            });
          // Shapes someone drew are no icons of the file.
          const made = p.assets.find((a) => a.id === v.id);
          if (from === "drawing" && made) made.unlisted = true;
        }
        event = from === "drawing" ? "Drew a shape" : "Pasted from " + from;
        break;
      }
      case "convertArtwork": {
        const ids = z.array(uid).min(1).max(100).parse(input.assets);
        for (const key of ids) {
          const image = p.assets.find((v) => v.id === key && !v.deleted);
          if (!image || image.kind !== "Logo" || !image.versions.at(-1)?.vector)
            throw new Issue("Select an SVG icon.");
          image.kind = "Image";
          delete image.unlisted;
          for (const page of p.boards)
            for (const layer of page.items)
              if (layer.asset === key) delete layer.detached;
        }
        event = "Moved SVG artwork to Images";
        break;
      }
      case "removeIcon": {
        if (!a || a.kind !== "Logo" || a.deleted)
          throw new Issue("Icon unavailable.", 404);
        unlistIcon(p, a);
        event = "Removed icon from library";
        break;
      }
      case "metadata":
      case "trash":
      case "approve":
      case "restore": {
        if (!a) throw new Issue("Asset unavailable.", 404);
        if (path === "metadata") {
          a.title = name.parse(input.title);
          a.tags = z.string().max(300).parse(input.tags);
          a.folder = z.string().max(100).parse(input.folder);
          event = "Metadata updated";
        } else if (path === "trash") {
          a.deleted = !a.deleted;
          event = a.deleted ? "Moved to trash" : "Recovered from trash";
        } else {
          const r = a.versions.find((v) => v.id === input.revision);
          if (!r || a.deleted) throw new Issue("Revision unavailable.");
          if (path === "approve") {
            a.approved = r.id;
            event = "Version approved";
          } else {
            a.versions.push({
              ...r,
              id: id(),
              created: Date.now(),
              source: "Restored from " + r.id,
            });
            event = "Restored as draft";
          }
        }
        event += " · " + a.title;
        break;
      }
      default:
        return;
    }
    return { event };
}
