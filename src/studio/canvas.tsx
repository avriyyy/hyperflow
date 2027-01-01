import { desktop } from "../work/desktop";
import { useCamera, inView } from "./camera";
import { reconcile } from "./concurrent";
import { Sheet, type SheetActions } from "./sheet";
import { ExportPanel, exportChoice } from "./export-panel";
import {
  codeText,
  copyToFigma,
  copyPicture,
  outermost,
  svgCode,
  type Work,
} from "./export";
import { Target } from "lucide-react";
import { useCallback, useMemo, type CSSProperties } from "react";
import {
  AgentCursor,
  newStage,
  profileStyle,
  rehearse,
} from "./agent-cursor";
import { AgentAvatar, AgentChip } from "./agent-avatar";
import type { AgentSignal } from "./model";
import { VariantPanel } from "./variant-panel";
import {
  corners,
  type Corners,
} from "./paint";
import { rangeLook, styleAll, takeOver } from "./rich-text";
import { recordVariants, previewVariant } from "./variants";
import {
  applyTokens,
  bind,
  cleanBindings,
  fields,
  mainField,
  settleTokens,
  type TokenField,
} from "./tokens";
import { chooseVariant } from "./instances";
import { fontsReady, loadFonts } from "./fonts";
import { instantiate, detach, swapTree, syncInstances } from "./instances";
import { RotateCcw } from "lucide-react";
import { CanvasGlyph, FrameGlyph } from "./canvas-icons";
import { Notes, CommentsPanel, threadId } from "./comments";
import { maxLayers, maxSize, maxZoom, minZoom, nextZoom, type Thread } from "./model";
import { InkPad, isInk, type Drawn, type Ink } from "./ink";
import { AssetDialog } from "../library/assets";
import { keep as ownLibrary, pieces } from "../library/keep";
import { CanvasTools, toolFor, type ToolName } from "./toolbar";
import { CanvasHelp } from "./canvas-help";
import {
  reflow,
  planDrop,
  prepareDrop,
  reflowNear,
  placeInTree,
  type LayerZone,
  type DropHint,
  autoLayout,
} from "./layout";
import { iconOrder } from "./icon-picker";
import { CanvasMenu, MenuList, type PointMenu } from "./context";
import { ancestors, cuts, frameLookup, parentOf } from "./gestures";
import { enclose, flip, reorder, unframe, type Order } from "./arrange";
import { shapeVector, IconPreview } from "./vector";
import {
  paintOrder,
  bounds,
  contains,
  related,
  resizeItems,
  copyDragTree,
  distances,
  magnetRadius,
  snapResize,
  marquee,
} from "./gestures";
import { LayerRows, layerBranches, layerTree } from "./panels";
import { TokensDock, placesFor } from "./tokens-dock";
import { ComponentsDock, type Library } from "./components-dock";
import { Color as Swatch } from "./fields";
import { Button, Menu, Top, Who } from "../work/parts";
import { keep, kept } from "../work/places";
import type { Brand } from "../work/kind";
import { ArrowRight, ListCollapse, Plug, Redo2, Undo2 } from "lucide-react";
import { Sharing } from "./share";
import {
  Search,
  ChevronsDownUp,
} from "lucide-react";
import { Inspector } from "./inspector";
import { File as PageIcon } from "lucide-react";
import {
  layer,
  imageSize,
} from "./graphics";
import { drawsCode } from "./code-text";
import { encode } from "./editor";
import type { Imported, Picture } from "./figma";
import { Component } from "lucide-react";
import {
  ChevronsUpDown,
  Square,
  Circle,
  Eye,
  EyeOff,
  Ellipsis,
} from "lucide-react";
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type PointerEvent as PE,
} from "react";
import {
  Diamond,
  Image,
  Plus,
  Lock,
  Unlock,
  Copy,
  Group,
  ChevronDown,
  FileText,
} from "lucide-react";
import {
  fileUrl,
  latest,
  type Asset,
  type Board,
  type Project,
  type Graphic,
  type Placement,
  type Token,
} from "./model";
import { buildPrompt } from "./build-prompt";
import { api, Form, go, Modal, projectURL } from "./client";
import { inside, setFocus } from "../work/desk";
import { around } from "../work/crew/hand";
import { mentionSelection, short } from "../work/mention";
import { keepView, viewOf } from "../work/spot";

type Pasted = Omit<Imported, "pictures"> & {
  pictures: (Omit<Picture, "url"> & { url?: string; bytes?: string })[];
};
type DragPointer = Pick<
  PE,
  "clientX" | "clientY" | "altKey" | "shiftKey" | "metaKey" | "ctrlKey"
>;
type Props = {
  mutate: import("./editor").Mutate;
  email: string;
  people: { name: string; email: string }[];
  remoteVersion: number;
  following: string;
  follow: (id: string) => void;
  agents: AgentSignal[];
  memberCount: number;
  photo?: string;
  owner: string;
  // Colors of the project, to start tokens from.
  brand?: Brand;
  // The name of the personal workspace.
  home: string;
  status: string;
  project: Project;
  board: Board;
  switchPage: (id: string, hash?: string) => void;
  save: (b: Board) => void;
  open: (s: string) => void;
  edit: (s: string) => void;
  removePage: (id: string) => Promise<void>;
};
const shelves = ["Layers", "Components", "Tokens"] as const;
type Shelf = (typeof shelves)[number];
// Undo steps of pages that were closed a moment ago, as long as nothing else changed them.
// A step knows the page before and after it. When somebody else changed the page since, only the step itself is taken back.
type Step = { from: Board; to: Board; seen: number };
type History = { past: Step[]; future: Step[] };
const closed = new Map<string, History & { layers: string }>();
const layersOf = (b: Board) => JSON.stringify(b.items);
function recall(b: Board): History {
  const old = closed.get(b.id);
  closed.delete(b.id);
  return old && old.layers === layersOf(b) ? { past: old.past, future: old.future } : { past: [], future: [] };
}
function remember(b: Board, h: History) {
  if (!h.past.length && !h.future.length) return;
  closed.set(b.id, { ...h, layers: layersOf(b) });
  if (closed.size > 8) closed.delete(closed.keys().next().value!);
}
export function Canvas({
  brand,
  following,
  follow,
  remoteVersion,
  agents,
  owner,
  home,
  email,
  people,
  photo,
  memberCount,
  mutate,
  status,
  project,
  board,
  switchPage,
  save,
  open,
  edit,
  removePage,
}: Props) {
  const railKey = "canvas-rails:" + project.id;
  function railVisible(index: number) {
    return (
      innerWidth >= 980 && sessionStorage.getItem(railKey)?.[index] !== "0"
    );
  }
  const [b, set] = useState(board),
    [sel, select] = useState<string[]>([]),
    [pan, hand] = useState(false),
    [inspect, props] = useState(() => railVisible(1));
  const [left, sidebar] = useState(() => railVisible(0));
  useEffect(() => {
    if (innerWidth >= 980)
      sessionStorage.setItem(
        railKey,
        Number(left).toString() + Number(inspect),
      );
  }, [railKey, left, inspect]);
  const url = (view: string) =>
    projectURL(
      project.id,
      view + (view.includes("/") ? "" : "?page=" + board.id),
    );
  const [pagesOpen, openPages] = useState(() => kept("pages:" + project.id, false));
  // What the card at the left shows. It stays while someone moves between pages.
  const [shelf, setShelf] = useState<Shelf>(() => shelves.find((v) => v === sessionStorage.getItem("shelf:" + project.id)) ?? "Layers");
  const [wide, widen] = useState(false);
  function turnTo(to: Shelf) {
    sessionStorage.setItem("shelf:" + project.id, to);
    closeMenus();
    setShelf(to);
  }
  const [space, hold] = useState(false);
  const [measuring, measure] = useState(false);
  const [hot, hover] = useState("");
  const [panning, grabbing] = useState(false);
  const [rectangle, box] = useState<ReturnType<typeof bounds> | null>(null);
  const [pin, place] = useState<{ x: number; y: number } | null>(null);
  const [thread, showThread] = useState("");
  const [pins, showPins] = useState(true);
  const [expanded, expand] = useState<string[]>([]);
  const [comment, note] = useState(false),
    [scale, scaling] = useState(false);
  const icons = project.assets
    .filter((a) => a.kind === "Logo" && !a.deleted && !a.unlisted)
    .sort(iconOrder);
  const tokens = b.tokens || [];
  const assets = useMemo(() => new Map(project.assets.filter((a) => !a.deleted).map((a) => [a.id, a])), [project.assets]);
  const { pagesWithComponents, components, sources, counts } = useMemo(() => {
    const pagesWithComponents = project.boards.map((page) =>
      page.id === b.id ? { ...page, items: b.items, tokens: b.tokens } : page,
    );
    const sources = new Map<string, Board>(), counts = new Map<string, number>();
    const components: Placement[] = [];
    for (const page of pagesWithComponents) for (const i of page.items) {
      if (i.component && i.graphic) {
        sources.set(i.id, page);
        components.push(i);
      }
      if (i.instanceOf) counts.set(i.instanceOf, (counts.get(i.instanceOf) || 0) + 1);
    }
    components.sort((a, b) => a.graphic!.name.localeCompare(b.graphic!.name));
    return { pagesWithComponents, components, sources, counts };
  }, [project.boards, b.id, b.items, b.tokens]);
  const sourcePage = (c: Placement) => sources.get(c.id)!;

  const [editing, write] = useState("");
  const [popup, pop] = useState(""),
    [term, filter] = useState("");
  const [tool, choose] = useState<
    "Frame" | "Text" | "Rectangle" | "Ellipse" | Ink | ""
  >("");
  const picker = useRef<HTMLInputElement>(null);
  const copyKey = "uniflow:layers:" + email;
  type Clip = {
    from: string;
    page: string;
    items: Placement[];
    revisions?: Record<string, string>;
    created: number;
  };
  function readClip(): Clip | undefined {
    try {
      const value = JSON.parse(localStorage.getItem(copyKey) || "null");
      if (value?.items?.length && Date.now() - value.created < 3600000)
        return value;
      if (value && Date.now() - value.created >= 3600000)
        localStorage.removeItem(copyKey);
    } catch {
      return undefined;
    }
    return undefined;
  }
  const [clip, setClip] = useState<Clip>();
  useEffect(() => {
    const read = () => setClip(readClip());
    read();
    const sync = (event: StorageEvent) => {
      if (event.key === copyKey) read();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [copyKey]);
  function copyLayers() {
    const revisions: Record<string, string> = {};
    const parent = frameLookup(b.items);
    const items = selectionTree().map((i) => {
      const asset = !i.graphic ? source(i) : undefined;
      if (asset) revisions[i.id] = i.pin ?? latest(asset).id;
      return {
        ...i,
        parentFrame: parent(i)?.id,
      };
    });
    if (!items.length) return;
    const value = {
      items,
      revisions,
      page: b.id,
      from: project.id,
      created: Date.now(),
    };
    setClip(value);
    copyMark.current = value.created;
    try {
      localStorage.setItem(copyKey, JSON.stringify(value));
    } catch {
      tell("Selection only available on this page");
    }
  }
  // Set by copyLayers so the native copy event can claim the system clipboard.
  const copyMark = useRef(0);
  // Menu commands have no native copy event of their own.
  function copyFromMenu() {
    copyLayers();
    (document.activeElement as HTMLElement | null)?.blur();
    document.execCommand("copy");
  }
  useEffect(() => {
    function ignored(e: ClipboardEvent) {
      const el = e.target as HTMLElement;
      return (
        e.defaultPrevented ||
        !e.clipboardData ||
        !!document.querySelector(
          "dialog[open]",
        ) ||
        /INPUT|TEXTAREA|SELECT/.test(el.tagName) ||
        el.isContentEditable
      );
    }
    function copied(e: ClipboardEvent) {
      const mark = copyMark.current;
      if (ignored(e) || Date.now() - mark > 1500) return;
      copyMark.current = 0;
      e.preventDefault();
      const items = (readClip() || clip)?.items || [];
      e.clipboardData!.setData(
        "text/html",
        '<meta name="uniflow-layers" content="' + mark + '">',
      );
      e.clipboardData!.setData(
        "text/plain",
        items
          .map((i) => i.graphic?.content)
          .filter(Boolean)
          .join("\n"),
      );
    }
    function pasted(e: ClipboardEvent) {
      if (ignored(e)) return;
      const data = e.clipboardData!;
      const html = data.getData("text/html");
      if (html.includes("(figma)")) {
        e.preventDefault();
        void pasteFigma(html);
        return;
      }
      const own = html.includes('name="uniflow-layers"');
      const files = [...data.files].filter(isPicture);
      const text = data.getData("text/plain").trim();
      if (!own && (files.length || text)) {
        e.preventDefault();
        if (files.length) void importFiles(files);
        else if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text))
          void importFiles([
            new window.File([text], "Pasted SVG.svg", {
              type: "image/svg+xml",
            }),
          ]);
        else if (drawsCode(text)) void pasteCode(text);
        else pasteText(text);
        return;
      }
      if (clip?.items.length || readClip()?.items.length) {
        e.preventDefault();
        void pasteLayers();
      }
    }
    window.addEventListener("copy", copied);
    window.addEventListener("cut", copied);
    window.addEventListener("paste", pasted);
    return () => {
      window.removeEventListener("copy", copied);
      window.removeEventListener("cut", copied);
      window.removeEventListener("paste", pasted);
    };
  }, [b, sel, clip, project]);
  const isPicture = (f: File) =>
    /^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type) ||
    /\.(png|jpe?g|webp|svg)$/i.test(f.name);
  function viewCenter() {
    const now = liveBoard.current,
      at = free();
    return { x: (at.x - now.x) / now.zoom, y: (at.y - now.y) / now.zoom };
  }
  function pasteText(value: string) {
    if (b.items.length >= maxLayers) return tell("Canvas layer limit reached");
    const content = value.replace(/\r\n?/g, "\n").slice(0, 6000);
    const lines = content.split("\n");
    const w = Math.min(
      480,
      Math.max(48, ...lines.map((line) => Math.ceil(line.length * 8.4) + 4)),
    );
    const h = Math.min(
      maxSize,
      18 *
        lines.reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 8.4) / w)), 0) +
        4,
    );
    const at = viewCenter();
    const obj = layer(
      "Text",
      Math.round(at.x - w / 2),
      Math.round(at.y - h / 2),
      w,
      h,
      "#202027",
      { content, size: 16, weight: 400 },
    );
    commit({ ...b, items: [...b.items, obj] });
    select([obj.id]);
  }
  // Pictures land at their natural size in one row, centred on the point.
  async function importFiles(files: File[], at = viewCenter()) {
    const list = files.filter(isPicture).slice(0, 20);
    if (!list.length) return tell("Use PNG, JPEG, WebP or SVG images");
    if (importing.current) return;
    if (b.items.length + list.length > maxLayers)
      return tell("Canvas layer limit reached");
    importing.current = true;
    const placed: Placement[] = [];
    let failure = "";
    tell(list.length > 1 ? "Importing images…" : "Importing image…");
    try {
      let left = 0;
      for (const f of list) {
        const svg = f.type === "image/svg+xml" || /\.svg$/i.test(f.name);
        const url = URL.createObjectURL(f);
        const { w, h } = await imageSize(url).finally(() =>
          URL.revokeObjectURL(url),
        );
        const asset = crypto.randomUUID();
        await mutate("asset", {
          newId: asset,
          title:
            f.name.replace(/\.[^.]+$/, "").trim().slice(0, 100) || "Image",
          kind: "Image",
          body: "",
          refs: [],
          ...(svg ? { svg: await f.text() } : { bytes: await encode(f) }),
        });
        placed.push({ id: crypto.randomUUID(), asset, x: left, y: -h / 2, w, h });
        left += w + 24;
      }
    } catch (err) {
      failure = (err as Error).message;
    }
    try {
      if (placed.length) {
        // Let the saved project reach this component before editing on top of it.
        await new Promise((resolve) => setTimeout(resolve, 60));
        const base = liveBoard.current;
        const total = bounds(placed).w;
        const items = placed.map((i) => ({
          ...i,
          x: Math.round(i.x + at.x - total / 2),
          y: Math.round(i.y + at.y),
        }));
        commit({ ...base, items: [...base.items, ...items] }, base);
        select(items.map((i) => i.id));
      }
    } finally {
      importing.current = false;
      tell(failure);
    }
  }
  // Icons and pictures arrive first, then all layers and variables in one step.
  // Answers with what did not come along.
  async function placePasted(from: "Figma" | "code", found: Pasted) {
    let lost = found.missing;
    if (found.arts.length || found.pictures.length) {
      tell(found.pictures.length ? "Loading images…" : "Adding icons…");
      const have = new Set<string>();
      const { placeholder } = await import("./figma");
      const send = async (
        arts: typeof found.arts,
        pictures: typeof found.pictures,
      ) => {
        const next = await mutate("importArt", { arts, pictures, from });
        for (const a of next?.assets || []) if (!a.deleted) have.add(a.id);
      };
      // A request holds a limited amount, so large designs take a few.
      let batch: typeof found.arts = [],
        size = 0;
      for (const art of found.arts) {
        if (size + art.svg.length > 6000000 || batch.length === 1000) {
          await send(batch, []);
          batch = [];
          size = 0;
        }
        batch.push(art);
        size += art.svg.length;
      }
      let pictures: typeof found.pictures = [];
      size = 0;
      for (const p of found.pictures) {
        const more = p.bytes?.length || 0;
        if (pictures.length === 12 || (pictures.length && size + more > 7000000)) {
          await send(batch, pictures);
          batch = [];
          pictures = [];
          size = 0;
        }
        pictures.push(p);
        size += more;
      }
      if (batch.length || pictures.length) await send(batch, pictures);
      const shapes = new Map(found.pictures.map((p) => [p.id, p]));
      found.items = found.items.map((i) => {
        const shape = shapes.get(i.asset);
        if (!shape || have.has(i.asset)) return i;
        lost++;
        return placeholder(i, shape.title, shape);
      });
    }
    await loadFonts(found.items);
    // Let the saved project reach this component before editing on top of it.
    await new Promise((resolve) => setTimeout(resolve, 60));
    const base = liveBoard.current;
    // What a frame cuts off does not count.
    const at = viewCenter(),
      r = bounds(found.items.filter((i) => !i.parentFrame));
    const dx = Math.round(at.x - r.x - r.w / 2),
      dy = Math.round(at.y - r.y - r.h / 2);
    const items = found.items.map((i) => ({ ...i, x: i.x + dx, y: i.y + dy }));
    const known = new Set(base.tokens?.map((t) => t.id));
    const tokens = found.tokens.filter((t) => !known.has(t.id));
    if ((base.tokens?.length || 0) + tokens.length > 500)
      throw Error("This file has no room for the tokens of this design.");
    const next = commit(
      {
        ...base,
        items: [...base.items, ...items],
        ...(tokens.length
          ? { tokens: [...(base.tokens || []), ...tokens] }
          : {}),
      },
      base,
    );
    const ids = new Set(items.map((i) => i.id));
    const roots = next.items.filter((i) => ids.has(i.id) && !i.parentFrame);
    select(roots.map((i) => i.id));
    const area = bounds(roots);
    if (area.w * base.zoom > free().w || area.h * base.zoom > free().h)
      fit(roots, false, next);
    const note = [
      lost &&
        (from === "code"
          ? lost === 1
            ? "1 image or component is shown as a box"
            : lost + " images or components are shown as boxes"
          : lost + (lost === 1 ? " image" : " images") + " could not be loaded"),
      found.fonts.length && "font not available: " + found.fonts.slice(0, 3).join(", "),
      found.skipped && found.skipped + " unsupported layers left out",
    ]
      .filter(Boolean)
      .join(" · ");
    return note && `Pasted from ${from}. ` + note[0].toUpperCase() + note.slice(1);
  }
  // Code that draws something becomes layers. Everything else stays text.
  async function pasteCode(text: string) {
    if (importing.current) return;
    importing.current = true;
    let note = "";
    tell("Reading code…");
    try {
      const [{ readCode, photoShape }, { stableId }, { Unreadable }] = await Promise.all([
        import("./paste-code"),
        import("./figma"),
        import("./jsx"),
      ]);
      const found = await readCode(text, {
        tokens: liveBoard.current.tokens,
        assets: project.assets,
        room: maxLayers - liveBoard.current.items.length,
        busy: tell,
      }).catch((err) => {
        if (err instanceof Unreadable) return err.message + ".";
        if (err instanceof SyntaxError) return "This code has a mistake in it.";
        throw err;
      });
      if (typeof found === "string" || !found.items.length) {
        pasteText(text);
        note =
          "Pasted as text. " +
          (typeof found === "string" ? found : "This code draws nothing.");
        return;
      }
      const pictures: Pasted["pictures"] = [];
      const items = found.items.map((i) => {
        const p = found.photos.find((v) => v.layer === i.id);
        const file = p && found.loaded.get(p.url);
        if (!p || !file) return i;
        const shape = { ...photoShape(i), w: i.w, h: i.h, mode: p.fit, scale: 1, turn: 0 };
        const id = stableId(JSON.stringify([p.url, file.bytes.length, shape]));
        if (!pictures.some((v) => v.id === id))
          pictures.push({ id, title: p.title || "Image", bytes: file.bytes, ...shape });
        const { rotation, opacity } = i.graphic!;
        return {
          ...i,
          asset: id,
          graphic: undefined,
          presentation: {
            ...i.presentation,
            ...(rotation ? { angle: rotation } : {}),
            ...(opacity < 1 ? { alpha: opacity } : {}),
          },
        };
      });
      const missing =
        found.missing + found.photos.filter((p) => !found.loaded.has(p.url)).length;
      note = await placePasted("code", { ...found, items, pictures, missing, skipped: 0 });
    } catch (err) {
      note = (err as Error).message;
    } finally {
      importing.current = false;
      tell(note);
    }
  }
  // Reads a selection copied in Figma: layers, icons, pictures and variables
  // arrive together and leave with one undo.
  async function pasteFigma(html: string) {
    if (importing.current) return;
    importing.current = true;
    let note = "";
    tell("Reading Figma design…");
    try {
      const figma = await import("./figma");
      const found = figma.importFigma(
        figma.openClipboard(html),
        liveBoard.current.tokens,
        maxLayers - liveBoard.current.items.length,
      );
      if (!found.items.length)
        throw Error(
          found.skipped
            ? "Nothing in this Figma selection can be edited here."
            : "This Figma selection is empty.",
        );
      note = await placePasted("Figma", found);
    } catch (err) {
      note = (err as Error).message;
    } finally {
      importing.current = false;
      tell(note);
    }
  }
  const importing = useRef(false);
  const liveBoard = useRef(b);
  liveBoard.current = b;
  // `piece` is a part from the own library, which is not in another file.
  async function pasteLayers(dest?: { x: number; y: number }, replace = false, piece?: Clip) {
    const activeClip = piece ?? (clip || readClip());
    if (!activeClip || importing.current) return;
    try {
      let items = activeClip.items;
      if (
        items.length + b.items.length - (replace ? selectionTree().length : 0) >
        maxLayers
      )
        throw Error("Canvas layer limit reached");
      if (activeClip.from !== project.id) {
        const refs = new Map<
          string,
          { asset: string; version: string; target: string }
        >();
        items = items.map((i) => {
          if (i.graphic)
            return { ...i, instanceOf: undefined, sourceLayer: undefined };
          const version = activeClip.revisions?.[i.id] ?? i.pin;
          if (!version) throw Error("Image version unavailable");
          if (!refs.has(version))
            refs.set(version, {
              asset: i.asset,
              version,
              target: crypto.randomUUID(),
            });
          return { ...i, asset: refs.get(version)!.target, pin: undefined };
        });
        if (refs.size) {
          importing.current = true;
          await mutate("importLayers", {
            from: activeClip.from,
            ...(piece && { piece: true }),
            refs: [...refs.values()],
          });
          if (
            liveBoard.current.items !== b.items &&
            JSON.stringify(liveBoard.current.items) !== JSON.stringify(b.items)
          )
            throw Error("Canvas changed. Paste again.");
        }
      }
      if (activeClip.from !== project.id || activeClip.page !== b.id) {
        const ids = new Set(items.map((i) => i.id));
        items = items.map((i) =>
          i.parentFrame && ids.has(i.parentFrame)
            ? i
            : { ...i, parentFrame: undefined, explicitParent: true },
        );
        if (!dest) {
          const r = bounds(items),
            el = view.current!;
          dest = {
            x: (free().x - b.x) / b.zoom - r.w / 2,
            y: (free().y - b.y) / b.zoom - r.h / 2,
          };
        }
      }
      duplicate(items, dest, replace);
    } catch (err) {
      tell((err as Error).message);
    } finally {
      importing.current = false;
    }
  }
  const fromLibrary = (dest?: { x: number; y: number }) =>
    pieces.open({
      kind: "design",
      take: async (card) => pasteLayers(dest, false, { ...(await api<Omit<Clip, "created">>("shelf/" + card.id + "/layers")), created: Date.now() }),
    });
  function closeMenus() {
    showOptions(undefined);
    showSwap(undefined);
    openPageMenu(undefined);
    pop("");
  }
  function arm(kind: typeof tool) {
    place(null);
    showThread("");
    hover("");
    closeMenus();
    choose(kind);
    hand(false);
    scaling(false);
    note(false);
  }
  function pickTool(to: ToolName) {
    if (to === "Image") return picker.current!.click();
    if (to === "Comment") {
      arm("");
      note(!comment);
      props(!narrow() || comment);
      if (narrow()) sidebar(false);
      return;
    }
    arm(to === "Move" || to === "Hand" || to === "Scale" ? "" : to);
    hand(to === "Hand");
    scaling(to === "Scale");
  }
  const toolNow: ToolName = comment ? "Comment" : pan ? "Hand" : scale ? "Scale" : tool || "Move";
  // A drawing arrives as an SVG that has a color and a stroke of its own, but
  // stays out of the icons of the file.
  async function keepInk(kind: Ink, d: Drawn) {
    if (liveBoard.current.items.length >= maxLayers) return tell("Canvas layer limit reached");
    arm("");
    const asset = crypto.randomUUID();
    try {
      await mutate("importArt", { arts: [{ id: asset, title: kind, icon: true, svg: d.svg }], pictures: [], from: "drawing" });
      // Let the saved project reach this component before editing on top of it.
      await new Promise((resolve) => setTimeout(resolve, 60));
      const base = liveBoard.current;
      const i: Placement = { id: crypto.randomUUID(), asset, x: Math.round(d.x), y: Math.round(d.y), w: Math.max(1, Math.round(d.w)), h: Math.max(1, Math.round(d.h)), presentation: { ratio: false } };
      commit({ ...base, items: [...base.items, i] }, base);
      select([i.id]);
    } catch (err) {
      tell((err as Error).message);
    }
  }
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (
        !(e.target as HTMLElement).closest(
          ".canvas-help,.canvas-menu,dialog",
        )
      ) {
        closeMenus();
        at(null);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  const [library, openLibrary] = useState(false);
  const [iconDialog, showIconDialog] = useState<{ a: Asset; action: string }>();
  function usage(a: Asset) {
    return project.boards.reduce(
      (n, page) =>
        n +
        (page.id === b.id ? b : page).items.filter(
          (i) => i.asset === a.id && !i.detached,
        ).length,
      0,
    );
  }
  async function iconAction(a: Asset, action: string) {
    try {
      if (action === "Move to images") {
        await mutate("convertArtwork", { assets: [a.id] });
        tell("Moved to images");
        return;
      }
      if (action === "Copy name") {
        await navigator.clipboard.writeText(a.title);
        tell("Name copied");
        return;
      }
      if (action === "Copy SVG") {
        const response = await fetch(fileUrl(latest(a).file!));
        if (!response.ok) throw Error("Could not load SVG");
        await navigator.clipboard.writeText(await response.text());
        tell("SVG copied");
        return;
      }
      showIconDialog({ a, action });
    } catch (err) {
      tell((err as Error).message);
    }
  }
  const [renaming, rename] = useState("");
  const [pageMenu, openPageMenu] = useState<{
    id: string;
    x: number;
    y: number;
  }>();
  const [doomedPage, doomPage] = useState("");
  const canvasPages = project.boards.filter((v) => v.mode !== "paper");
  function turnPage(step: number) {
    const next =
      canvasPages[canvasPages.findIndex((v) => v.id === b.id) + step];
    if (next) switchPage(next.id);
  }

  const narrow = () => innerWidth < 980;
  useEffect(() => {
    const breakpoint = window.matchMedia("(min-width:980px)");
    function reset() {
      if (!document.querySelector("dialog[open]")) closeMenus();
      props(railVisible(1));
      sidebar(railVisible(0));
    }
    breakpoint.addEventListener("change", reset);
    return () => breakpoint.removeEventListener("change", reset);
  }, []);
  function source(i: Placement): Asset | undefined {
    if (!i.graphic)
      return assets.get(i.asset);
    return {
      id: i.id,
      title: i.graphic.name,
      kind: "Note",
      tags: "",
      folder: "",
      deleted: false,
      versions: [
        { id: i.id, body: i.graphic.content, created: 0, source: "Layer" },
      ],
    };
  }
  function editLayer(i: Placement) {
    if (!i.graphic) {
      edit(i.asset);
      return;
    }
    select([i.id]);
    if (i.graphic.type === "Text" && !i.locked) write(i.id);
  }
  function toggleLeft() {
    closeMenus();
    sidebar(!left);
    if (narrow()) props(false);
  }
  // Without a selection the card on the right is about the canvas, and it is folded.
  const [canvasOpen, openCanvas] = useState(false);
  const rightOpen = comment || sel.length ? inspect : canvasOpen;
  function toggleRight() {
    closeMenus();
    if (!comment && !sel.length) openCanvas(!canvasOpen);
    else props(!inspect);
    if (narrow()) sidebar(false);
  }
  // Listens on the document, so the keys of the workspace around it come after. It
  // stays the same listener: React answers a key there first, and one that is
  // replaced at that moment would miss the key.
  const onKey = useRef<(e: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current?.(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (e.key === "Escape") follow("");
      if (
        document.querySelector("dialog[open]") ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      )
        return;
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.defaultPrevented &&
        !(e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        const out =
          e.key === "-" ||
          e.key === "_" ||
          e.code === "Minus" ||
          e.code === "NumpadSubtract";
        if (out || e.key === "+" || e.key === "=" || e.code === "NumpadAdd") {
          e.preventDefault();
          follow("");
          zoom(nextZoom(b.zoom, out ? -1 : 1));
          return;
        }
      }
      if (e.key === "Alt" || e.key === "Shift") {
        if (e.key === "Alt") measure(true);
        if (!e.repeat) updateDragKeys(e);
        return;
      }
      if (
        (e.key === "F2" ||
          (e.code === "KeyR" &&
            (e.ctrlKey || e.metaKey) &&
            !e.shiftKey &&
            !e.altKey)) &&
        item?.graphic &&
        !item.locked
      ) {
        e.preventDefault();
        startRename(item);
        return;
      }
      if (
        !e.defaultPrevented &&
        !(e.target as HTMLElement).closest?.(
          ".infinite,[role=menu],.file-menu,.branch-panel,.comments-panel,[contenteditable=true]",
        ) &&
        editKey(e)
      )
        return;
      if (e.key === "PageUp" || e.key === "PageDown") {
        e.preventDefault();
        turnPage(e.key === "PageUp" ? -1 : 1);
        return;
      }
      const chord = [
        e.ctrlKey || e.metaKey ? "Ctrl" : "",
        e.altKey ? "Alt" : "",
        e.shiftKey ? "Shift" : "",
        e.code.replace(/^Key/, ""),
      ]
        .filter(Boolean)
        .join("+");
      const shortcuts: Record<string, string> = {
        "Ctrl+K": "Command menu",
        "Shift+C": "Show/Hide comments",
        Slash: "Cursor chat",
        "Ctrl+Alt+B": "Detach instance",
        "Ctrl+Alt+K": "Create component",
        "Ctrl+Shift+C": "Copy as PNG",
        "Ctrl+Alt+C": "Copy styles",
        "Ctrl+Alt+V": "Paste styles",
        "Ctrl+Shift+R": "Paste to replace",
        "Ctrl+Shift+V": "Paste over selection",
        "Ctrl+Shift+H": "Hide",
        "Ctrl+Shift+L": "Lock",
        "Ctrl+Shift+BracketRight": "Bring to front",
        "Ctrl+BracketRight": "Bring forward",
        "Ctrl+BracketLeft": "Send backward",
        "Ctrl+Shift+BracketLeft": "Send to back",
        "Shift+H": "Flip horizontal",
        "Shift+V": "Flip vertical",
        "Ctrl+B": "Bold",
        "Ctrl+I": "Italic",
        "Ctrl+U": "Underline",
        "Ctrl+Shift+X": "Strikethrough",
        "Ctrl+G": "Frame selection",
        "Ctrl+Shift+G": "Unframe selection",
        "Shift+A": "Add auto layout",
        "Alt+Shift+A": "Remove auto layout",
      };
      if (
        shortcuts[chord] &&
        (item || ["Ctrl+K", "Shift+C", "Slash"].includes(chord))
      ) {
        e.preventDefault();
        void runCommand(shortcuts[chord]);
        return;
      }
      if (e.code === "Space" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        hold(true);
        return;
      }
      if (e.key === "Escape") {
        at(null);
        if (drag.current) {
          if (drag.current.mode === "pan") camera.finish(true);
          translate(undefined);
          if (drag.current.copying) select(drag.current.originalSelection!);
          set(drag.current.board);
          drag.current = null;
          hintDrop(undefined);
          box(null);
          grabbing(false);
        }
        closeMenus();
        arm("");
        return;
      }
      const wanted = toolFor(e);
      if (wanted) {
        e.preventDefault();
        pickTool(wanted);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ["=", "+", "-", "0"].includes(e.key)) {
        e.preventDefault();
        zoom(e.key === "0" ? 1 : nextZoom(b.zoom, e.key === "-" ? -1 : 1));
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          undo(e.shiftKey);
          return;
        }
        if (e.key.toLowerCase() === "d") {
          e.preventDefault();
          if (item) duplicate();
          return;
        }
        if (e.key.toLowerCase() === "a") {
          e.preventDefault();
          select(layers.map((v) => v.i.id));
          return;
        }
        if (["c", "x"].includes(e.key.toLowerCase())) {
          copyLayers();
          if (e.key.toLowerCase() === "x") remove();
          return;
        }
        // Ctrl+V is handled by the paste event, which can read the clipboard.
        if (e.key.toLowerCase() === "f" && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          sidebar(true);
          if (narrow()) props(false);
          turnTo("Layers");
          filter("");
          requestAnimationFrame(() => layerSearch.current?.focus());
          return;
        }
        if (e.key === ",") {
          e.preventDefault();
          // A real link lets the workspace save pending edits before leaving.
          const link = document.createElement("a");
          link.href = "/app/settings/workspace";
          document.body.append(link);
          link.click();
          link.remove();
          return;
        }
        if (e.code === "Backslash") {
          e.preventDefault();
          sidebar(!(left || inspect));
          props(!(left || inspect) && !narrow());
        }
      } else if (e.key === "0" || (e.shiftKey && e.code === "Digit1")) {
        fit();
      } else if (e.shiftKey && e.code === "Digit2" && item) {
        fit(selected);
      } else if (e.shiftKey && e.code === "Digit0") {
        zoom(1);
      } else if (e.key.toLowerCase() === "n") {
        nextFrame(e.shiftKey ? -1 : 1);
      } else if (e.key === "i" && item?.graphic && !item.locked) {
        void pickColor();
      }
    }
    onKey.current = shortcuts;
    const release = (e: KeyboardEvent) => {
      if (e.code === "Space") hold(false);
      if (e.key === "Alt") measure(false);
      if (e.key === "Alt" || e.key === "Shift") updateDragKeys(e);
    };
    const reset = () => {
      hold(false);
      measure(false);
    };
    window.addEventListener("keyup", release);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", reset);
    };
  }, [left, inspect, b, sel, clip]);
  const [widths, width] = useState([276, 268]),
    [context, at] = useState<PointMenu | null>(null);
  // The table of tokens is wide, but leaves room for the tools at the bottom.
  const leftWidth = wide ? Math.max(widths[0], Math.min(460, innerWidth - 800)) : widths[0];
  const layerSearch = useRef<HTMLInputElement>(null);
  // The inner border of a card changes how wide it is.
  function edge(index: number) {
    return (
      <div
        className="d-edge"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const card = e.currentTarget.parentElement!.getBoundingClientRect();
          const size = Math.max(index ? 236 : 268, Math.min(420, index ? card.right - e.clientX : e.clientX - card.left));
          width((w) => w.map((n, i) => (i === index ? size : n)));
        }}
      />
    );
  }
  const view = useRef<HTMLDivElement>(null);
  // The part of the canvas no card lies on.
  function free() {
    const el = view.current!,
      l = left && !narrow() ? leftWidth + 8 : 0,
      r = inspect && !narrow() ? widths[1] + 8 : 0;
    const w = Math.max(200, el.clientWidth - l - r);
    return { l, w, h: el.clientHeight, x: l + w / 2, y: el.clientHeight / 2 };
  }
  const [firstStage] = useState(newStage);
  // The board from the server, which arrives together with the signals.
  const stage = rehearse(firstStage, agents, board);
  // Layers that were already there glide to what an agent made of them.
  const live = useRef<HTMLDivElement>(null);
  const beat = Date.now() - stage.beat < 500 ? stage.beat : undefined;
  useEffect(() => {
    if (!beat) return;
    const t = setTimeout(
      () =>
        live.current
          ?.querySelectorAll("[data-glide]")
          .forEach((e) => e.removeAttribute("data-glide")),
      520,
    );
    return () => clearTimeout(t);
  }, [beat]);
  const watching = agents.find((a) => a.id === following);
  const chipFor = watching ?? [...agents].sort((a, b) => b.at - a.at)[0];
  const track = useCallback((x: number, y: number) => {
    const canvas = view.current;
    if (!canvas || drag.current) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    set((prev) => {
      const px = prev.x + x * prev.zoom,
        py = prev.y + y * prev.zoom;
      if (Math.abs(px - w / 2) < w * 0.23 && Math.abs(py - h / 2) < h * 0.22)
        return prev;
      return { ...prev, x: w / 2 - x * prev.zoom, y: h / 2 - y * prev.zoom };
    });
  }, []);
  // The agents that work on a page. Someone knows which page they are on themselves.
  function pagePeople(id: string) {
    const here = agents.filter((a) => a.page === id);
    if (!here.length) return null;
    return (
      <i className="page-people" title={here.map((a) => a.name).join(", ")}>
        {here.slice(0, 3).map((a) => (
          <AgentAvatar key={a.id} agent={a} page />
        ))}
        {here.length > 3 && <i data-initial={"+" + (here.length - 3)} />}
      </i>
    );
  }
  const history = useRef(useState(() => recall(board))[0]);
  useEffect(() => () => remember(liveBoard.current, history.current), []);
  const componentDrag = useRef<Placement[]>([]);
  function instanceOf(source: Placement) {
    return instantiate(sourcePage(source), source, source);
  }
  const layerDrag = useRef<string[]>([]);
  const [rowDrop, markRow] = useState<{ id: string; zone: LayerZone }>();
  const nest = rowDrop?.zone === "inside" ? rowDrop.id : undefined;
  useEffect(() => {
    if (!nest || expanded.includes(nest)) return;
    const timer = setTimeout(() => expand((v) => [...v, nest]), 500);
    return () => clearTimeout(timer);
  }, [nest, expanded]);
  function dragLabel(e: React.DragEvent, label: string) {
    const chip = document.createElement("div");
    chip.className = "layer-drag-chip";
    const icon = e.currentTarget.querySelector("svg,img");
    if (icon) chip.append(icon.cloneNode(true));
    chip.append(label);
    document.body.append(chip);
    e.dataTransfer.setDragImage(chip, -10, -10);
    requestAnimationFrame(() => chip.remove());
  }
  function iconInstance(asset: string, x: number, y: number): Placement {
    return {
      id: crypto.randomUUID(),
      asset,
      x: x - 16,
      y: y - 16,
      w: 32,
      h: 32,
    };
  }
  function startIconDrag(e: React.DragEvent, asset: string, label: string) {
    if (b.items.length >= maxLayers) {
      e.preventDefault();
      tell("Canvas layer limit reached");
      return;
    }
    const instance = iconInstance(asset, 0, 0);
    instance.explicitParent = true;
    componentDrag.current = [instance];
    layerDrag.current = [instance.id];
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/x-uniflow-icon", asset);
    dragLabel(e, label);
  }
  function endLayerDrag() {
    markRow(undefined);
    componentDrag.current = [];
    layerDrag.current = [];
    hintDrop(undefined);
  }
  function sidebarDrop(e: React.DragEvent, apply: boolean, frame?: Placement) {
    const ids = layerDrag.current;
    if (!ids.length || !view.current) return;
    if (componentDrag.current.length) e.dataTransfer.dropEffect = "copy";
    const originals = b.items.concat(componentDrag.current);
    if (frame) {
      hintDrop(undefined);
      const rect = e.currentTarget.getBoundingClientRect();
      const y = (e.clientY - rect.top) / rect.height;
      const zone: LayerZone =
        frame.graphic?.type === "Frame" && y >= 0.25 && y <= 0.75
          ? "inside"
          : y < 0.5
            ? "above"
            : "below";
      const parent = zone === "inside" ? frame : parentOf(frame, b.items);
      if (
        ids.includes(frame.id) ||
        parent?.locked ||
        parent?.hidden ||
        (parent && ids.includes(parent.id))
      ) {
        markRow(undefined);
        return;
      }
      e.preventDefault();
      if (!apply) {
        if (rowDrop?.id !== frame.id || rowDrop.zone !== zone)
          markRow({ id: frame.id, zone });
        return;
      }
      const items = placeInTree(originals, ids, frame, zone);
      if (componentDrag.current.length)
        select(
          componentDrag.current.filter((i) => !i.parentFrame).map((i) => i.id),
        );
      endLayerDrag();
      if (items !== originals) commit({ ...b, items });
      if (parent) expand((v) => [...new Set([...v, parent.id])]);
      return;
    }
    markRow(undefined);
    e.preventDefault();
    const rect = view.current.getBoundingClientRect();
    const point = {
      x: (e.clientX - rect.left - b.x) / b.zoom,
      y: (e.clientY - rect.top - b.y) / b.zoom,
    };
    const group = originals.filter((i) => ids.includes(i.id));
    const area = bounds(group);
    const moved = originals.map((i) =>
      ids.includes(i.id)
        ? {
            ...i,
            x: i.x + point.x - area.x - area.w / 2,
            y: i.y + point.y - area.y - area.h / 2,
          }
        : i,
    );
    const plan = planDrop(originals, moved, ids, point, undefined, {
      zoom: b.zoom,
    });
    if (!apply) {
      hintDrop(plan.hint);
      return;
    }
    if (componentDrag.current.length)
      select(group.filter((i) => !i.parentFrame).map((i) => i.id));
    endLayerDrag();
    commit({ ...b, items: plan.items });
    if (plan.hint?.frame)
      expand((v) => [...new Set([...v, plan.hint!.frame!.id])]);
  }
  const [dropHint, hintDrop] = useState<DropHint>();
  const [offset, translate] = useState<{x: number; y: number}>();
  const drag = useRef<{
    index?: ReturnType<typeof prepareDrop>;
    // Where it would land, and the order of the layers after that.
    place?: string;
    order?: Placement[];
    line?: DropHint["line"];
    result?: () => Placement[];
    last?: DragPointer;
    originalSelection?: string[];
    clickSelection?: string[];
    copies?: ReturnType<typeof copyDragTree>;
    copying?: boolean;
    board: Board;
    edge?: string;
    area?: ReturnType<typeof bounds>;
    drawing?: Placement;
    mode: string;
    x: number;
    y: number;
    ids: string[];
  } | null>(null);
  const picked = useMemo(() => new Set(sel), [sel]);
  const selected = useMemo(() => b.items.filter((i) => picked.has(i.id) && (i.graphic || assets.has(i.asset))), [b.items, picked, assets]),
    item = selected[0];
  // A task for an agent takes along what is selected here.
  useEffect(() => {
    setFocus({ file: project.id, part: b.id, ids: selected.map((i) => i.id), names: selected.map((i) => i.graphic?.name || source(i)!.title) });
  }, [project.id, b.id, selected]);
  useEffect(() => () => setFocus(), [project.id]);
  // What an @ in a message to an agent finds in here. Without a word: the artboards.
  useEffect(() => {
    inside.find = (q) => b.items
      .filter((i) => i.graphic?.name && (q ? i.graphic.name.toLowerCase().includes(q) : i.graphic.type === "Frame" && !i.parentFrame))
      .slice(0, 40)
      .map((i) => ({ spot: { file: project.id, part: b.id, ids: [i.id], name: short(i.graphic!.name) }, hint: i.graphic!.type === "Frame" && !i.parentFrame ? "Artboard" : i.graphic!.type }));
    inside.empty = () => !project.boards.some((v) => v.items.length);
    return () => void (inside.find = inside.empty = undefined);
  }, [project.id, b.id, b.items]);
  useEffect(() => {
    inside.picked = () => {
      const boxes = [...document.querySelectorAll(".infinite .selection-box")].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
      const box = around(boxes);
      return box ? { box, always: false, word: selected.length > 1 ? selected.length + " layers" : "layer" } : undefined;
    };
    return () => void (inside.picked = undefined);
  }, [selected]);
  useEffect(() => {
    const box = (e?: Element | null) => {
      const r = e?.getBoundingClientRect();
      return r?.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : undefined;
    };
    inside.room = () => box(view.current);
    inside.where = (s) => (s.ids ?? []).flatMap((id) => box(view.current?.querySelector('[data-placement="' + CSS.escape(id) + '"]')) ?? []);
    return () => void (inside.room = inside.where = undefined);
  }, []);
  const [libraryDelete, deleteMain] = useState<Placement>();
  const [options, showOptions] = useState<{ x: number; y: number }>();
  const [swap, showSwap] = useState<{ x: number; y: number }>();
  const [componentQuery, queryComponent] = useState("");
  const masterFor = (i: Placement) =>
    components.find((c) => c.id === (i.component ? i.id : i.instanceOf));
  const main = item && masterFor(item);
  const instances = selected.filter(
    (i) => i.instanceOf && i.instanceOf === item?.instanceOf,
  );
  const pageUses = (c: Placement) =>
    b.items.filter((i) => i.instanceOf === c.id);
  const totalUses = (c: Placement) => counts.get(c.id) || 0;
  function pageClick(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (id !== b.id) switchPage(id);
    else follow("");
  }
  function goMain(c: Placement) {
    const page = sourcePage(c);
    if (page.id !== b.id) {
      switchPage(page.id, "nodeId=" + c.id);
      return;
    }
    select([c.id]);
    fit([c], false);
  }
  function selectUses(c: Placement) {
    const list = pageUses(c);
    if (!list.length) {
      tell("No instances on this page");
      return;
    }
    select(list.map((i) => i.id));
    fit(list, false);
  }
  function placeComponent(c: Placement, choices?: Record<string, string>) {
    const mid = viewCenter();
    const copies = instantiate(sourcePage(c), c, { x: mid.x - c.w / 2, y: mid.y - c.h / 2 });
    if (copies.length + b.items.length > maxLayers)
      return tell("Canvas layer limit reached");
    const root = copies.find((i) => i.instanceOf === c.id)!;
    let items = [...b.items, ...copies];
    if (choices) items = chooseVariant(items, root, sourcePage(c), c, choices);
    commit({ ...b, items: reflow(b.items, items) });
    select([root.id]);
  }
  const lib: Library = {
    components,
    icons,
    page: sourcePage,
    uses: totalUses,
    here: (c) => pageUses(c).length,
    place: placeComponent,
    goMain,
    selectUses,
    rename: (c, name) => void changeMain(c, name).catch((err) => tell(err.message)),
    remove: deleteMain,
    create: selected.length === 1 && item?.graphic && !item.instanceOf && !item.component ? () => patch({ component: true }) : undefined,
    drag(e, c) {
      componentDrag.current = instanceOf(c);
      layerDrag.current = componentDrag.current.map((v) => v.id);
      e.dataTransfer.effectAllowed = "copy";
      e.dataTransfer.setData("application/x-uniflow-component", c.id);
      dragLabel(e, c.graphic!.name);
    },
    dragIcon: (e, a) => startIconDrag(e, a.id, a.title),
    dragEnd: endLayerDrag,
    iconUses: usage,
    iconOn: (a) => selected.some((i) => i.asset === a.id && !i.detached),
    placeIcon(a) {
      if (b.items.length >= maxLayers) return tell("Canvas layer limit reached");
      const mid = viewCenter(),
        instance = iconInstance(a.id, mid.x, mid.y);
      commit({ ...b, items: [...b.items, instance] });
      select([instance.id]);
    },
    findIcon(a) {
      const list = b.items.filter((i) => i.asset === a.id && !i.detached);
      if (!list.length) return tell("Not on this page");
      select(list.map((i) => i.id));
      fit(list, false);
    },
    iconAct: (a, action) => void iconAction(a, action),
    addIcon: pop,
    shape: ["Rectangle", "Ellipse", "Frame"].includes(item?.graphic?.type || ""),
  };
  async function changeMain(c: Placement, name?: string) {
    const page = sourcePage(c);
    const items = page.items.map((i) =>
      i.id === c.id
        ? name
          ? { ...i, graphic: { ...i.graphic!, name } }
          : { ...i, component: false }
        : i,
    );
    if (page.id === b.id) commit({ ...b, items });
    else await mutate("layout", { board: { ...page, items } });
  }
  function replaceInstances(c: Placement, reset = false) {
    showSwap(undefined);
    if (!main || !instances.length) return;
    const oldPage = sourcePage(main),
      newPage = sourcePage(c);
    let items = b.items;
    for (const target of instances) {
      if (target.locked || !items.includes(target)) continue;
      if (
        newPage.id === b.id &&
        related(items, [target.id]).some((i) => i.id === c.id)
      )
        return tell("Cannot swap with a nested component");
      items = swapTree(items, target, newPage, c, oldPage, reset);
    }
    if (items.length > maxLayers) return tell("Canvas layer limit reached");
    commit({ ...b, items: reflow(items, items) });
  }
  function openSwap(x: number, y: number) {
    queryComponent("");
    showSwap({ x, y });
  }
  const inSelection = useMemo(() => {
    const frames = selected.filter((i) => i.graphic?.type === "Frame");
    return b.items.filter(
    (v) =>
      v.graphic &&
      !v.hidden &&
      (picked.has(v.id) || frames.some(
        (i) =>
          (i.graphic?.type === "Frame" &&
            v.x >= i.x &&
            v.y >= i.y &&
            v.x + v.w <= i.x + i.w &&
            v.y + v.h <= i.y + i.h),
      )),
    );
  }, [b.items, selected, picked]);
  const palette = [
    ...new Set(
      inSelection.flatMap((v) => [
        ...(v.graphic!.noFill ? [] : [v.graphic!.fill]),
        ...(v.graphic!.spans?.flatMap((s) => s.fill ?? []) ?? []),
      ]),
    ),
  ];
  const uses = (i: Placement, color: string) =>
    i.graphic?.fill === color || !!i.graphic?.spans?.some((s) => s.fill === color);
  const src = item ? source(item) : undefined;
  // View changes belong to this browser. They must never write a stale layer tree.
  function rememberView({ x, y, zoom }: Pick<Board,"x"|"y"|"zoom">) {
    keepView(project.id, { x, y, zoom }, board.id);
  }
  const inFree = (r: ReturnType<typeof bounds>, at: Board) => {
    const { l, w, h } = free();
    return r.x * at.zoom + at.x >= l && (r.x + r.w) * at.zoom + at.x <= l + w && r.y * at.zoom + at.y >= 0 && (r.y + r.h) * at.zoom + at.y <= h - 70;
  };
  const initial = useRef(board);
  useLayoutEffect(() => {
    repeatStep.current = null;
  }, [remoteVersion]);
  useLayoutEffect(() => {
    if (!drag.current) {
      const el = view.current!;
      const camera = board === initial.current && viewOf(project.id, board.id);
      if (camera && board === initial.current) {
        set({ ...board, ...camera });
        return;
      }
      if (
        (board === initial.current ||
          (remoteVersion === project.version &&
            !b.items.length &&
            board.items.some((i) => i.graphic?.type === "Frame"))) &&
        board.items.length &&
        !inFree(bounds(board.items), board)
      )
        fit(board.items, false, board, el.clientWidth < 680 ? 1.4 : Math.max(board.zoom, 0.1));
      else if (board !== initial.current)
        set((current) => ({
          ...board,
          x: current.x,
          y: current.y,
          zoom: current.zoom,
        }));
      else set(board);
    }
  }, [board]);
  useEffect(() => {
    let width = innerWidth;
    function resizeCanvas() {
      if (width === innerWidth) return;
      width = innerWidth;
      if (!drag.current && view.current && view.current.clientWidth < 680)
        fit(b.items, false);
    }
    window.addEventListener("resize", resizeCanvas);
    return () => window.removeEventListener("resize", resizeCanvas);
  }, [b]);
  // The middle stays in the middle when a panel next to the canvas opens or closes.
  useEffect(() => {
    const el = view.current!;
    let was = el.clientWidth;
    const seen = new ResizeObserver(() => {
      const by = (el.clientWidth - was) / 2;
      was = el.clientWidth;
      if (by && was >= 680 && !drag.current) set((now) => ({ ...now, x: now.x + by }));
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  function align(axis: "x" | "y", factor: number) {
    const dim = axis === "x" ? "w" : "h";
    const start = Math.min(...selected.map((i) => i[axis])),
      end = Math.max(...selected.map((i) => i[axis] + i[dim]));
    const target =
      selected.length === 1
        ? ((axis === "x"
            ? view.current!.clientWidth
            : view.current!.clientHeight) *
            factor -
            b[axis]) /
          b.zoom
        : start + (end - start) * factor;
    commit({
      ...b,
      items: b.items.map((i) =>
        picked.has(i.id) && !i.locked
          ? { ...i, [axis]: Math.round(target - factor * i[dim]) }
          : i,
      ),
    });
  }
  function commit(next: Board, before = b) {
    if (next === before) return before;
    if (next.items !== before.items) {
      repeatStep.current = null;
      // A new variable value is not an edit of the variant on display.
      const from =
        next.tokens === before.tokens
          ? before.items
          : applyTokens(before.items, next.tokens);
      let items = recordVariants(from, settleTokens(next.items, next.tokens));
      if (items.some((i) => i.sourceLayer))
        items = settleTokens(syncInstances(from, items, items), next.tokens);
      next = { ...next, items };
    }
    if (
      next.items.length !== before.items.length &&
      next.items.some(
        (i) =>
          i.presentation?.width ||
          i.presentation?.height ||
          i.presentation?.flow,
      )
    ) {
      next = {
        ...next,
        items: settleTokens(reflow(before.items, next.items), next.tokens),
      };
    }
    history.current.past = [...history.current.past.slice(-39), { from: before, to: next, seen: remoteVersion }];
    history.current.future = [];
    set(next);
    save(next);
    if (!fontsReady(next.items)) void loadFonts(next.items).then(measureAgain);
    return next;
  }
  // Text that hugs was measured before its font arrived. This completes the
  // last edit, so it is no undo step of its own.
  function measureAgain() {
    const now = liveBoard.current;
    if (now.id !== b.id) return;
    const items = settleTokens(reflow(now.items, now.items), now.tokens);
    if (JSON.stringify(items) === JSON.stringify(now.items)) return;
    const next = { ...now, items };
    set(next);
    save(next);
  }
  useEffect(() => {
    void loadFonts(b.items);
  }, [b.items]);
  // Refine the agent's estimates for display only. A later edit or drag takes precedence.
  useEffect(() => {
    if (!board.estimated) return
    let active = true
    void loadFonts(board.items).then(() => document.fonts.ready).then(() => {
      if (!active || drag.current) return
      set((now) => now.items === board.items ? { ...now, items: reflow(now.items, now.items) } : now)
    })
    return () => { active = false }
  }, [board])
  const withValues = (board: Board, tokens: Token[]): Board => ({
    ...board,
    tokens,
    items: settleTokens(
      reflow(board.items, applyTokens(board.items, tokens)),
      tokens,
    ),
  });
  function detachToken(token: Token) {
    commit({
      ...b,
      items: b.items.map((i) =>
        sel.includes(i.id) && !i.locked
          ? (Object.keys(i.tokens ?? {}) as TokenField[]).reduce((now, f) => (i.tokens![f] === token.id ? bind(now, f) : now), i)
          : i,
      ),
    });
  }
  function connectToken(token: Token, field?: TokenField) {
    const to = (i: Placement) => (field ? (placesFor(token.kind, i).includes(field) ? field : undefined) : mainField(token.kind, i));
    const targets = new Set(selected.filter((i) => !i.locked && to(i)));
    if (!targets.size) return tell(selected.length ? "Not available for this layer" : "Select a layer first");
    commit({
      ...b,
      items: reflow(
        b.items,
        b.items.map((i) =>
          targets.has(i)
            ? bind(
                // Every word follows the variable, also the ones styled apart.
                i.graphic?.spans
                  ? { ...i, graphic: styleAll(i.graphic, { [to(i)!]: undefined }) }
                  : i,
                to(i)!,
                token,
              )
            : i,
        ),
      ),
    });
  }
  function nextFrame(step: number) {
    const parent = frameLookup(b.items);
    const frames = b.items
      .filter(
        (i) =>
          i.graphic?.type === "Frame" && !i.hidden && !parent(i),
      )
      .sort((a, b) => a.y - b.y || a.x - b.x);
    if (!frames.length) return;
    const at = frames.findIndex((i) => picked.has(i.id));
    const target =
      frames[
        at < 0
          ? step > 0
            ? 0
            : frames.length - 1
          : (at + step + frames.length) % frames.length
      ];
    select([target.id]);
    fit([target], false);
  }
  async function pickColor() {
    const Picker = (
      window as unknown as {
        EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> };
      }
    ).EyeDropper;
    if (!Picker) return tell("This browser has no eyedropper");
    try {
      const fill = (await new Picker().open()).sRGBHex.toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(fill)) return;
      const base = liveBoard.current;
      commit(
        {
          ...base,
          items: base.items.map((i) =>
            picked.has(i.id) && i.graphic && !i.locked
              ? { ...i, graphic: { ...i.graphic, fill } }
              : i,
          ),
        },
        base,
      );
    } catch {
      // Escape closes the picker without a colour.
    }
  }
  // Shared by the canvas and by shortcuts pressed while a panel has focus.
  function editKey(e: {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    preventDefault: () => void;
  }) {
    if (!item || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove();
      return true;
    }
    if (item.locked || !e.key.startsWith("Arrow")) return false;
    e.preventDefault();
    const n =
      Number(localStorage.getItem(e.shiftKey ? "Large nudge" : "Small nudge")) ||
      (e.shiftKey ? 10 : 1);
    const x = e.key === "ArrowRight" ? n : e.key === "ArrowLeft" ? -n : 0,
      y = e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0;
    const moving = new Set(
      related(
        b.items,
        selected.filter((i) => !i.locked).map((i) => i.id),
      ),
    );
    commit({
      ...b,
      items: b.items.map((i) =>
        moving.has(i) ? { ...i, x: i.x + x, y: i.y + y } : i,
      ),
    });
    return true;
  }
  function undo(forward = false) {
    const from = forward ? history.current.future : history.current.past,
      to = forward ? history.current.past : history.current.future;
    const step = from.pop();
    if (!step) return;
    repeatStep.current = null;
    to.push(step);
    const [was, next] = forward ? [step.from, step.to] : [step.to, step.from];
    const view = { x: b.x, y: b.y, zoom: b.zoom };
    const restored =
      step.seen === remoteVersion
        ? { ...next, ...view }
        : { ...reconcile({ ...was, ...view }, { ...next, ...view }, b).board, ...view };
    set(restored);
    // What is still there stays selected, so the next change can follow.
    select((v) => v.filter((id) => restored.items.some((i) => i.id === id)));
    save(restored);
  }
  function patch(values: Partial<Placement>) {
    commit({
      ...b,
      items: b.items.map((i) => (picked.has(i.id) ? { ...i, ...values } : i)),
    });
  }
  function remove() {
    const removed = new Set(related(
      b.items,
      selected.filter((i) => !i.locked).map((i) => i.id),
    ));
    if (!removed.size) return;
    commit({ ...b, items: b.items.filter((i) => !removed.has(i)) });
    select([]);
  }
  const repeatStep = useRef<{ ids: string[]; dx: number; dy: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const step = repeatStep.current;
    if (
      step &&
      (step.ids.length !== sel.length ||
        step.ids.some((id) => !picked.has(id)))
    )
      repeatStep.current = null;
  }, [sel]);
  const [renameId, setRenameId] = useState("");
  const [bubble, chat] = useState<{ x: number; y: number }>();
  const [message, tell] = useState("");
  const copiedStyles = useRef<Placement | null>(null);
  function startRename(i: Placement) {
    if (!i.graphic || i.locked) return;
    select([i.id]);
    filter("");
    sidebar(true);
    if (narrow()) props(false);
    expand((v) => [
      ...new Set([...v, ...ancestors(i, b.items).map((f) => f.id)]),
    ]);
    setRenameId(i.id);
  }
  function duplicate(
    source?: Placement[],
    dest?: { x: number; y: number },
    replace = false,
  ) {
    const step = repeatStep.current;
    if (
      !source &&
      step &&
      step.ids.length === sel.length &&
      step.ids.every((id) => picked.has(id))
    ) {
      const copies = copyDragTree(b.items, sel);
      if (!copies.items.length) return;
      if (b.items.length + copies.items.length > maxLayers) {
        tell("Cannot duplicate this selection");
        return;
      }
      const items = [...b.items];
      const parent = parentOf(item, items);
      const flow = parent?.presentation?.flow;
      const vertical = parent?.presentation?.column || flow === "Block";
      const before = (vertical ? step.dy : step.dx) < 0;
      const indexes = selected.map((i) => items.indexOf(i));
      const index =
        flow && flow !== "Freeform"
          ? before
            ? Math.min(...indexes)
            : Math.max(...indexes) + 1
          : items.length;
      const moved = copies.items.map((i) => ({
        ...i,
        x: i.x + step.dx,
        y: i.y + step.dy,
      }));
      if (moved.some((i) => Math.abs(i.x) > 100000 || Math.abs(i.y) > 100000)) {
        tell("Outside canvas limits");
        return;
      }
      items.splice(index, 0, ...moved);
      commit({ ...b, items });
      repeatStep.current = { ...step, ids: copies.selection };
      select(copies.selection);
      return;
    }
    source ??= related(b.items, sel);
    if (!source.length) return;
    const ids = new Map(source.map((i) => [i.id, crypto.randomUUID()]));
    const rect = bounds(source);
    const groups = new Map(
      source.filter((i) => i.group).map((i) => [i.group, crypto.randomUUID()]),
    );
    const linked = new Set(
      source
        .filter((i) => i.component && components.some((c) => c.id === i.id))
        .flatMap((i) => related(source!, [i.id])),
    );
    const copies = source.map((i) => ({
      ...i,
      id: ids.get(i.id)!,
      ...(linked.has(i) ? { sourceLayer: i.id } : {}),
      ...(i.component && components.some((c) => c.id === i.id)
        ? {
            component: false,
            instanceOf: i.id,
            sourceLayer: i.id,
            variants: undefined,
            variantBase: undefined,
          }
        : {}),
      x: i.x + (dest ? dest.x - rect.x : 36),
      y: i.y + (dest ? dest.y - rect.y : 36),
      group: groups.get(i.group),
      parentFrame:
        ids.get(i.parentFrame || parentOf(i, source)?.id || "") ??
        (replace ? item?.parentFrame : dest ? undefined : i.parentFrame),
    }));
    const removed = replace ? related(b.items, sel) : [];
    commit({
      ...b,
      items: [...b.items.filter((i) => !removed.includes(i)), ...copies],
    });
    select(
      copies
        .filter((i) => !copies.some((f) => f.id === i.parentFrame))
        .map((i) => i.id),
    );
  }
  const selectionTree = () => related(b.items, sel);
  // The selection, or the whole page when nothing is selected.
  const exportWork = (): Work => {
    const roots = outermost(
      b.items,
      selected.length ? selected : b.items.filter((i) => !!source(i)),
    );
    return {
      items: b.items,
      roots,
      library: project.boards
        .filter((page) => page.id !== b.id)
        .map((page) => page.items),
      assets: project.assets,
      tokens,
      title:
        (selected.length &&
          roots.length === 1 &&
          (roots[0].graphic?.name || source(roots[0])?.title)) ||
        b.name,
    };
  };
  function layoutAction(action: string) {
    if (
      action === "Unframe selection" &&
      !selected.some((i) => i.graphic?.type === "Frame")
    )
      return;
    const frames = selected.filter((i) => i.graphic?.type === "Frame");
    let items = b.items;
    if (action === "Unframe selection") {
      items = unframe(items, frames);
      select(
        items
          .filter((i) => frames.includes(parentOf(i, b.items)!))
          .map((i) => i.id),
      );
    } else if (
      action === "Frame selection" ||
      (action === "Add auto layout" &&
        (frames.length !== 1 || selected.length !== 1))
    ) {
      const roots = outermost(b.items, selected);
      const r = bounds(roots);
      if (r.w > maxSize || r.h > maxSize) {
        tell("Selection exceeds " + maxSize + " px");
        return;
      }
      const frame = layer("Frame", r.x, r.y, r.w, r.h, "#ffffff");
      if (action === "Add auto layout")
        frame.presentation = {
          width: { mode: "Hug" },
          height: { mode: "Hug" },
        };
      items = enclose(items, roots, frame);
      if (action === "Add auto layout")
        items = autoLayout(items, items.find((i) => i.id === frame.id)!);
      select([frame.id]);
    } else {
      const add = action === "Add auto layout";
      if (add) {
        for (const f of frames) items = autoLayout(items, f);
      } else
        items = items.map((i) =>
          frames.includes(i)
            ? {
                ...i,
                presentation: {
                  ...i.presentation,
                  flow: "Freeform" as const,
                },
              }
            : i,
        );
    }
    commit({
      ...b,
      items: items.length === b.items.length ? reflow(b.items, items) : items,
    });
  }
  // Moves a page one place in the list. Pages can be dragged there as well.
  async function shiftPage(page: string, step: number) {
    const index = canvasPages.findIndex((v) => v.id === page) + step;
    if (index < 0 || index >= canvasPages.length) return;
    await placePage(page, index);
  }
  async function placePage(page: string, index: number) {
    if (canvasPages[index]?.id === page) return;
    try {
      await mutate("movePage", { page, index });
    } catch (err) {
      tell((err as Error).message);
    }
  }
  const [pageDrag, dragPage] = useState<{
    id: string;
    over?: string;
    down?: boolean;
  }>();
  async function movePage(target: string) {
    try {
      await mutate("moveLayers", {
        from: b.id,
        target,
        ids: selectionTree().map((i) => i.id),
      });
      history.current = { past: [], future: [] };
      select([]);
    } catch (err) {
      tell((err as Error).message);
    }
  }
  async function runCommand(action: string) {
    at(null);
    if (!action) return;
    const x = context?.x ?? innerWidth / 2,
      y = context?.y ?? innerHeight / 2;
    try {
      switch (action) {
        case "Command menu":
          at({
            commands: true,
            object: false,
            x: innerWidth / 2 - 122,
            y: innerHeight * 0.2,
          });
          return;
        case "Cursor chat":
          chat({
            x: Math.max(4, Math.min(x, innerWidth - 190)),
            y: Math.min(y, innerHeight - 36),
          });
          return;
        case "Show/Hide UI":
          sidebar(!(left || inspect));
          props(!(left || inspect) && !narrow());
          return;
        case "Show/Hide comments":
          showPins(!pins);
          showThread("");
          place(null);
          note(false);
          return;
        case "Paste here": {
          const r = view.current!.getBoundingClientRect();
          void pasteLayers({
            x: (x - r.left - b.x) / b.zoom,
            y: (y - r.top - b.y) / b.zoom,
          });
          return;
        }
        case "Paste":
          void pasteLayers();
          return;
        case "From your library…": {
          const r = view.current!.getBoundingClientRect();
          fromLibrary({ x: (x - r.left - b.x) / b.zoom, y: (y - r.top - b.y) / b.zoom });
          return;
        }
      }
      if (!item) return;
      switch (action) {
        case "Copy":
          copyFromMenu();
          return;
        case "Save to Library…":
          ownLibrary.open(project);
          return;
        case "Mention to agent":
          mentionSelection();
          return;
        case "Copy link to selection":
          await navigator.clipboard.writeText(
            location.origin + url("canvas/" + b.id) + "#nodeId=" + item.id,
          );
          return;
        case "Copy as PNG":
          await copyPicture(exportWork());
          tell("PNG copied");
          return;
        case "Copy as SVG":
          await navigator.clipboard.writeText(
            await svgCode(exportWork(), false),
          );
          tell("SVG copied");
          return;
        case "Copy to Figma":
          tell("Preparing layers for Figma…");
          tell(await copyToFigma(exportWork()));
          return;
        case "Copy prompt to build it":
          await navigator.clipboard.writeText(
            buildPrompt(project, b, (selected.includes(item) ? selected : [item]).filter((i, _, all) => !ancestors(i, b.items).some((f) => all.includes(f)))),
          );
          tell("Prompt copied. Paste it into your agent");
          return;
        case "Copy as code":
          await navigator.clipboard.writeText(
            await codeText(exportWork(), exportChoice().language),
          );
          tell("Code copied");
          return;
        case "Bold":
        case "Italic":
        case "Underline":
        case "Strikethrough": {
          const texts = selected.filter((i) => i.graphic?.type === "Text" && !i.locked);
          if (!texts.length) return;
          const looks = texts.map((i) => rangeLook(i.graphic!, 0, i.graphic!.content.length));
          const line = action === "Underline" ? "underline" : "strike";
          const next: Partial<Graphic> =
            action === "Bold"
              ? { weight: looks.every((l) => (l.weight ?? 0) >= 600) ? 400 : 700 }
              : action === "Italic"
                ? { italic: looks.every((l) => l.italic) ? undefined : true }
                : { decoration: looks.every((l) => l.decoration === line) ? undefined : line };
          commit({
            ...b,
            items: reflow(
              b.items,
              b.items.map((i) =>
                texts.includes(i) ? { ...i, graphic: styleAll(i.graphic!, next) } : i,
              ),
            ),
          });
          return;
        }
        case "Copy styles":
          copiedStyles.current = item;
          return;
        case "Paste styles": {
          const from = copiedStyles.current?.graphic;
          if (!from) return;
          // Styles of parts only fit the words they were made for.
          const { type, name, content, spans, rotation, mask, clip, ...look } = from;
          const styled = (key: string) =>
            fields[key as TokenField]?.in === "graphic";
          commit({
            ...b,
            items: b.items.map((i) =>
              picked.has(i.id) && i.graphic && !i.locked
                ? {
                    ...i,
                    graphic: {
                      ...i.graphic,
                      // Explicit undefined clears effects the source lacks.
                      effects: undefined,
                      backdropBlur: undefined,
                      fillOpacity: undefined,
                      tracking: undefined,
                      leading: undefined,
                      italic: undefined,
                      decoration: undefined,
                      spans: undefined,
                      textAlign: undefined,
                      vertical: undefined,
                      background: undefined,
                      fills: undefined,
                      noFill: undefined,
                      shadows: undefined,
                      radiusTL: undefined,
                      radiusTR: undefined,
                      radiusBR: undefined,
                      radiusBL: undefined,
                      ...structuredClone(look),
                    },
                    presentation: {
                      ...i.presentation,
                      blend: copiedStyles.current?.presentation?.blend,
                    },
                    tokens: Object.fromEntries([
                      ...Object.entries(i.tokens || {}).filter(
                        ([key]) => !styled(key),
                      ),
                      ...Object.entries(
                        copiedStyles.current?.tokens || {},
                      ).filter(([key]) => styled(key)),
                    ]),
                  }
                : i,
            ),
          });
          return;
        }
        case "Duplicate":
          duplicate();
          return;
        case "Paste to replace":
        case "Paste over selection":
          void pasteLayers(bounds(selected), action === "Paste to replace");
          return;
        case "Add to icon library":
          pop("Add to icon library");
          return;
        case "Go to main component":
          if (main) goMain(main);
          return;
        case "Swap instance":
          if (main && instances.length) openSwap(x, y);
          return;
        case "Select all instances":
          if (main) selectUses(main);
          return;
        case "Remove component":
          if (main) await changeMain(main);
          return;
        case "Reset all changes":
          if (main) replaceInstances(main, true);
          return;
        case "Use main size":
          if (main)
            commit({
              ...b,
              items: b.items.map((i) =>
                instances.includes(i) ? { ...i, w: main.w, h: main.h } : i,
              ),
            });
          return;
        case "Detach instance":
          if (instances.length)
            commit({
              ...b,
              items: detach(
                b.items,
                instances.map((i) => i.id),
              ),
            });
          return;
        case "Create component":
          if (!item.instanceOf) patch({ component: true });
          return;
        case "Set as file thumbnail":
          await mutate("organize", {
            thumbnail: b.id,
            thumbnailLayers: selectionTree().map((i) => i.id),
          });
          return;
        case "Hide label":
        case "Show label":
          patch({ hideLabel: action === "Hide label" });
          return;
        case "Lock":
        case "Unlock":
          patch({ locked: !item.locked });
          return;
        case "Hide":
        case "Show": {
          commit({
            ...b,
            items: reflow(
              b.items,
              b.items.map((i) =>
                picked.has(i.id) ? { ...i, hidden: !item.hidden } : i,
              ),
            ),
          });
          select([]);
          return;
        }
        case "Flip horizontal":
        case "Flip vertical": {
          commit({
            ...b,
            items: flip(b.items, sel, action === "Flip horizontal" ? "x" : "y"),
          });
          return;
        }
        case "Bring forward":
        case "Bring to front":
        case "Send backward":
        case "Send to back":
          commit({
            ...b,
            items: reflow(
              b.items,
              reorder(b.items, sel, action.split(" ").at(-1) as Order),
            ),
          });
          return;
        case "Frame selection":
        case "Unframe selection":
        case "Add auto layout":
        case "Remove auto layout":
          layoutAction(action);
          return;
      }
    } catch (err) {
      tell((err as Error).message);
    }
  }
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => tell(""), 3000);
      return () => clearTimeout(timer);
    }
  }, [message]);
  useEffect(() => {
    const target = b.items.find((i) => "#nodeId=" + i.id === location.hash);
    if (target) {
      select([target.id]);
      fit([target], false);
    }
  }, [b.id]);
  function zoom(
    value: number,
    x = view.current ? free().x : 0,
    y = view.current ? free().y : 0,
  ) {
    const z = Math.max(minZoom, Math.min(maxZoom, value));
    const next = {
      ...b,
      zoom: z,
      x: x - ((x - b.x) * z) / b.zoom,
      y: y - ((y - b.y) * z) / b.zoom,
    };
    set(next);
    rememberView(next);
  }
  function fit(items = b.items, persist = true, base = b, most = 1.4) {
    if (!items.length || !view.current) return;
    const r = bounds(items),
      { x, w, h } = free();
    const z = Math.max(minZoom, Math.min(most, (w - 52) / r.w, (h - 170) / r.h));
    const next = { ...base, zoom: z, x: x - (r.x + r.w / 2) * z, y: (h - 60) / 2 - (r.y + r.h / 2) * z };
    set(next);
    if (persist) rememberView(next);
  }
  function begin(e: PE<HTMLDivElement>, p?: Placement, resize = "") {
    if (renameId) (document.activeElement as HTMLElement)?.blur();
    at(null);
    if (e.button !== 0 && e.button !== 1) return;
    e.stopPropagation();
    const el = view.current!;
    const r = el.getBoundingClientRect();
    const point = {
      x: (e.clientX - r.left - b.x) / b.zoom,
      y: (e.clientY - r.top - b.y) / b.zoom,
    };
    e.preventDefault();
    if (editing) {
      (document.activeElement as HTMLElement)?.blur();
      return;
    }
    if (pan || space || e.button === 1) {
      el.setPointerCapture(e.pointerId);
      grabbing(true);
      hover("");
      drag.current = {
        mode: "pan",
        board: b,
        x: e.clientX,
        y: e.clientY,
        ids: [],
      };
      return;
    }
    if (thread || pin) {
      place(null);
      showThread("");
      return;
    }
    if (comment) {
      place(point);
      if (narrow()) props(false);
      return;
    }
    if (tool && !isInk(tool) && e.button === 0) {
      const r = view.current!.getBoundingClientRect();
      const i = layer(
        tool,
        Math.round((e.clientX - r.left - b.x) / b.zoom),
        Math.round((e.clientY - r.top - b.y) / b.zoom),
        tool === "Text" ? 280 : tool === "Frame" ? 390 : 168,
        tool === "Text" ? 48 : tool === "Frame" ? 600 : 168,
        tool === "Frame"
          ? "#ffffff"
          : tool === "Text"
            ? "#19191e"
            : "#a8a5ff",
      );
      view.current!.setPointerCapture(e.pointerId);
      drag.current = {
        board: b,
        mode: "draw",
        drawing: i,
        x: e.clientX,
        y: e.clientY,
        ids: [i.id],
      };
      set({ ...b, items: [...b.items, i] });
      select([i.id]);
      return;
    }
    if (
      !resize &&
      p &&
      !e.metaKey &&
      !e.ctrlKey &&
      localStorage.getItem("studio-select") === "Classic"
    ) {
      const target = p;
      const parents = ancestors(target, b.items).filter((f) => !f.hidden);
      p =
        [...parents, target].find((i) => picked.has(i.id)) ||
        parents[0] ||
        target;
    }
    if (!p) {
      el.focus({ preventScroll: true });
      el.setPointerCapture(e.pointerId);
      const ids = e.shiftKey ? sel : [];
      select(ids);
      drag.current = {
        board: b,
        mode: "marquee",
        x: e.clientX,
        y: e.clientY,
        ids,
      };
      return;
    }
    if (!resize && !e.metaKey && !e.ctrlKey && !picked.has(p.id)) {
      const parents = ancestors(p, b.items);
      const unit = parents.find(f=>f.selectAsUnit || f.instanceOf);
      if (unit && !parents.some(f=>picked.has(f.id))) p = unit;
    }
    const peers =
      p.group && !e.metaKey && !e.ctrlKey
        ? b.items
            .filter((i) => i.group === p.group && !i.hidden)
            .map((i) => i.id)
        : [p.id];
    // Drag a selected section by its contents, while a click drills into the child.
    const dragSection =
      !resize &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !picked.has(p.id) &&
      ancestors(p, b.items).some((f) => f.hideLabel && picked.has(f.id));
    // Shift toggles selection on click, but constrains motion once dragging.
    const clickSelection = dragSection
      ? peers
      : !resize && e.shiftKey && !e.altKey
        ? picked.has(p.id)
          ? sel.filter((id) => !peers.includes(id))
          : [...new Set([...sel, ...peers])]
        : undefined;
    const ids =
      dragSection || resize || (picked.has(p.id) && !e.metaKey && !e.ctrlKey)
        ? sel
        : peers;
    const targets =
      resize && !scale
        ? b.items.filter((i) => ids.includes(i.id))
        : related(b.items, ids);
    drag.current = {
      board: b,
      mode: resize ? "resize" : "move",
      x: e.clientX,
      y: e.clientY,
      originalSelection: ids,
      clickSelection,
      ids: targets.map((i) => i.id),
      edge: resize,
      area: resize ? bounds(selected) : undefined,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    el.focus({ preventScroll: true });
    if (!clickSelection) select(ids);
  }
  function updateDragKeys(e: KeyboardEvent) {
    const d = drag.current;
    if (!d?.last || d.mode !== "move") return;
    if (d.last.altKey !== e.altKey || d.last.shiftKey !== e.shiftKey)
      move({ ...d.last, altKey: e.altKey, shiftKey: e.shiftKey });
  }
  function move(e: DragPointer) {
    const d = drag.current;
    if (!d) return;
    const x = e.clientX - d.x,
      y = e.clientY - d.y,
      before = d.board;
    if (d.drawing) {
      const dx = x / before.zoom,
        dy = y / before.zoom,
        i = d.drawing;
      if (Math.abs(x) + Math.abs(y) > 5)
        set({
          ...before,
          items: [
            ...before.items,
            {
              ...i,
              x: i.x + Math.min(0, dx),
              y: i.y + Math.min(0, dy),
              w: Math.min(maxSize, Math.max(8, Math.abs(dx))),
              h: Math.min(
                maxSize,
                Math.max(i.graphic?.type === "Text" ? 36 : 8, Math.abs(dy)),
              ),
            },
          ],
        });
      return;
    }
    if (d.mode === "marquee") {
      const r = view.current!.getBoundingClientRect();
      const rect = {
        x: Math.min(e.clientX, d.x) - r.left,
        y: Math.min(e.clientY, d.y) - r.top,
        w: Math.abs(x),
        h: Math.abs(y),
      };
      if (rect.w + rect.h < 3) {
        box(null);
        select(d.ids);
        return;
      }
      box(rect);
      const hits = marquee(before.items, {
        x: (rect.x - before.x) / before.zoom,
        y: (rect.y - before.y) / before.zoom,
        w: rect.w / before.zoom,
        h: rect.h / before.zoom,
      });
      select([...new Set([...d.ids, ...hits])]);
      return;
    }
    const bypass = e.ctrlKey || e.metaKey;
    if (d.mode === "pan") camera.move({ zoom: before.zoom, x: before.x + x, y: before.y + y });
    else if (d.edge && d.area) {
      const uniform =
        scale ||
        e.shiftKey ||
        (d.ids.length === 1 &&
          !!before.items.find((i) => d.ids.includes(i.id))?.presentation
            ?.ratio);
      const dx = /[ew]/.test(d.edge) ? x / before.zoom : 0,
        dy = /[ns]/.test(d.edge) ? y / before.zoom : 0;
      const snapped = bypass
        ? { x: dx, y: dy, guides: [] }
        : snapResize(before.items, d.ids, d.area, d.edge, dx, dy, before.zoom);
      if (!snapped.x && !snapped.y) {
        hintDrop(undefined);
        set(before);
        return;
      }
      const resized = resizeItems(
        before.items,
        d.ids,
        d.area,
        d.edge,
        snapped.x,
        snapped.y,
        uniform,
        scale,
        e.altKey,
      );
      const manual = resized.map((i) => {
        if (!d.ids.includes(i.id) || !i.presentation) return i;
        const p = i.presentation;
        return {
          ...i,
          presentation: {
            ...p,
            width:
              (uniform || /[ew]/.test(d.edge!)) && p.width
                ? { ...p.width, mode: "Fixed" as const }
                : p.width,
            height:
              (uniform || /[ns]/.test(d.edge!)) && p.height
                ? { ...p.height, mode: "Fixed" as const }
                : p.height,
          },
        };
      });
      const items = scale ? manual : reflow(before.items, manual);
      const actual = bounds(items.filter((i) => d.ids.includes(i.id)));
      const guides = snapped.guides.filter((g) =>
        g.w === 0
          ? Math.abs(g.x - actual.x) < 0.01 ||
            Math.abs(g.x - actual.x - actual.w) < 0.01
          : Math.abs(g.y - actual.y) < 0.01 ||
            Math.abs(g.y - actual.y - actual.h) < 0.01,
      );
      hintDrop(guides.length ? { guides } : undefined);
      set({ ...before, items });
    } else {
      const dx =
        (!bypass && Math.abs(x) <= magnetRadius) ||
        (e.shiftKey && Math.abs(y) > Math.abs(x))
          ? 0
          : x / before.zoom;
      const dy =
        (!bypass && Math.abs(y) <= magnetRadius) ||
        (e.shiftKey && Math.abs(x) >= Math.abs(y))
          ? 0
          : y / before.zoom;
      d.last = {
        clientX: e.clientX,
        clientY: e.clientY,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
      };
      if (!dx && !dy) {
        if (d.copying) select(d.originalSelection!);
        d.copying = false;
        d.result = undefined;
        d.index = d.place = d.order = undefined;
        translate(undefined);
        hintDrop(undefined);
        set(before);
        return;
      }
      if (d.clickSelection) {
        d.clickSelection = undefined;
        select(d.originalSelection!);
      }
      if (e.altKey && !d.copies) {
        d.copies = copyDragTree(before.items, d.originalSelection!);
        if (
          before.items.length + d.copies.items.length > maxLayers ||
          !d.copies.items.length
        ) {
          d.copies = undefined;
          tell("Cannot duplicate this selection");
          return;
        }
      }
      if (e.altKey !== !!d.copying) {
        d.copying = e.altKey;
        select(d.copying ? d.copies!.selection : d.originalSelection!);
      }
      const copies = d.copying ? d.copies : undefined;
      const ids = copies?.ids ?? d.ids;
      if (d.index?.moved !== ids) {
        const base = copies ? before.items.concat(copies.items) : before.items;
        d.index = prepareDrop(base, ids);
        d.place = undefined;
      }
      const index = d.index;
      const shift = (i: Placement) => !index.dragged.has(i.id) || (i.locked && !copies)
        ? i : { ...i, x: i.x + dx, y: i.y + dy };
      const rect = view.current!.getBoundingClientRect();
      const pointer = {
          x:
            ((e.shiftKey && dx === 0 ? d.x : e.clientX) -
              rect.left -
              before.x) /
            before.zoom,
          y:
            ((e.shiftKey && dy === 0 ? d.y : e.clientY) - rect.top - before.y) /
            before.zoom,
        };
      const options = {
          ignoreTargets: copies ? d.ids : undefined,
          zoom: before.zoom,
          skipX: e.ctrlKey || e.metaKey,
          exactX: dx === 0,
          skipY: e.ctrlKey || e.metaKey,
          exactY: dy === 0,
        };
      const drop = planDrop(index.before, index.group.map(shift), ids, pointer,
        undefined, options, index, true);
      const plan = (settle = reflow) => planDrop(index.before, index.before.map(shift), ids,
        pointer, undefined, options, index, false, settle);
      d.result = () => plan().items;
      const place = JSON.stringify([drop.hint?.frame?.id, drop.hint?.line]);
      if (d.place !== place) {
        d.place = place;
        const full = plan(reflowNear(index, drop.hint?.frame));
        d.order = full.items;
        // In an empty frame the layout decides where the line is.
        d.line = full.hint?.line;
        // What stays behind closes up. What moves is drawn from where it was.
        const from = new Map(index.group.map((i) => [i.id, i]));
        set({
          ...before,
          items: drop.hint?.line
            ? index.before
            : full.items.map((i) => {
                const old = from.get(i.id);
                return old ? { ...i, x: old.x, y: old.y } : i;
              }),
        });
      }
      const k = index.group.findIndex((i) => !i.locked);
      translate(k < 0 ? { x: dx, y: dy } : {
        x: drop.items[k].x - index.group[k].x,
        y: drop.items[k].y - index.group[k].y,
      });
      hintDrop(d.line ? { ...drop.hint, line: d.line } : drop.hint);
    }
  }
  function finish() {
    const d = drag.current;
    drag.current = null;
    translate(undefined);
    hintDrop(undefined);
    grabbing(false);
    box(null);
    if (d?.clickSelection) {
      select(d.clickSelection);
      return;
    }
    if (d?.mode === "marquee") return;
    if (d?.mode === "pan") {
      camera.finish();
      return;
    }
    if (
      d?.drawing?.graphic?.type === "Text" &&
      (b.items.at(-1) === d.drawing || !b.items.some((i) => i.id === d.drawing!.id))
    ) {
      // A click starts text that is as wide as its words, in the frame below it.
      const at = { ...d.drawing, w: 0, h: 0 };
      const home = d.board.items
        .filter(
          (f) =>
            f.graphic?.type === "Frame" &&
            !f.hidden &&
            !f.locked &&
            !f.instanceOf &&
            !f.sourceLayer &&
            contains(f, at),
        )
        .sort((a, b) => a.w * a.h - b.w * b.h)[0];
      commit(
        {
          ...d.board,
          items: [
            ...d.board.items,
            {
              ...d.drawing,
              parentFrame: home?.id,
              presentation: { width: { mode: "Hug" }, height: { mode: "Hug" } },
            },
          ],
        },
        d.board,
      );
    } else if (d?.drawing && !b.items.some((i) => i.id === d.drawing!.id))
      commit({ ...d.board, items: [...d.board.items, d.drawing] }, d.board);
    else if (d?.mode === "move" && d.result) {
      if (dropHint?.frame)
        expand((v) => [
          ...new Set([
            ...v,
            ...ancestors(dropHint.frame!, b.items).map((i) => i.id),
            dropHint.frame!.id,
          ]),
        ]);
      const placed = commit({ ...b, items: d.result() }, d.board);
      if (d.copying && d.copies && d.originalSelection) {
        // The selection may have snapped or been repositioned by auto layout.
        const original = placed.items.filter(
          (i) => d.originalSelection!.includes(i.id) && !i.locked && !i.hidden,
        );
        const copies = placed.items.filter((i) =>
          d.copies!.selection.includes(i.id),
        );
        if (original.length && copies.length) {
          const from = bounds(original),
            to = bounds(copies);
          repeatStep.current = {
            ids: d.copies.selection,
            dx: to.x - from.x,
            dy: to.y - from.y,
          };
        }
      }
    } else if (d) commit(b, d.board);
    if (d?.drawing) {
      choose("");

      if (d.drawing.graphic?.type === "Text") write(d.drawing.id);
    }
  }
  // The layer that came below the pointer while the canvas moved.
  const under = useRef<string>(undefined);
  const camera = useCamera(b, view, live,
    ({ x, y, zoom }) => {
      set((prev) => ({ ...prev, x, y, zoom }));
      if (under.current !== undefined) hover(under.current);
      under.current = undefined;
    },
    rememberView, () => !!drag.current, () => follow(""),
  );
  function jump(i: Placement) {
    select([i.id]);
    if (narrow()) sidebar(false);
    fit([i], true, b, 1.1);
  }
  const selection = selected.filter((i) => !i.hidden);
  const area = selection.length ? bounds(selection) : null;
  if (area && offset) {
    area.x += offset.x;
    area.y += offset.y;
  }
  const sizeCaption = (n: number, axis: "width" | "height") => {
    const mode =
      selection.length === 1
        ? selection[0].presentation?.[axis]?.mode
        : undefined;
    return Number(n.toFixed(2)) + (mode && mode !== "Fixed" ? " " + mode : "");
  };
  const hovered = b.items.find(
    (i) => i.id === hot && !i.hidden && !picked.has(i.id),
  );
  const activeDrag = drag.current;
  const movingIds = activeDrag?.copying
    ? activeDrag.copies!.ids
    : activeDrag?.ids;
  const held = activeDrag?.result ? movingIds : undefined;
  const visibleParts = useMemo(() => cuts(b.items, held), [b.items, held]);
  const copyOrigin = activeDrag?.copying
    ? bounds(
        activeDrag.board.items.filter((i) =>
          activeDrag.originalSelection!.includes(i.id),
        ),
      )
    : undefined;
  const measureTarget =
    copyOrigin ??
    (measuring &&
    area &&
    !editing &&
    !pan &&
    !space &&
    !tool &&
    !comment &&
    !drag.current
      ? (hovered ??
        (selection.length === 1 && hot === selection[0].id
          ? parentOf(selection[0], b.items)
          : undefined))
      : undefined);
  const screen = (v: ReturnType<typeof bounds>) => ({
    left: `calc(var(--cx) + ${v.x}px * var(--zoom))`,
    top: `calc(var(--cy) + ${v.y}px * var(--zoom))`,
    width: `calc(${v.w}px * var(--zoom))`,
    height: `calc(${v.h}px * var(--zoom))`,
  });
  function frameCorners(i: Placement): Corners {
    if (i.graphic?.type !== "Frame") return [0, 0, 0, 0];
    return corners(i.graphic).map((n) => Math.min(n, i.w / 2, i.h / 2)) as Corners;
  }
  const radiusCSS = (i: Placement) =>
    frameCorners(i)
      .map((n) => `calc(${n}px * var(--zoom))`)
      .join(" ");
  // The diagonal meets a quarter circle this far inside the bounding box.
  const cornerInset = (edge: string) =>
    selection.length === 1
      ? frameCorners(selection[0])[["nw", "ne", "se", "sw"].indexOf(edge)] *
        (1 - Math.SQRT1_2)
      : 0;
  const focusId = sel.at(-1);
  useLayoutEffect(() => {
    const body = document.querySelector(".d-props");
    if (body) body.scrollTop = 0;
  }, [focusId]);
  useLayoutEffect(() => {
    if (!focusId || rectangle || !left) return;
    const target = b.items.find((i) => i.id === focusId);
    if (!target) return;
    const path = ancestors(target, b.items).map((i) => i.id);
    if (path.some((id) => !expanded.includes(id)))
      expand((prev) => [...new Set([...prev, ...path])]);
  }, [focusId, left, !!rectangle]);

  function focusThread(t?: Thread, center = false) {
    place(null);
    showThread(t ? threadId(t) : "");
    if (!t) return;
    note(true);
    props(!narrow());
    showPins(true);
    localStorage.setItem(
      "read:" +
        email +
        ":" +
        threadId(t) +
        ":" +
        (t.replies?.at(-1) || t).created,
      "1",
    );
    if (center && view.current) {
      const next = {
        ...b,
        x: free().x - t.x * b.zoom,
        y: free().y - t.y * b.zoom,
      };
      set(next);
      rememberView(next);
    }
  }
  useEffect(() => {
    function visit() {
      const t = b.comments?.find(
        (c) => "#comment=" + threadId(c) === location.hash,
      );
      if (t) focusThread(t, true);
    }
    visit();
    window.addEventListener("hashchange", visit);
    return () => window.removeEventListener("hashchange", visit);
  }, [b.id]);
  const commentContext = {
    board: b,
    project,
    people,
    photo,
    active: thread,
    focus: focusThread,
    update: (comments: Thread[]) => commit({ ...b, comments }),
    notify: tell,
  };
  const layerIcon = (i: Placement, a: Asset) =>
    i.component ? (
                        <Component />
                      ) : i.instanceOf ? (
                        <Diamond />
                      ) : i.graphic ? (
                        i.graphic.type === "Text" ? (
                          <CanvasGlyph name="text" />
                        ) : i.graphic.type === "Frame" ? (
                          <FrameGlyph layout={i.presentation} />
                        ) : i.graphic.type === "Shader" ? (
                          <CanvasGlyph name="shader" />
                        ) : i.graphic.type === "Ellipse" ? (
                          <Circle />
                        ) : (
                          <Square />
                        )
                      ) : a.kind === "Logo" ? (
                        <IconPreview asset={a} item={i} />
                      ) : latest(a).file ? (
                        <Image />
                      ) : (
                        <FileText />
                      );
  const ordered = useMemo(() => paintOrder(b.items), [b.items]);
  const listed = activeDrag?.order ?? b.items;
  const layers = useMemo(() => listed.slice().reverse().flatMap((i) => {
    const a = source(i);
    return a ? [{ i, a }] : [];
  }), [listed, assets]);
  // Stable event delegates keep memoized sheets independent of the camera and menus.
  const handlers: SheetActions = {
    begin,
    rename: startRename,
    close: () => write(""),
    focus(i) {
      if (!drag.current && !picked.has(i.id)) select([i.id]);
    },
    asset(id) {
      if (!comment && !pan && !space && !tool) edit(id);
    },
    open(e, i) {
      if (ancestors(i,b.items).some(f=>f.selectAsUnit && picked.has(f.id))) {
        select([i.id]);
        return;
      }
      if (
        comment ||
        pan ||
        space ||
        tool ||
        i.locked ||
        editing
      )
        return;
      if (i.graphic?.type === "Frame") {
        const r = view.current!.getBoundingClientRect();
        const hit = {
          x: (e.clientX - r.left - b.x) / b.zoom,
          y: (e.clientY - r.top - b.y) / b.zoom,
          w: 0,
          h: 0,
        };
        const child = b.items
          .filter(
            (v) =>
              v !== i &&
              !v.hidden &&
              parentOf(v, b.items)?.id === i.id &&
              contains(v, hit),
          )
          .sort((a, b) => b.w * b.h - a.w * a.h)[0];
        if (child) {
          select([child.id]);
          return;
        }
      }
      editLayer(i);
    },
    save: (i, before, after, bound) =>
      commit({
        ...b,
        items: reflow(
          b.items,
          b.items.map((v) =>
            v.id === i.id
              ? {
                  ...v,
                  graphic: takeOver(v.graphic!, before, after),
                  ...(bound
                    ? { tokens: cleanBindings({ ...v.tokens, ...bound }) }
                    : {}),
                }
              : v,
          ),
        ),
      }),
  };
  const actions = useRef(handlers);
  useLayoutEffect(() => { actions.current = handlers; });
  const moving = activeDrag?.result && activeDrag.index?.dragged;
  useLayoutEffect(() => {
    if (!offset) return;
    live.current?.querySelectorAll<HTMLElement>("[data-moving]").forEach((el) => {
      el.style.translate = offset.x + "px " + offset.y + "px";
    });
  }, [offset]);
  const visibleLayers = useMemo(() => {
    const keep = new Set(held);
    for (const agent of agents) if (agent.page === b.id)
      for (const target of agent.targets) keep.add(target.id);
    // Without its element the focus of the keyboard would be lost.
    keep.add((document.activeElement as HTMLElement | null)?.dataset?.placement ?? "");
    // A page of an ordinary size stays whole, also for Tab and screen readers.
    const crowded = ordered.length > 200;
    const result = [];
    for (const i of ordered) {
      const a = i.graphic ? undefined : assets.get(i.asset);
      if (!i.graphic && !a) continue;
      const selected = picked.has(i.id);
      const reveal = stage.reveals.get(i.id);
      const glide = stage.glide.has(i.id) ? beat : undefined;
      if (crowded && (!selected || picked.size > 100) && !keep.has(i.id) && i.id !== editing && !reveal && !glide) {
        if (!inView(i, camera.box)) continue;
        if (!selected && ordered.length > 1000 && camera.box.zoom < 0.1) {
          const g = i.graphic;
          if (Math.max(i.w, i.h) * camera.box.zoom < 2 ||
              (g?.type === "Text" && !g.background && !g.spans && g.size * camera.box.zoom < 2)) continue;
        }
      }
      result.push(
        <Sheet key={i.id} i={i} a={a} clip={visibleParts.get(i.id)}
          selected={selected} editing={editing === i.id}
          moving={!!moving?.has(i.id) && (!i.locked || !!activeDrag?.copying)}
          reveal={reveal} glide={glide} stream={camera.stream} actions={actions} />,
      );
    }
    return result;
  }, [ordered, assets, picked, editing, visibleParts, held, moving, agents, board, beat, camera.box]);
  const destination = dropHint?.frame;
  const branches = useMemo(() => layerBranches(layers), [layers]);
  const rows = useMemo(() => !left || shelf !== "Layers" ? [] : layerTree(
    branches,
    destination
      ? [...expanded, ...ancestors(destination, b.items).map((f) => f.id), destination.id]
      : expanded,
    sel,
    term,
  ), [branches, expanded, destination, sel, term, left, shelf, b.items]);
  return (
    <div
      style={{ ...profileStyle, "--board": b.background || "#f5f5f5", "--beside": left && !narrow() ? leftWidth + 188 + "px" : undefined } as CSSProperties}
      className={"design-shell" + (tool ? " drawing" : "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          at(null);
          if (popup) {
            e.stopPropagation();
            closeMenus();
            return;
          }
          if (narrow()) {
            props(false);
            sidebar(false);
          }
        }
      }}
    >
      <aside className="d-card" data-side="left" data-open={left} aria-label={shelf} style={left ? { width: leftWidth } : undefined}>
        <header>
          {left ? (
            <>
              <div className="d-shelves" role="tablist" aria-label="Contents of the file">
                {shelves.map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={shelf === v}
                    tabIndex={shelf === v ? 0 : -1}
                    onClick={() => turnTo(v)}
                    onKeyDown={(e) => {
                      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                      if (!step) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const n = (shelves.indexOf(v) + step + shelves.length) % shelves.length;
                      turnTo(shelves[n]);
                      (e.currentTarget.parentElement!.children[n] as HTMLElement).focus();
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <button type="button" aria-label="Fold this panel" title="Fold" aria-expanded="true" onClick={toggleLeft}>
                <ChevronsDownUp />
              </button>
            </>
          ) : (
            <button type="button" className="d-fold" aria-expanded="false" aria-label={"Show " + shelf.toLowerCase()} onClick={toggleLeft}>
              <span>{shelf}</span>
              <ChevronsUpDown />
            </button>
          )}
        </header>
        {left && shelf === "Tokens" && (
          <TokensDock
            file={project.name}
            tokens={tokens}
            themes={b.themes ?? []}
            selected={selected}
            brand={brand?.colors}
            change={(tokens, themes) => commit(withValues({ ...b, themes }, tokens))}
            apply={connectToken}
            detach={detachToken}
            tell={tell}
            widen={widen}
            close={() => turnTo("Layers")}
          />
        )}
        {left && shelf === "Components" && <ComponentsDock lib={lib} close={() => turnTo("Layers")} />}
        {left && shelf === "Layers" && (
          <>
            <div className="d-pages" role="group" aria-label="Pages" data-open={pagesOpen}>
              {pagesOpen && <h3>Pages</h3>}
              <div className="d-page-list">
              {canvasPages.filter((v) => pagesOpen || v.id === b.id).map((v) => (
                <a
                  key={v.id}
                  className={v.id === b.id ? "current" : ""}
                  data-drop={
                    pageDrag && pageDrag.over === v.id && pageDrag.id !== v.id
                      ? pageDrag.down
                        ? "after"
                        : "before"
                      : undefined
                  }
                  data-dragging={pageDrag?.id === v.id || undefined}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-uniflow-page", v.id);
                    dragPage({ id: v.id });
                  }}
                  onDragOver={(e) => {
                    if (!pageDrag) return;
                    e.preventDefault();
                    const place = (id: string) =>
                      canvasPages.findIndex((page) => page.id === id);
                    if (pageDrag.over !== v.id)
                      dragPage({
                        id: pageDrag.id,
                        over: v.id,
                        down: place(v.id) > place(pageDrag.id),
                      });
                  }}
                  onDrop={(e) => {
                    if (!pageDrag) return;
                    e.preventDefault();
                    dragPage(undefined);
                    void placePage(
                      pageDrag.id,
                      canvasPages.findIndex((page) => page.id === v.id),
                    );
                  }}
                  onDragEnd={() => dragPage(undefined)}
                  onDoubleClick={(e) => {
                    if (b.id === v.id && pagesOpen) {
                      e.preventDefault();
                      rename(v.id);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    closeMenus();
                    at(null);
                    openPageMenu({ id: v.id, x: e.clientX, y: e.clientY });
                  }}
                  onKeyDown={(e) => {
                    if (e.altKey && /^Arrow(Up|Down)$/.test(e.key)) {
                      e.preventDefault();
                      e.stopPropagation();
                      void shiftPage(v.id, e.key === "ArrowUp" ? -1 : 1);
                      return;
                    }
                    if (!["F2", "Delete", "Backspace"].includes(e.key)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key === "F2") rename(v.id);
                    else if (canvasPages.length > 1) doomPage(v.id);
                    else tell("A file needs at least one page");
                  }}
                  onClick={(e) => {
                    if (v.id === b.id && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      follow("");
                      return;
                    }
                    pageClick(e, v.id);
                  }}
                  href={url("canvas/" + v.id)}
                >
                  <PageIcon />
                  <span>{v.name}</span>
                  {pagePeople(v.id)}
                </a>
              ))}
              </div>
              {canvasPages.length > 1 && (
                <button
                  type="button"
                  aria-label={pagesOpen ? "Hide other pages" : "Show all pages"}
                  title={pagesOpen ? "Hide other pages" : "All " + canvasPages.length + " pages"}
                  aria-expanded={pagesOpen}
                  onClick={() => {
                    keep("pages:" + project.id, !pagesOpen);
                    openPages(!pagesOpen);
                  }}
                >
                  <ChevronDown />
                </button>
              )}
              <button type="button" aria-label="New page" title="New page" onClick={() => open("New page")}>
                <Plus />
              </button>
            </div>
            <div className="d-find">
              <label className="w-search">
                <Search />
                <input
                  ref={layerSearch}
                  type="search"
                  aria-label="Search layers"
                  placeholder="Search layers"
                  value={term}
                  onChange={(e) => filter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Escape") return;
                    e.stopPropagation();
                    filter("");
                    e.currentTarget.blur();
                  }}
                />
              </label>
              <button type="button" aria-label="Collapse all layers" title="Collapse all layers" disabled={!expanded.length} onClick={() => expand([])}>
                <ListCollapse />
              </button>
            </div>
            <div className="d-rows">
              <LayerRows rows={rows} focus={rectangle ? undefined : focusId}
                rename={renameId}>
                {({ i, a, branch, depth, open: visible, highlight }) => (
                <div
                  data-row={i.id}
                  data-destination={
                    dropHint?.frame?.id === i.id || nest === i.id
                  }
                  data-dragging={layerDrag.current.includes(i.id)}
                  data-insert={rowDrop?.id === i.id ? rowDrop.zone : undefined}
                  onDragLeave={(e) => {
                    if (
                      e.relatedTarget instanceof Node &&
                      e.currentTarget.contains(e.relatedTarget)
                    )
                      return;
                    markRow((v) => (v?.id === i.id ? undefined : v));
                  }}
                  onDragOver={(e) => sidebarDrop(e, false, i)}
                  onDrop={(e) => sidebarDrop(e, true, i)}
                  data-depth={depth}
                  data-on={picked.has(i.id) || undefined}
                  data-hidden={i.hidden || undefined}
                  data-main={!!(i.component || i.instanceOf) || undefined}
                  data-hot={hot === i.id}
                  onPointerEnter={() => hover(i.id)}
                  onPointerLeave={() => hover("")}
                  className={"layer-row" + (highlight ? " descendant" : "")}
                  style={{ paddingLeft: 4 + Math.min(depth * 14, 112) }}
                  key={i.id}
                >
                  {branch ? (
                    <button
                      className="twist"
                      aria-label={"Toggle " + a.title}
                      aria-expanded={visible}
                      onClick={() =>
                        expand((v) =>
                          visible ? v.filter((k) => k !== i.id) : [...v, i.id],
                        )
                      }
                    >
                      <ChevronDown />
                    </button>
                  ) : (
                    <span className="twist" />
                  )}
                  {renameId === i.id && i.graphic ? (
                    <input
                      className="rename-layer"
                      aria-label="Layer name"
                      maxLength={100}
                      autoFocus
                      defaultValue={i.graphic.name}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => {
                        const name = e.currentTarget.value.trim();
                        if (
                          !e.currentTarget.dataset.cancel &&
                          name &&
                          name !== i.graphic?.name
                        )
                          commit({
                            ...b,
                            items: b.items.map((v) =>
                              v === i && v.graphic
                                ? { ...v, graphic: { ...v.graphic, name } }
                                : v,
                            ),
                          });
                        setRenameId("");
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === "Escape")
                          e.currentTarget.dataset.cancel = "1";
                        if (["Enter", "Escape"].includes(e.key)) {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                      }}
                    />
                  ) : (
                    <button
                      className="layer-name"
                      draggable={!i.locked && !i.hidden}
                      onDragStart={(e) => {
                        const ids = picked.has(i.id)
                          ? selected.filter((v) => !v.locked).map((v) => v.id)
                          : [i.id];
                        layerDrag.current = related(b.items, ids).map(
                          (v) => v.id,
                        );
                        e.dataTransfer.setData(
                          "application/x-uniflow-layer",
                          i.id,
                        );
                        e.dataTransfer.effectAllowed = "move";
                        dragLabel(
                          e,
                          ids.length > 1 ? ids.length + " layers" : a.title,
                        );
                        select([...ids]);
                      }}
                      onDragEnd={endLayerDrag}
                      aria-pressed={picked.has(i.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        closeMenus();
                        if (!picked.has(i.id)) select([i.id]);
                        at({ object: true, x: e.clientX, y: e.clientY });
                      }}
                      onClick={(e) => {
                        if (e.shiftKey || e.ctrlKey || e.metaKey)
                          select(
                            picked.has(i.id)
                              ? sel.filter((v) => v !== i.id)
                              : [...sel, i.id],
                          );
                        else {
                          select([i.id]);
                          if (narrow()) sidebar(false);
                        }
                      }}
                      onDoubleClick={() =>
                        i.graphic ? startRename(i) : jump(i)
                      }
                    >
                      {layerIcon(i, a)}
                      <span>{a.title}</span>
                    </button>
                  )}
                  <button
                    aria-label={i.locked ? "Unlock layer" : "Lock layer"}
                    aria-pressed={!!i.locked}
                    onClick={() =>
                      commit({
                        ...b,
                        items: b.items.map((v) =>
                          v === i ? { ...v, locked: !i.locked } : v,
                        ),
                      })
                    }
                  >
                    {i.locked ? <Lock /> : <Unlock />}
                  </button>
                  <button
                    aria-label={i.hidden ? "Show layer" : "Hide layer"}
                    aria-pressed={!!i.hidden}
                    onClick={() =>
                      commit({
                        ...b,
                        items: b.items.map((v) =>
                          v === i ? { ...v, hidden: !i.hidden } : v,
                        ),
                      })
                    }
                  >
                    {i.hidden ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                )}
              </LayerRows>
              {!layers.length && <p className="w-none">Nothing on this page yet.</p>}
            </div>
            {edge(0)}
          </>
        )}
      </aside>
      <div className="canvas-wrap">
        {popup === "Share" && (
          <Sharing
            memberCount={memberCount}
            project={project}
            owner={owner}
            home={home}
            mutate={mutate}
            close={closeMenus}
          />
        )}
        {renaming && (
          <Modal title="Rename page" close={() => rename("")}>
            <Form
              action="Save"
              cancel={() => rename("")}
              submit={async (data) => {
                const name = String(data.get("name")).trim();
                if (!name) return;
                const page = project.boards.find((v) => v.id === renaming);
                if (renaming === b.id) commit({ ...b, name });
                else if (page)
                  await mutate("layout", { board: { ...page, name } });
                rename("");
              }}
            >
              <input
                aria-label="Page name"
                required
                maxLength={100}
                name="name"
                defaultValue={
                  renaming === b.id
                    ? b.name
                    : project.boards.find((v) => v.id === renaming)?.name
                }
              />
            </Form>
          </Modal>
        )}
        {pageMenu && (
          <MenuList
            x={pageMenu.x}
            y={pageMenu.y}
            entries={[
              { name: "Rename", key: "F2" },
              {
                name: "Move up",
                key: "Alt+↑",
                disabled: canvasPages[0]?.id === pageMenu.id,
              },
              {
                name: "Move down",
                key: "Alt+↓",
                disabled: canvasPages.at(-1)?.id === pageMenu.id,
              },
              { name: "" },
              { name: "Delete", key: "⌫", disabled: canvasPages.length < 2 },
            ]}
            run={(action) => {
              const { id } = pageMenu;
              openPageMenu(undefined);
              if (action === "Rename") rename(id);
              if (action === "Move up") void shiftPage(id, -1);
              if (action === "Move down") void shiftPage(id, 1);
              if (action === "Delete") doomPage(id);
            }}
          />
        )}
        {doomedPage && (
          <Modal title="Delete page" close={() => doomPage("")}>
            <Form
              action="Delete"
              cancel={() => doomPage("")}
              submit={async () => {
                await removePage(doomedPage);
                doomPage("");
              }}
            >
              <p>
                {project.boards.find((v) => v.id === doomedPage)?.name} and all
                its layers will be deleted. This cannot be undone.
              </p>
            </Form>
          </Modal>
        )}
        {[
          "Upload SVG",
          "Paste SVG markup",
          "Add from selection",
          "Add to icon library",
        ].includes(popup) && (
          <Modal title={popup} close={closeMenus}>
            <Form
              action="Add icon"
              cancel={closeMenus}
              submit={async (d) => {
                const svg =
                  popup === "Add to icon library" && src
                    ? await fetch(
                        fileUrl(
                          (
                            src.versions.find((v) => v.id === item.pin) ||
                            latest(src)
                          ).file!,
                        ),
                      ).then((r) => r.text())
                    : popup === "Add from selection" && item?.graphic
                      ? shapeVector(item)
                      : popup === "Upload SVG"
                        ? await (d.get("file") as File).text()
                        : String(d.get("svg"));
                await mutate("asset", {
                  title: d.get("title"),
                  kind: "Logo",
                  body: "",
                  svg,
                  refs: [],
                });
                closeMenus();
              }}
            >
              <input
                aria-label="Icon name"
                placeholder="Group / Icon"
                name="title"
                maxLength={100}
                required
              />
              {popup === "Upload SVG" ? (
                <input type="file" name="file" accept=".svg" required />
              ) : popup === "Paste SVG markup" ? (
                <textarea
                  aria-label="SVG markup"
                  placeholder="Paste SVG markup here…"
                  name="svg"
                  required
                  spellCheck={false}
                />
              ) : null}
            </Form>
          </Modal>
        )}
        {libraryDelete && (
          <Modal title="Delete component" close={() => deleteMain(undefined)}>
            <Form
              action="Delete"
              cancel={() => deleteMain(undefined)}
              submit={async () => {
                await changeMain(libraryDelete);
                deleteMain(undefined);
              }}
            >
              <p>
                Remove {libraryDelete.graphic?.name} from Components? The main
                layer and its instances will remain as editable layers.
              </p>
            </Form>
          </Modal>
        )}
        {options && (
          <MenuList
            {...options}
            entries={[
              "Swap instance",
              "Reset all changes",
              "Use main size",
              "",
              "Detach instance",
            ].map((name) => ({ name }))}
            run={(action) => {
              showOptions(undefined);
              if (action === "Swap instance") openSwap(options.x, options.y);
              else if (action) void runCommand(action);
            }}
          />
        )}
        {swap && (
          <MenuList
            {...swap}
            componentPicker
            search={queryComponent}
            run={() => showSwap(undefined)}
            entries={components
              .filter((c) =>
                c
                  .graphic!.name.toLowerCase()
                  .includes(componentQuery.toLowerCase().trim()),
              )
              .map((c) => ({
                name: c.graphic!.name,
                checked: c.id === main?.id,
                action: () => {
                  if (c.id !== main?.id) replaceInstances(c);
                },
              }))}
          />
        )}
        {iconDialog && (
          <Modal
            title={
              iconDialog.action === "Delete" ? "Delete icon" : iconDialog.action
            }
            close={() => showIconDialog(undefined)}
          >
            <Form
              action={
                iconDialog.action === "Edit keywords"
                  ? "Save keywords"
                  : iconDialog.action
              }
              cancel={() => showIconDialog(undefined)}
              submit={async (d) => {
                const a = iconDialog.a;
                if (iconDialog.action === "Replace SVG") {
                  const f = d.get("file") as File;
                  const svg = f?.size
                    ? await f.text()
                    : String(d.get("svg") || "").trim();
                  if (!svg)
                    throw Error("Choose an SVG file or paste SVG markup.");
                  await mutate("asset", {
                    asset: a.id,
                    title: a.title,
                    svg,
                    body: "",
                    refs: [],
                  });
                } else if (iconDialog.action === "Rename") {
                  await mutate("metadata", {
                    asset: a.id,
                    title: String(d.get("title")).trim() || a.title,
                    folder: a.folder,
                    tags: a.tags,
                  });
                } else if (iconDialog.action === "Edit keywords") {
                  await mutate("metadata", {
                    asset: a.id,
                    title: a.title,
                    folder: a.folder,
                    tags: String(d.get("tags"))
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean)
                      .join(", "),
                  });
                } else {
                  await mutate("removeIcon", { asset: a.id });
                }
                showIconDialog(undefined);
              }}
            >
              {iconDialog.action === "Replace SVG" ? (
                <>
                  <p>Update {iconDialog.a.title} and its linked instances.</p>
                  <input
                    aria-label="Choose SVG"
                    name="file"
                    type="file"
                    accept=".svg,image/svg+xml"
                  />
                  <textarea
                    aria-label="SVG markup"
                    name="svg"
                    placeholder="Or paste SVG markup…"
                    spellCheck={false}
                  />
                </>
              ) : iconDialog.action === "Rename" ? (
                <input
                  autoFocus
                  required
                  name="title"
                  aria-label="Icon name"
                  maxLength={100}
                  defaultValue={iconDialog.a.title}
                  onFocus={(e) => e.target.select()}
                />
              ) : iconDialog.action === "Edit keywords" ? (
                <label className="field-label">
                  Other words to find {iconDialog.a.title} by
                  <input
                    name="tags"
                    maxLength={300}
                    placeholder="arrow, next, forward"
                    defaultValue={iconDialog.a.tags}
                  />
                </label>
              ) : (
                <p>
                  Remove {iconDialog.a.title} from Icons? Existing placements
                  will stay on the canvas as detached icons.
                </p>
              )}
            </Form>
          </Modal>
        )}
        {context && (
          <CanvasMenu
            point={context}
            vector={!!src?.versions.at(-1)?.vector}
            item={item}
            run={runCommand}
            styles={!!copiedStyles.current}
            paste={!!clip?.items.length}
            pages={project.boards
              .filter((v) => v.id !== b.id && v.mode !== "paper")
              .map((v) => ({ name: v.name, action: () => movePage(v.id) }))}
            path={
              item
                ? [...ancestors(item, b.items), item].map((i) => ({
                    name: source(i)?.title || "Layer",
                    action: () => select([i.id]),
                  }))
                : []
            }
          />
        )}
        {bubble && (
          <input
            className="cursor-note"
            style={{ left: bubble.x, top: bubble.y }}
            autoFocus
            aria-label="Cursor chat"
            placeholder="Type a message"
            onBlur={() => chat(undefined)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                tell(e.currentTarget.value);
                chat(undefined);
              }
              if (e.key === "Escape") chat(undefined);
            }}
          />
        )}
        {message && (
          <div
            className="canvas-toast"
            role="status"
          >
            {message}
          </div>
        )}
        {chipFor && <AgentChip key={chipFor.id} agent={chipFor} follows={!!watching} follow={(on) => follow(on ? chipFor.id : "")} />}
        <div className="canvas-top floatbar">
          <small className={status === "Saved" ? "sr-save" : ""}>
            {status}
          </small>
        </div>
        <div
          ref={view}
          data-following={!!watching}
          onPointerDownCapture={() => follow("")}
          role="region"
          aria-label="Project canvas"
          className={
            "infinite " +
            (panning
              ? "grabbing"
              : pan || space
                ? "hand"
                : comment
                  ? "commenting"
                  : tool
                    ? "drawing-tool"
                    : "pointing")
          }
          onPointerLeave={() => {
            under.current = undefined;
            hover("");
          }}
          onPointerOver={(e) => {
            const id =
              (e.target as HTMLElement).closest<HTMLElement>(
                "[data-placement]",
              )?.dataset.placement || "";
            if (camera.target.current) under.current = id;
            else if (!drag.current) hover(id);
          }}
          style={{
            ["--ink" as string]: watching?.color,
            backgroundColor: b.background || "#f5f5f5",
          }}
          tabIndex={0}
          onContextMenu={(e) => {
            e.preventDefault();
            const el = e.target as HTMLElement;
            const target =
              el.closest<HTMLElement>("[data-placement]")?.dataset.placement;
            if (!target) select([]);
            else if (!picked.has(target)) select([target]);
            at({
              object: !!target,
              title: !!el.closest(".sheet-label"),
              x: e.clientX,
              y: e.clientY,
            });
          }}
          onDragOver={(e) => {
            e.preventDefault();
            sidebarDrop(e, false);
          }}
          onDragLeave={(e) => {
            if (
              e.relatedTarget instanceof Node &&
              e.currentTarget.contains(e.relatedTarget)
            )
              return;
            if (layerDrag.current.length) hintDrop(undefined);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (layerDrag.current.length) {
              sidebarDrop(e, true);
              return;
            }
            const files = [...e.dataTransfer.files];
            if (!files.length) return;
            const r = e.currentTarget.getBoundingClientRect();
            void importFiles(files, {
              x: (e.clientX - r.left - b.x) / b.zoom,
              y: (e.clientY - r.top - b.y) / b.zoom,
            });
          }}
          onPointerDown={(e) => begin(e)}
          onPointerMove={(e) => {
            // The release can happen outside the window. Nothing follows a pointer
            // that holds no button.
            if (drag.current && !e.buttons) finish();
            else move(e);
          }}
          onPointerUp={finish}
          onPointerCancel={() => {
            box(null);
            grabbing(false);
            if (drag.current?.mode === "pan") camera.finish(true);
            if (drag.current?.copying) select(drag.current.originalSelection!);
            if (drag.current) set(drag.current.board);
            drag.current = null;
            translate(undefined);
            hintDrop(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") select([]);
            if (e.key === "Enter" && item) editLayer(item);

            editKey(e);
          }}
        >
          {agents.map((a) => (
            <AgentCursor
              track={following === a.id ? track : undefined}
              key={a.id}
              agent={a}
              board={b}
              stream={camera.stream}
              stage={stage}
            />
          ))}
          <div
            className="world"
            ref={live}
          >
            {visibleLayers}
          </div>
          <div ref={camera.overlays} style={{ display: "contents" }}>
          {dropHint && (
            <>
              {dropHint.frame && (
                <div
                  className="drop-frame"
                  style={{
                    ...screen(dropHint.frame),
                    borderRadius: radiusCSS(dropHint.frame),
                  }}
                />
              )}
              {dropHint.guides?.map((g, k) => (
                <div
                  key={k}
                  className="snap-guide"
                  style={{ ...screen(g), minWidth: 1, minHeight: 1 }}
                >
                  {g.distance !== undefined && (
                    <span>{Math.round(g.distance * 10) / 10}</span>
                  )}
                </div>
              ))}
              {dropHint.line && (
                <div
                  className="drop-slot"
                  style={{
                    ...screen(dropHint.line),
                    minWidth: 3,
                    minHeight: 3,
                  }}
                />
              )}
            </>
          )}
          {measureTarget && area && (
            <>
              <div className="measure-outline" style={screen(measureTarget)} />
              {copyOrigin && (
                <div className="measure-outline" style={screen(area)} />
              )}
              {distances(area, measureTarget).map((g, k) => (
                <div
                  key={k}
                  className="measure-line"
                  data-vertical={!g.w}
                  style={{ ...screen(g), minWidth: 1, minHeight: 1 }}
                >
                  <span>{g.value}</span>
                </div>
              ))}
            </>
          )}
          {hovered &&
            !measureTarget &&
            !pan &&
            !space &&
            !tool &&
            !comment &&
            !rectangle &&
            !panning && (
              <div
                className="hover-box"
                style={{
                  ...screen(hovered),
                  borderRadius: radiusCSS(hovered),
                  transform:
                    "rotate(" +
                    (hovered.graphic?.rotation ??
                      hovered.presentation?.angle ??
                      0) +
                    "deg)",
                }}
              />
            )}
          {area &&
            !editing &&
            !comment &&
            !drag.current?.result && (
              <div
                className="selection-box"
                style={{
                  ...screen(area),
                  borderRadius:
                    selection.length === 1
                      ? radiusCSS(selection[0])
                      : undefined,
                  transform:
                    selection.length === 1
                      ? "rotate(" +
                        (selection[0].graphic?.rotation ??
                          selection[0].presentation?.angle ??
                          0) +
                        "deg)"
                      : undefined,
                }}
              >
                {!rectangle &&
                  !pan &&
                  !space &&
                  !tool &&
                  !selection.every((i) => i.locked) && (
                    <>
                      {["n", "e", "s", "w", "nw", "ne", "sw", "se"].map(
                        (edge) => (
                          <div
                            key={edge}
                            data-edge={edge}
                            className="selection-grip"
                            style={{
                              cursor: edge + "-resize",
                              ...(edge.length === 2 && {
                                marginLeft: `calc(${edge.includes("w") ? cornerInset(edge) : -cornerInset(edge)}px * var(--zoom))`,
                                marginTop: `calc(${edge.includes("n") ? cornerInset(edge) : -cornerInset(edge)}px * var(--zoom))`,
                              }),
                            }}
                            onPointerDown={(e) => begin(e, selection[0], edge)}
                          />
                        ),
                      )}
                      {!measureTarget && (
                        <span>
                          {sizeCaption(area.w, "width")} ×{" "}
                          {sizeCaption(area.h, "height")}
                        </span>
                      )}
                    </>
                  )}
              </div>
            )}
          </div>
          <Notes
            stream={camera.stream}
            ctx={commentContext}
            view={view.current}
            pin={pin}
            visible={comment || pins}
          />
          {rectangle && (
            <div
              className="marquee"
              style={{
                left: rectangle.x,
                top: rectangle.y,
                width: rectangle.w,
                height: rectangle.h,
              }}
            />
          )}
        </div>
        {tool && isInk(tool) && (
          <InkPad key={tool} kind={tool} view={b} done={(d) => void keepInk(tool, d)} stop={() => arm("")} />
        )}
        <CanvasTools now={toolNow} pick={pickTool} graphics={() => openLibrary(true)} pieces={() => fromLibrary()} />
        {library && <AssetDialog shelf="graphics" close={() => openLibrary(false)} add={(file) => importFiles([file])} />}
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          aria-label="Images from this computer"
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            e.target.value = "";
            void importFiles(list);
          }}
        />
        <div className="d-corner">
          <div className="zoom-tools">
            <button type="button" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!history.current.past.length} onClick={() => undo()}>
              <Undo2 />
            </button>
            <button type="button" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!history.current.future.length} onClick={() => undo(true)}>
              <Redo2 />
            </button>
            <Menu
              label="Zoom"
              options={[
                { value: "in", label: "Zoom in", hint: "+" },
                { value: "out", label: "Zoom out", hint: "-" },
                "-",
                { value: "fit", label: "Zoom to fit", hint: "Shift 1" },
                { value: "selection", label: "Zoom to selection", hint: "Shift 2", disabled: !item },
                "-",
                ...[50, 100, 200].map((n) => ({ value: String(n), label: "Zoom to " + n + "%", hint: n === 100 ? "Shift 0" : undefined })),
              ]}
              pick={(v) =>
                v === "in" ? zoom(nextZoom(b.zoom, 1)) : v === "out" ? zoom(nextZoom(b.zoom, -1)) : v === "fit" ? fit() : v === "selection" ? fit(selected) : zoom(Number(v) / 100)
              }
              button={(show) => (
                <button type="button" aria-label="Zoom" title="Zoom" ref={camera.percent} className="d-zoom" onClick={show}>
                  {Math.round(b.zoom * 100) + "%"}
                </button>
              )}
            />
          </div>
          <CanvasHelp
            show={popup === "Help"}
            toggle={() => pop(popup === "Help" ? "" : "Help")}
            notify={tell}
            command={() => void runCommand("Command menu")}
          />
        </div>
      </div>
      <aside
        className="d-card"
        data-side="right"
        data-open={rightOpen}
        aria-label={comment ? "Comments" : "Properties"}
        style={rightOpen ? { width: widths[1] } : undefined}
      >
        <header>
          <button
            type="button"
            className="d-fold"
            aria-expanded={rightOpen}
            data-main={!comment && !!(item?.component || item?.instanceOf) || undefined}
            aria-label={rightOpen ? "Hide properties" : "Show properties"}
            onClick={toggleRight}
          >
            {comment ? (
              <span>Comments</span>
            ) : !item ? (
              <span>Canvas</span>
            ) : (
              <>
                {selected.length > 1 ? <Copy /> : layerIcon(item, src!)}
                <span>{selected.length > 1 ? selected.length + " layers" : src?.title}</span>
              </>
            )}
            <ChevronsUpDown />
          </button>
          {rightOpen && !comment && item && (
            <>
              <button
                type="button"
                aria-label="Layer actions"
                title="More actions"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  closeMenus();
                  at({ object: true, x: r.left - 190, y: r.bottom + 4 });
                }}
              >
                <Ellipsis />
              </button>
              {item.graphic && !item.instanceOf && selected.length === 1 && (
                <button
                  type="button"
                  className="component-toggle"
                  title={item.component ? "Remove component" : "Create component"}
                  aria-label="Create component"
                  aria-pressed={!!item.component}
                  onClick={() => patch({ component: !item.component })}
                >
                  <Component />
                </button>
              )}
            </>
          )}
        </header>
        {rightOpen &&
          (comment ? (
            <CommentsPanel
              ctx={{ ...commentContext, focus: (t) => focusThread(t, true) }}
              close={() => arm("")}
            />
          ) : (
            <div className="d-props">
              {!item ? (
                <div className="property-stack">
                  <section>
                    <div className="prop-title">Page color</div>
                    <Swatch name="Page color" value={b.background || "#f5f5f5"} update={(background) => commit({ ...b, background })} />
                  </section>
                </div>
              ) : (
                <Inspector
                  key={item.id}
                  item={offset && moving?.has(item.id) ? { ...item, x: item.x + offset.x, y: item.y + offset.y } : item}
                  items={b.items}
                  tokens={tokens}
                  asset={src}
                  icons={icons}
                  multiple={selected.length > 1}
                  align={align}
                  change={(items) => commit({ ...b, items })}
                  themes={
                    project.themes?.length && item.graphic?.type === "Frame"
                      ? { list: project.themes, set: (theme) => commit(withValues({ ...b, items: b.items.map((i) => (i.id === item.id ? { ...i, theme } : i)) }, tokens)) }
                      : undefined
                  }
                  component={
                    main && (item.component ? selected.length === 1 : instances.length === selected.length) ? (
                      <section className="d-component">
                        <div className="prop-title">
                          Component
                          {item.instanceOf && (
                            <>
                              <button
                                type="button"
                                title="Reset all changes"
                                aria-label="Reset properties"
                                onClick={() => replaceInstances(main, true)}
                              >
                                <RotateCcw />
                              </button>
                              <button type="button" title="Go to main component" aria-label="Go to main component" onClick={() => goMain(main)}>
                                <ArrowRight />
                              </button>
                            </>
                          )}
                        </div>
                        {item.instanceOf && (
                          <button
                            type="button"
                            className="d-swap"
                            aria-label="Swap instance"
                            title="Swap for another component"
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              openSwap(r.left, r.bottom + 4);
                            }}
                          >
                            <Component />
                            <span>{main.graphic?.name}</span>
                            <ChevronDown />
                          </button>
                        )}
                        <VariantPanel
                          key={"variant-" + item.id}
                          main={main}
                          selection={selected}
                          uses={
                            item.component
                              ? pagesWithComponents.flatMap((page) =>
                                  page.items
                                    .filter((i) => i.instanceOf === main.id)
                                    .map((i) => ({ page: page.name, item: i })),
                                )
                              : []
                          }
                          focus={goMain}
                          remove={() => patch({ component: false })}
                          change={(axes, choices) =>
                            commit({
                              ...b,
                              items: previewVariant(
                                b.items,
                                main,
                                axes,
                                choices,
                              ),
                            })
                          }
                          choose={(id, value) => {
                            const choices = { ...item.choices };
                            delete choices[id];
                            choices[id] = value;
                            let items = b.items;
                            if (item.component)
                              items = previewVariant(
                                items,
                                main,
                                main.variants!,
                                choices,
                              );
                            else
                              for (const target of instances)
                                if (!target.locked)
                                  items = chooseVariant(
                                    items,
                                    target,
                                    sourcePage(main),
                                    main,
                                    { ...target.choices, [id]: value },
                                  );
                            commit({ ...b, items: reflow(b.items, items) });
                          }}
                        />
                      </section>
                    ) : undefined
                  }
                  colors={
                    palette.length > 1 && (
                  <>
                    <section>
                      <div className="prop-title">Selection colors</div>
                      {palette.map((color) => (
                        <div className="prop-row" key={color}>
                          <label className="page-fill">
                            <input
                              type="color"
                              aria-label={"Replace " + color}
                              defaultValue={color}
                              onBlur={(e) => {
                                const fill = e.target.value;
                                if (fill.toLowerCase() !== color.toLowerCase())
                                  commit({
                                    ...b,
                                    items: b.items.map((i) =>
                                      inSelection.includes(i) &&
                                      uses(i, color) &&
                                      !i.locked
                                        ? {
                                            ...i,
                                            graphic: {
                                              ...i.graphic!,
                                              ...(i.graphic!.fill === color ? { fill } : {}),
                                              ...(i.graphic!.spans
                                                ? {
                                                    spans: i.graphic!.spans.map((s) =>
                                                      s.fill === color ? { ...s, fill } : s,
                                                    ),
                                                  }
                                                : {}),
                                            },
                                          }
                                        : i,
                                    ),
                                  });
                              }}
                            />
                            {color.replace("#", "").toUpperCase()}
                            <small>
                              {
                                inSelection.filter(
                                  (i) => uses(i, color),
                                ).length
                              }
                            </small>
                          </label>
                          <button
                            title={"Select layers with " + color}
                            aria-label={"Select " + color}
                            onClick={() =>
                              select(
                                inSelection
                                  .filter((i) => uses(i, color))
                                  .map((i) => i.id),
                              )
                            }
                          >
                            <Target />
                          </button>
                        </div>
                      ))}
                    </section>
                  </>
                    )
                  }
                />
              )}
              <ExportPanel work={exportWork()} tell={tell} />
            </div>
          ))}
        {rightOpen && edge(1)}
      </aside>
      <Who>
        {agents.length > 0 && (
          <Menu
            label="Agents in this file"
            options={[
              ...agents.map((a) => {
                const page = project.boards.find((p) => p.id === a.page);
                return {
                  value: a.id,
                  label: (following === a.id ? "Stop following " : "Follow ") + a.name,
                  icon: <span className="studio d-agent"><AgentAvatar agent={a} /></span>,
                  about: a.action + (page ? " · " + page.name : "") + " · " + a.access,
                };
              }),
              "-",
              { value: "", label: "Agent connections", icon: <Plug /> },
            ]}
            pick={(id) => {
              if (!id) return go(url("agents"));
              follow(following === id ? "" : id);
              if (narrow()) {
                props(false);
                sidebar(false);
              }
            }}
            button={(show) => (
              <button type="button" className="d-agents" aria-label={agents.length === 1 ? agents[0].name + " is here" : agents.length + " agents are here"} title="Agents in this file" onClick={show}>
                {agents.slice(0, 3).map((a) => (
                  <span key={a.id} className="studio d-agent">
                    <AgentAvatar agent={a} />
                  </span>
                ))}
                {agents.length > 3 && <span>+{agents.length - 3}</span>}
              </button>
            )}
          />
        )}
      </Who>
      {!desktop && (
        <Top>
          <Button
            className="w-share d-share"
            onClick={() => {
              closeMenus();
              pop("Share");
            }}
          >
            Share
          </Button>
        </Top>
      )}
    </div>
  );
}
