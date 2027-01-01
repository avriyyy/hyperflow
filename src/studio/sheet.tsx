import {
  memo,
  type RefObject,
  type PointerEvent,
  type MouseEvent,
} from "react";
import { FileText, Group, Lock } from "lucide-react";
import {
  type Placement,
  type Asset,
  type Graphic,
  latest,
  fileUrl,
  publicPicture,
} from "./model";
import { turnedCut, type Cut } from "./gestures";
import { backgroundCSS, baseColor, cornerCSS } from "./paint";
import { fontCSS } from "./fonts";
import { effectStyle } from "./graphics";
import { VectorImage } from "./vector";
import { copyStyle, RichText, TextEditor } from "./rich-text-view";
import type { CameraStream } from "./camera";

export type SheetActions = {
  begin: (e: PointerEvent<HTMLDivElement>, i: Placement) => void;
  open: (e: MouseEvent<HTMLDivElement>, i: Placement) => void;
  focus: (i: Placement) => void;
  rename: (i: Placement) => void;
  asset: (id: string) => void;
  close: () => void;
  save: (
    i: Placement,
    before: Graphic,
    after: Graphic,
    bound?: Record<string, string | undefined>,
  ) => void;
};

export const Sheet = memo(function Sheet({
  i,
  a,
  clip,
  reveal,
  glide,
  selected,
  editing,
  moving,
  actions,
  stream,
}: {
  i: Placement;
  a?: Asset;
  clip?: Cut;
  reveal?: { kind: string; style: React.CSSProperties };
  glide?: number;
  selected: boolean;
  editing: boolean;
  moving: boolean;
  actions: RefObject<SheetActions>;
  stream: CameraStream;
}) {
  const p = i.presentation;
  const transform =
    "rotate(" +
    (i.graphic?.rotation ?? p?.angle ?? 0) +
    "deg) scale(" +
    (p?.flipX ? -1 : 1) +
    "," +
    (p?.flipY ? -1 : 1) +
    ")";

  const turned = clip && turnedCut(i, clip);
  const clipPath = turned
    ? "polygon(" +
      turned
        .map(([x, y]) => x.toFixed(2) + "px " + y.toFixed(2) + "px")
        .join(",") +
      ")"
    : clip
      ? "inset(" +
        (clip.y - i.y) +
        "px " +
        (i.x + i.w - clip.x - clip.w) +
        "px " +
        (i.y + i.h - clip.y - clip.h) +
        "px " +
        (clip.x - i.x) +
        "px round " +
        clip.corners.map((r) => r + "px").join(" ") +
        ")"
      : undefined;
  if (i.graphic) {
    const g = i.graphic;
    return (
      <div
        key={i.id}
        data-moving={moving || undefined}
        data-placement={i.id}
        data-reveal={reveal?.kind}
        data-glide={glide}
        aria-label={g.name}
        tabIndex={0}
        className={"sheet native " + (selected ? "selected" : "")}
        style={{
          left: i.x,
          top: i.y,
          width: i.w,
          height: i.h,
          background:
            g.type === "Text"
              ? g.background || "transparent"
              : backgroundCSS(g),
          color: g.type === "Text" ? baseColor(g) || "transparent" : g.fill,
          mixBlendMode: p?.blend,
          fontSize: g.size,
          ...fontCSS(g),
          borderRadius: g.type === "Ellipse" ? "50%" : cornerCSS(g),
          opacity: g.opacity,
          ...effectStyle(g),
          ...reveal?.style,
          translate: moving ? "0px" : undefined,
          transform,
          clipPath:
            g.mask === "circle"
              ? "ellipse(50% 50%)"
              : g.mask === "diamond"
                ? "polygon(50% 0,100% 50%,50% 100%,0 50%)"
                : clipPath,
          textAlign: g.textAlign,
          lineHeight: g.leading ?? 1.12,
          letterSpacing:
            g.tracking === undefined ? undefined : g.tracking + "px",
        }}
        onPointerDown={(e) => actions.current.begin(e, i)}
        onDoubleClick={(e) => {
          actions.current.open(e, i);
        }}
        onFocus={() => {
          actions.current.focus(i);
        }}
      >
        {g.type === "Frame" && !i.hideLabel && (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              actions.current.rename(i);
            }}
            onPointerDown={(e) => actions.current.begin(e, i)}
            className="sheet-label"
            ref={(el) => {
              if (!el) return;
              stream.labels.set(el, i.w);
              const z = stream.zoom;
              el.style.transform = "scale(" + 1 / z + ")";
              el.style.width = Math.max(80, i.w * z) + "px";
              return () => {
                stream.labels.delete(el);
              };
            }}
            style={{ transformOrigin: "bottom left" }}
          >
            {g.name}
          </div>
        )}
        {editing ? (
          <div className="native-copy" style={copyStyle(i, true)}>
            <TextEditor
              id={i.id}
              graphic={g}
              close={() => actions.current.close()}
              save={(before, after, bound) =>
                actions.current.save(i, before, after, bound)
              }
            />
          </div>
        ) : g.content ? (
          <div className="native-copy" style={copyStyle(i)}>
            <RichText i={i} />
          </div>
        ) : null}
      </div>
    );
  }
  if (!a) return null;
  const r = a.versions.find((r) => r.id === i.pin) || latest(a);
  const url = publicPicture(r.url)
  return (
    <div
      className={
        "sheet " +
        (selected ? "selected " : "") +
        (a.kind === "Note" ? "sticky-note" : "")
      }
      key={i.id}
      data-moving={moving || undefined}
      data-placement={i.id}
      data-reveal={reveal?.kind}
      data-glide={glide}
      tabIndex={0}
      aria-label={a.title}
      style={{
        ...reveal?.style,
        left: i.x,
        top: i.y,
        width: i.w,
        height: i.h,
        translate: moving ? "0px" : undefined,
        transform,
        clipPath,
        mixBlendMode: p?.blend,
        opacity: p?.alpha,
        ...(r.file || url
          ? {
              background: "transparent",
              border: 0,
              boxShadow: "none",
              borderRadius: 0,
            }
          : {}),
      }}
      onFocus={() => {
        actions.current.focus(i);
      }}
      onPointerDown={(e) => actions.current.begin(e, i)}
      onDoubleClick={() => {
        actions.current.asset(a!.id);
      }}
    >
      {!r.file && !url && (
        <div className="sheet-label">
          {i.locked ? <Lock /> : i.group ? <Group /> : <FileText />}
          {a.title}{" "}
          <small>
            {i.pin ? "Pinned" : a.approved === r.id ? "Approved" : "Draft"}
          </small>
        </div>
      )}{" "}
      {url ? (
        <img src={url} crossOrigin="anonymous" referrerPolicy="no-referrer" draggable={false} loading="lazy" alt={a.title} />
      ) : r.file && r.vector ? (
        <VectorImage
          file={r.file}
          name={a.title}
          p={p}
          className={a.kind === "Logo" ? "vector-icon" : "vector-artwork"}
        />
      ) : r.file && a.kind === "Logo" ? (
        <div
          className="placed-icon"
          style={{
            filter: p?.stroke
              ? [0, 90, 180, 270]
                  .map(
                    (deg) =>
                      "drop-shadow(" +
                      Math.round(Math.cos((deg * Math.PI) / 180)) * p.stroke! +
                      "px " +
                      Math.round(Math.sin((deg * Math.PI) / 180)) * p.stroke! +
                      "px 0 " +
                      (p.tint || "#202027") +
                      ")",
                  )
                  .join(" ")
              : undefined,
          }}
        >
          <div
            style={
              p?.tint
                ? {
                    background: p.tint,
                    mask:
                      "url(" + fileUrl(r.file) + ") center / contain no-repeat",
                  }
                : {
                    background:
                      "url(" + fileUrl(r.file) + ") center / contain no-repeat",
                  }
            }
          />
        </div>
      ) : (
        r.file && (
          <img
            src={fileUrl(r.file)}
            draggable={false}
            loading="lazy"
            alt={a.title}
          />
        )
      )}
    </div>
  );
});
