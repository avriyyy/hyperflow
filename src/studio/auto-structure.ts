import { ancestors, bounds, contains } from "./gestures";
import { maxLayers, type Placement } from "./model";

const area = (i: Placement) => i.w * i.h;
const plain = (i: Placement) =>
  !i.component &&
  !i.instanceOf &&
  !i.sourceLayer &&
  !i.hidden &&
  !i.locked &&
  !i.group &&
  !i.graphic?.rotation &&
  !i.presentation?.angle;
const flexible = (i: Placement) =>
  !i.presentation?.flow || i.presentation.flow === "Freeform";

// Derive Flex only where the original coordinates can be reproduced exactly.
// A freeform illustration must never turn into an evenly spaced icon strip.
function stack(parent: Placement, children: Placement[]) {
  if (
    children.length < 2 ||
    parent.presentation?.flow ||
    children.some(
      (i) =>
        !plain(i) ||
        i.presentation?.mx ||
        i.presentation?.my ||
        i.presentation?.width ||
        i.presentation?.height,
    )
  )
    return;
  for (const column of [false, true]) {
    const axis = column ? "y" : "x",
      size = column ? "h" : "w",
      cross = column ? "x" : "y",
      other = column ? "w" : "h";
    const first = children[0],
      gap = children[1][axis] - first[axis] - first[size];
    if (
      gap < 0 ||
      gap > 128 ||
      children.some(
        (i, n) =>
          n &&
          Math.abs(
            i[axis] - children[n - 1][axis] - children[n - 1][size] - gap,
          ) > 0.001,
      )
    )
      continue;
    const pad = first[axis] - parent[axis];
    const align = [0, 0.5, 1].find((r) =>
      children.every(
        (i) =>
          Math.abs(i[cross] + r * i[other] - first[cross] - r * first[other]) <
          0.001,
      ),
    );
    if (align === undefined) continue;
    const inset =
      align === 0
        ? first[cross] - parent[cross]
        : align === 1
          ? parent[cross] + parent[other] - first[cross] - first[other]
          : 0;
    if (
      align === 0.5 &&
      Math.abs(
        first[cross] + first[other] / 2 - parent[cross] - parent[other] / 2,
      ) > 0.001
    )
      continue;
    if (inset < 0 || pad < 0 || inset > 3000 || pad > 3000) continue;
    parent.presentation = {
      ...parent.presentation,
      flow: "Flex",
      column,
      align: align * (column ? 2 : 6),
      gap,
      rowGap: gap,
      px: column ? inset : pad,
      py: column ? pad : inset,
    };
    return;
  }
}

export function structureLayers(
  items: Placement[],
  fresh: Set<string>,
  id: () => string,
) {
  if (!fresh.size) return items;
  const out = items.slice();
  const permitted = (f: Placement, i: Placement) => {
    const chain = ancestors(f, items);
    return (
      !chain.some((p) => p === i || !plain(p)) &&
      (!f.selectAsUnit || f.autoContainer)
    );
  };
  const order = new Map(items.map((i, n) => [i.id, n]));
  const firstNew = items.findIndex((i) => fresh.has(i.id));
  for (const i of items)
    if (
      fresh.has(i.id) &&
      ["Rectangle", "Ellipse", "Frame"].includes(i.graphic?.type || "") &&
      i.selectAsUnit === undefined
    )
      i.autoContainer = true;
  const eligible = (i: Placement) => fresh.has(i.id) && plain(i);
  const frames = out
    .filter((i) => i.graphic?.type === "Frame" && plain(i) && flexible(i))
    .sort((a, b) => area(a) - area(b));
  for (const i of out) {
    if (!eligible(i) || i.parentFrame) continue;
    const parent = frames.find(
      (f) => area(f) > area(i) && contains(f, i) && permitted(f, i),
    );
    if (parent) {
      i.parentFrame = parent.id;
      i.explicitParent = true;
      if (i.graphic?.type === "Frame") i.hideLabel ??= true;
    }
  }
  function wrap(list: Placement[], name: string, unit: boolean) {
    if (out.length >= maxLayers) return;
    const parentFrame = list[0].parentFrame;
    const wrapper: Placement = {
      id: id(),
      asset: id(),
      ...bounds(list),
      parentFrame,
      explicitParent: true,
      hideLabel: true,
      selectAsUnit: unit,
      autoContainer: unit,
      graphic: {
        type: "Frame",
        name: name.slice(0, 100),
        fill: "#ffffff",
        opacity: 0,
        content: "",
        size: 16,
        weight: 400,
        radius: 0,
        rotation: 0,
      },
    };
    // Keep existing layers as a prefix for concurrent merges. When several
    // older backings gain labels together, preserve their relative order
    // instead of tying all their wrappers at the first new index.
    const index = order.get(list[0].id)!;
    order.set(
      wrapper.id,
      index < firstNew ? firstNew - 1 + (index + 1) / (firstNew + 1) : index,
    );
    for (const i of list) {
      i.parentFrame = wrapper.id;
      i.explicitParent = true;
      if (i.graphic?.type !== "Frame") delete i.autoContainer;
    }
    out.push(wrapper);
    fresh.add(wrapper.id);
    return wrapper;
  }
  // Work back to front so an inner button can be part of a larger card.
  const siblings = new Map<string, Placement[]>();
  for (const i of items) {
    const key = i.parentFrame || "";
    if (!siblings.has(key)) siblings.set(key, []);
    siblings.get(key)!.push(i);
  }
  for (const [key, list] of siblings) {
    const owner = items.find((f) => f.id === key);
    if (
      owner &&
      (!plain(owner) ||
        !flexible(owner) ||
        (owner.selectAsUnit && !owner.autoContainer))
    )
      continue;
    for (let n = list.length - 2; n >= 0; n--) {
      const bg = list[n];
      if (
        !plain(bg) ||
        !["Rectangle", "Ellipse"].includes(bg.graphic?.type || "") ||
        bg.w < 16 ||
        bg.h < 16 ||
        bg.selectAsUnit !== undefined ||
        (!fresh.has(bg.id) && !bg.autoContainer)
      )
        continue;
      // Some agents send backgrounds first, then labels. Look beyond
      // disjoint siblings, but never move content across an overlapping layer.
      const block = [bg];
      for (const child of list.slice(n + 1)) {
        if (
          child.x >= bg.x + bg.w ||
          child.x + child.w <= bg.x ||
          child.y >= bg.y + bg.h ||
          child.y + child.h <= bg.y
        )
          continue;
        if (!eligible(child) || area(child) >= area(bg) || !contains(bg, child))
          break;
        block.push(child);
      }
      if (block.length === 1) continue;
      const label = block
        .find((i) => i.graphic?.type === "Text")
        ?.graphic?.content.trim();
      if (!label && block.length < 3 && bg.graphic?.type !== "Ellipse")
        continue;
      if (!fresh.has(bg.id) && out.length < maxLayers) {
        const copy = { ...bg };
        out[out.indexOf(bg)] = copy;
        block[0] = copy;
      }
      const unit = wrap(block, label || bg.graphic!.name, true);
      if (unit) {
        const moved = new Set(block.slice(1));
        list[n] = unit;
        for (let k = list.length - 1; k > n; k--)
          if (moved.has(list[k])) list.splice(k, 1);
      }
    }
    // Include repeated native cards even if the caller provided no group flags.
    for (const child of list) {
      if (
        eligible(child) &&
        child.autoContainer &&
        child.graphic?.type === "Frame" &&
        child.parentFrame &&
        child.selectAsUnit === undefined &&
        (child.h <= 120 || (child.w <= 320 && child.h <= 360)) &&
        items.some((i) => i.parentFrame === child.id)
      )
        child.selectAsUnit = true;
    }
    // Consecutive matching units make a row or column without disturbing z-order.
    for (let n = 0; n + 1 < list.length; n++) {
      const first = list[n];
      if (!eligible(first) || !first.selectAsUnit) continue;
      const row = [first];
      for (const next of list.slice(n + 1)) {
        if (
          !eligible(next) ||
          !next.selectAsUnit ||
          next.w !== first.w ||
          next.h !== first.h
        )
          break;
        row.push(next);
      }
      if (row.length < 2) continue;
      const trial = {
        ...first,
        ...bounds(row),
        presentation: undefined,
      } as Placement;
      stack(trial, row);
      if (!trial.presentation) continue;
      const group = wrap(
        row,
        trial.presentation.column ? "Rows" : "Row",
        false,
      );
      if (group) {
        group.presentation = trial.presentation;
        list.splice(n, row.length, group);
      }
    }
  }
  for (const f of frames) {
    if (!f.parentFrame || !f.autoContainer) continue;
    const children = out.filter((i) => i.parentFrame === f.id);
    if (!children.some(eligible)) continue;
    const frame = eligible(f) ? f : { ...f };
    if (
      children.length >= 2 &&
      children.every(eligible) &&
      children.every((c) => contains(frame, c))
    )
      stack(frame, children);
    if (f.h <= 120 || (f.w <= 320 && f.h <= 360)) frame.selectAsUnit = true;
    if (frame !== f) out[out.indexOf(f)] = frame;
  }
  return out.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}
