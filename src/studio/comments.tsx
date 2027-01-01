import { useCameraPosition, type CameraStream } from "./camera";
import { twoLetters } from "../work/parts";
import { useEffect, useState, useRef, type ReactNode } from "react";
import {
  ArrowUp,
  AtSign,
  Paperclip,
  CheckCircle2,
  X,
  Search,
  Ellipsis,
  SmilePlus,
  Files,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type {
  Board,
  Project,
  Thread,
  CommentMessage,
  CommentFile,
} from "./model";
import { api, projectURL } from "./client";

type Point = { x: number; y: number };
type User = { email: string; name: string };
type Context = {
  board: Board;
  project: Project;
  people: User[];
  photo?: string;
  active: string;
  focus: (c?: Thread) => void;
  update: (comments: Thread[]) => void;
  notify: (s: string) => void;
};
export const threadId = (c: Thread) => c.id || [c.x, c.y].join("_");
const href = (p: Project, b: Board, c: Thread) =>
  projectURL(p.id, "canvas/" + b.id) + "#comment=" + threadId(c);
function time(t?: number) {
  const m = Math.floor((Date.now() - (t || Date.now())) / 60000);
  return m < 1
    ? "now"
    : m < 60
      ? m + "m"
      : m < 1440
        ? Math.floor(m / 60) + "h"
        : Math.floor(m / 1440) + "d";
}
function FileLink({ file }: { file: CommentFile }) {
  const url = "/api/attachment/" + file.id;
  return (
    <a
      className="comment-file"
      href={url}
      download={file.name}
      title={file.name}
    >
      {file.image ? <img src={url} alt="" /> : <Paperclip />}
      <span>{file.name}</span>
    </a>
  );
}
function Editor({
  ctx,
  initial,
  submit,
  label,
  cancel,
}: {
  ctx: Context;
  initial?: CommentMessage;
  submit: (v: CommentMessage) => void;
  label: string;
  cancel: () => void;
}) {
  const [body, write] = useState(initial?.body || ""),
    [files, attach] = useState<CommentFile[]>(initial?.files || []),
    [busy, wait] = useState(false),
    [err, error] = useState(""),
    [cursor, move] = useState(0),
    [index, highlight] = useState(0);
  const input = useRef<HTMLInputElement>(null),
    field = useRef<HTMLTextAreaElement>(null);
  const match = body.slice(0, cursor).match(/(?:^|\s)@([^\s@]*)$/);
  const options = match
    ? ctx.people
        .filter((u) =>
          (u.name + " " + u.email)
            .toLowerCase()
            .includes(match[1].toLowerCase()),
        )
        .slice(0, 5)
    : [];
  function insert(value: string, start = cursor) {
    const next =
      body.slice(0, start) +
      value +
      body.slice(field.current?.selectionEnd ?? cursor);
    if (next.length > 1000) return;
    write(next);
    const pos = start + value.length;
    move(pos);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(pos, pos);
    });
  }
  const mention = (u: User) =>
    insert("@" + u.name + " ", cursor - (match?.[1].length || 0) - 1);
  async function upload(list: FileList) {
    if (busy || !list.length) return;
    const batch = Array.from(list);
    if (
      batch.length + files.length > 5 ||
      batch.some((f) => !f.size || f.size > 5242880 || f.name.length > 255)
    ) {
      error("Up to 5 files, 5 MB each.");
      return;
    }
    wait(true);
    error("");
    try {
      for (const f of batch) {
        const bytes = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(Error("Cannot read file"));
          reader.readAsDataURL(f);
        });
        const { id } = await api<{ id: string }>("attachment", {
          project: ctx.project.id,
          bytes,
        });
        attach((v) => [
          ...v,
          {
            id,
            name: f.name,
            image: /^image\/(png|webp|jpeg|gif)$/.test(f.type),
          },
        ]);
      }
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
      if (input.current) input.current.value = "";
    }
  }
  const ready = !busy && !!(body.trim() || files.length);
  function send() {
    if (!ready) return;
    submit({
      author: ctx.people[0].name,
      created: Date.now(),
      ...initial,
      body: body.trim(),
      files,
      mentions: ctx.people
        .filter((u) => body.includes("@" + u.name))
        .map((u) => u.email)
        .slice(0, 50),
    });
    write("");
    attach([]);
    move(0);
    error("");
  }
  return (
    <div
      className="comment-editor"
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.stopPropagation();
        e.preventDefault();
        void upload(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          void upload(e.clipboardData.files);
        }
      }}
    >
      <textarea
        autoFocus
        rows={1}
        placeholder={label + "…"}
        aria-label={label}
        ref={field}
        value={body}
        maxLength={1000}
        onSelect={(e) => move(e.currentTarget.selectionStart)}
        onChange={(e) => {
          write(e.target.value);
          move(e.target.selectionStart);
          highlight(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.stopPropagation();
            if (match) move(0);
            else cancel();
            return;
          }
          if (
            options.length &&
            ["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(e.key)
          ) {
            e.preventDefault();
            if (e.key === "Enter" || e.key === "Tab")
              mention(options[index] || options[0]);
            else
              highlight(
                (index + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
                  options.length,
              );
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      {!!options.length && (
        <div className="c-options">
          {options.map((u, i) => (
            <button
              key={u.email}
              aria-pressed={index === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mention(u)}
            >
              {u.name}
              <small>{u.email}</small>
            </button>
          ))}
        </div>
      )}
      {files.map((f) => (
        <div className="c-line" key={f.id}>
          <FileLink file={f} />
          <button
            aria-label="Remove attachment"
            onClick={() => attach(files.filter((v) => v !== f))}
          >
            <X />
          </button>
        </div>
      ))}
      {err && <small role="alert">{err}</small>}
      <div className="c-line">
        <input
          type="file"
          hidden
          multiple
          ref={input}
          onChange={(e) => {
            if (e.target.files) void upload(e.target.files);
          }}
        />
        {initial && <button onClick={cancel}>Cancel</button>}
        <button
          disabled={busy}
          title="Attach files"
          aria-label="Attach files"
          onClick={() => input.current?.click()}
        >
          <Paperclip />
        </button>
        <button
          aria-label="Mention someone"
          title="Mention someone"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            insert(cursor && !/\s/.test(body[cursor - 1]) ? " @" : "@")
          }
        >
          <AtSign />
        </button>
        <button
          className="c-send"
          disabled={!ready}
          aria-label={label}
          title={label}
          onClick={send}
        >
          <ArrowUp />
        </button>
      </div>
    </div>
  );
}
function Avatar({ ctx, author }: { ctx: Context; author?: string }) {
  return (
    <span className="c-face">
      {ctx.photo && (!author || author === ctx.people[0].name) ? (
        <img src={ctx.photo} alt="" />
      ) : (
        twoLetters(author || ctx.people[0].name)
      )}
    </span>
  );
}
function Message({
  ctx,
  m,
  change,
  remove,
  link,
}: {
  ctx: Context;
  m: CommentMessage;
  change: (m: CommentMessage) => void;
  remove: () => void;
  link: string;
}) {
  const [mode, set] = useState("");
  const me = ctx.people[0].email;
  function react(icon: string) {
    const users = m.reactions?.[icon] || [];
    change({
      ...m,
      reactions: {
        ...m.reactions,
        [icon]: users.includes(me)
          ? users.filter((u) => u !== me)
          : [...users, me],
      },
    });
    set("");
  }
  if (mode === "edit")
    return (
      <Editor
        ctx={ctx}
        label="Save comment"
        initial={m}
        cancel={() => set("")}
        submit={(v) => {
          change(v);
          set("");
        }}
      />
    );
  return (
    <div className="c-message" role="article">
      <div className="c-line">
        <Avatar ctx={ctx} author={m.author} />
        <b>{m.author || ctx.people[0].name}</b>
        <small>{time(m.created)}</small>
        <button
          title="Add reaction"
          aria-label="Add reaction"
          onClick={() => set(mode === "emoji" ? "" : "emoji")}
        >
          <SmilePlus />
        </button>
        <button
          aria-label="Comment actions"
          onClick={() => set(mode === "menu" ? "" : "menu")}
        >
          <Ellipsis />
        </button>
      </div>
      {mode === "menu" && (
        <div className="c-options">
          <button
            onClick={() => {
              navigator.clipboard.writeText(link).then(
                () => ctx.notify("Link copied"),
                () => ctx.notify("Cannot copy link"),
              );
              set("");
            }}
          >
            Copy link
          </button>
          <button onClick={() => set("edit")}>Edit comment</button>
          <button onClick={remove}>Delete comment</button>
        </div>
      )}
      {mode === "emoji" && (
        <div className="c-line c-emoji">
          {["👍", "❤️", "🔥", "👀", "🎉", "✅"].map((i) => (
            <button key={i} onClick={() => react(i)}>
              {i}
            </button>
          ))}
        </div>
      )}
      <p>
        {m.body.split(/(@[^\n]+)/g).map((part, i) => {
          const user = ctx.people.find((u) => part.startsWith("@" + u.name));
          return user ? (
            <span key={i}>
              <mark>@{user.name}</mark>
              {part.slice(user.name.length + 1)}
            </span>
          ) : (
            part
          );
        })}
      </p>
      {m.files?.map((f) => (
        <FileLink key={f.id} file={f} />
      ))}
      {Object.values(m.reactions || {}).some((users) => users.length) && (
        <div className="c-reactions">
          {Object.entries(m.reactions || {})
            .filter(([, users]) => users.length)
            .map(([icon, users]) => (
              <button
                key={icon}
                aria-pressed={users.includes(me)}
                onClick={() => react(icon)}
              >
                {icon} {users.length}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
export function Notes({
  stream,
  ctx,
  pin,
  view,
  visible,
}: {
  ctx: Context;
  stream: CameraStream;
  pin: Point | null;
  view: HTMLDivElement | null;
  visible: boolean;
}) {
  const [hover, peek] = useState("");
  const { board: b, active, focus, update } = ctx;
  const list = b.comments || [];
  const c = list.find((t) => threadId(t) === active);
  const camera = useCameraPosition(stream, b);
  const screen = (p: Point) => ({
    left: camera.x + p.x * camera.zoom,
    top: camera.y + p.y * camera.zoom,
  });
  const point = pin || c;
  const box = useRef<HTMLDivElement>(null);
  const [height, resize] = useState(76);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.target.clientHeight),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [active, pin]);
  useEffect(() => {
    if (c && box.current) {
      const el = box.current;
      el.scrollTop = el.scrollHeight;
    }
  }, [c?.replies?.length, active]);
  const close = () => focus();
  function renderBox(p: Point, content: ReactNode) {
    const { left, top } = screen(p);
    const width = Math.min(296, (view?.clientWidth || 320) - 16);
    return (
      <div
        ref={box}
        className="note-compose"
        role="dialog"
        aria-label={c ? "Comment thread" : "New comment"}
        style={{
          width,
          left: Math.max(
            8,
            left + 42 + width > (view?.clientWidth || 0)
              ? left - width - 8
              : left + 42,
          ),
          top: Math.max(
            8,
            Math.min(top - 32, (view?.clientHeight || 0) - height - 12),
          ),
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}
      >
        {content}
      </div>
    );
  }
  function patch(v: CommentMessage & Partial<Thread>) {
    update(list.map((t) => (t === c ? { ...t, ...v } : t)));
  }
  const replies = c?.replies || [];
  const link = c ? location.origin + href(ctx.project, b, c) : "";
  return (
    <>
      {list.map(
        (t) =>
          ((visible && !t.resolved) || t === c) && (
            <button
              key={threadId(t)}
              className="note-pin"
              aria-label={"Comment by " + (t.author || ctx.people[0].name)}
              style={screen(t)}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerEnter={() => peek(threadId(t))}
              onPointerLeave={() => peek("")}
              onClick={() => {
                peek("");
                focus(t);
              }}
            >
              <Avatar ctx={ctx} author={t.author} />
              {hover === threadId(t) && !point && (
                <span
                  className="c-preview"
                  style={
                    screen(t).left + 300 > (view?.clientWidth || 0)
                      ? { right: 40, left: "auto" }
                      : undefined
                  }
                >
                  <b>{t.author || ctx.people[0].name}</b> · {time(t.created)}
                  <span>{t.body || t.files?.[0]?.name}</span>
                  {!!t.replies?.length && (
                    <small>
                      {t.replies.length}{" "}
                      {t.replies.length === 1 ? "reply" : "replies"}
                    </small>
                  )}
                </span>
              )}
            </button>
          ),
      )}
      {pin && (
        <div className="note-pin" style={screen(pin)}>
          <Avatar ctx={ctx} />
        </div>
      )}
      {pin &&
        renderBox(
          pin,
          <Editor
            key={pin.x + "," + pin.y}
            ctx={ctx}
            label="Post comment"
            cancel={close}
            submit={(v) => {
              if (list.length >= 200)
                return ctx.notify("Comment limit reached");
              update([...list, { ...pin, ...v, id: crypto.randomUUID() }]);
              close();
            }}
          />,
        )}
      {c &&
        renderBox(
          c,
          <div key={active}>
            <div className="c-line c-title">
              <b>{b.name}</b>
              <button
                aria-label={c.resolved ? "Reopen thread" : "Resolve thread"}
                onClick={() => {
                  patch({ ...c, resolved: !c.resolved });
                  close();
                }}
              >
                <CheckCircle2 />
              </button>
              <button aria-label="Close comment thread" onClick={close}>
                <X />
              </button>
            </div>
            <Message
              ctx={ctx}
              m={c}
              link={link}
              change={patch}
              remove={() => {
                update(list.filter((t) => t !== c));
                close();
              }}
            />
            {replies.map((r, i) => (
              <Message
                key={r.created || i}
                ctx={ctx}
                m={r}
                link={link}
                change={(v) =>
                  patch({
                    ...c,
                    replies: replies.map((q) => (q === r ? v : q)),
                  })
                }
                remove={() =>
                  patch({ ...c, replies: replies.filter((q) => q !== r) })
                }
              />
            ))}
            {!c.resolved && (
              <Editor
                ctx={ctx}
                label="Reply"
                cancel={close}
                submit={(r) =>
                  replies.length < 200
                    ? patch({ ...c, replies: [...replies, r] })
                    : ctx.notify("Reply limit reached")
                }
              />
            )}
          </div>,
        )}
    </>
  );
}
export function CommentsPanel({
  ctx,
  close,
}: {
  ctx: Context;
  close: () => void;
}) {
  const [search, showSearch] = useState(false),
    [term, filter] = useState(""),
    [menu, set] = useState(""),
    [all, pages] = useState(false),
    [resolved, show] = useState(false),
    [unread, only] = useState(false);
  const boards = all
    ? ctx.project.boards.map((b) => (b.id === ctx.board.id ? ctx.board : b))
    : [ctx.board];
  const entries = boards
    .flatMap((b) =>
      (b.comments || []).map((t) => ({ b, t, last: t.replies?.at(-1) || t })),
    )
    .sort((a, b) => (b.last.created || 0) - (a.last.created || 0));
  const list = entries.filter(
    ({ t, last }) =>
      (resolved || !t.resolved) &&
      (!unread ||
        !localStorage.getItem(
          "read:" +
            ctx.people[0].email +
            ":" +
            threadId(t) +
            ":" +
            last.created,
        )) &&
      [t, ...(t.replies || [])].some((m) =>
        (m.body + " " + m.author).toLowerCase().includes(term.toLowerCase()),
      ),
  );
  return (
    <section
      className="comments-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          set("");
          showSearch(false);
          filter("");
        }
      }}
    >
      <div className="c-line">
        <b>Comments</b>
        <button
          aria-label="Search comments"
          onClick={() => {
            showSearch(!search);
            filter("");
            set("");
          }}
        >
          <Search />
        </button>
        <button
          aria-label="Comment options"
          onClick={() => set(menu === "options" ? "" : "options")}
        >
          <Ellipsis />
        </button>
        <button aria-label="Close comments" onClick={close}>
          <X />
        </button>
      </div>
      {search && (
        <input
          autoFocus
          type="search"
          placeholder="Search comments"
          value={term}
          onChange={(e) => filter(e.target.value)}
        />
      )}
      {menu === "options" && (
        <div className="c-options">
          <button
            onClick={() => {
              show(!resolved);
              set("");
            }}
          >
            {resolved ? "Hide" : "Show"}{" "}
            {entries.filter((v) => v.t.resolved).length} resolved
          </button>
          <button
            onClick={() => {
              ctx.focus();
              set("");
            }}
          >
            Close thread
          </button>
        </div>
      )}
      <div className="c-line c-tabs">
        <button aria-pressed={!unread} onClick={() => only(false)}>
          All {entries.filter((v) => !v.t.resolved).length}
        </button>
        <button aria-pressed={unread} onClick={() => only(true)}>
          Unread
        </button>
        <button
          aria-label="Comment pages"
          onClick={() => set(menu === "pages" ? "" : "pages")}
        >
          <Files />
          {all ? "All pages" : "This page"}
          {menu === "pages" ? <ChevronUp /> : <ChevronDown />}
        </button>
      </div>
      {menu === "pages" && (
        <div className="c-options">
          {["This page", "All pages"].map((l, i) => (
            <button
              key={l}
              onClick={() => {
                pages(!!i);
                set("");
              }}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      {list.map(({ t, b, last }) => (
        <a
          className="comment-link"
          key={b.id + threadId(t)}
          href={href(ctx.project, b, t)}
          aria-current={ctx.active === threadId(t)}
          onClick={(e) => {
            if (b.id === ctx.board.id) {
              e.preventDefault();
              ctx.focus(t);
            }
            set("");
          }}
        >
          <span className="c-line">
            <Avatar ctx={ctx} author={t.author} />
            <b>{t.author || ctx.people[0].name}</b>
            <small>{time(last.created)}</small>
            {t.resolved && <CheckCircle2 />}
          </span>
          <span>{t.body || t.files?.[0]?.name}</span>
          <small>
            {all ? b.name + "  " : ""}
            {t.replies?.length
              ? t.replies.length +
                (t.replies.length === 1 ? " reply" : " replies")
              : ""}
          </small>
        </a>
      ))}
      {!list.length && (
        <p className="no-comments">
          {entries.length ? "No matching comments" : "No comments yet"}
        </p>
      )}
    </section>
  );
}
