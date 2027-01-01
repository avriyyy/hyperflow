import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";

// Every thread that draws text remembers the fonts it saw first and never looks
// for newer ones. So pictures are drawn by a helper process, and a font it does
// not know yet gets a fresh helper.
export type Shape = "png" | "webp" | "jpeg";
type Font = { family: string; file: string };
type Job = { done: (bytes: Buffer) => void; fail: (error: Error) => void };
type Helper = {
  process: ChildProcess;
  fonts: Set<string>;
  jobs: Map<number, Job>;
  retired?: boolean;
};
const program = `
const sharp = require(process.argv[1])
let ready
async function learn(fonts) {
  for (const f of fonts)
    await sharp({ text: { text: 'a', font: f.family, fontfile: f.file } }).metadata().catch(() => {})
}
process.on('disconnect', () => process.exit())
process.on('message', async ({ fonts, id, svg, shape }) => {
  if (fonts) return void (ready = learn(fonts))
  try {
    await ready
    // The server built this markup, and embedded pictures can exceed parser limits.
    const image = sharp(Buffer.from(svg), { unlimited: true })
    const bytes = await (shape === 'png'
      ? image.png()
      : shape === 'webp'
        ? image.webp({ quality: 92 })
        : image.flatten({ background: '#ffffff' }).jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    ).toBuffer()
    process.send({ id, bytes })
  } catch (e) {
    process.send({ id, error: String(e && e.message || e) })
  }
})`;
const library = () => createRequire(import.meta.url).resolve("sharp");
const idle = 60000;
let current: Helper | undefined;
let count = 0;
let rest: ReturnType<typeof setTimeout> | undefined;

function retire(h: Helper) {
  h.retired = true;
  if (current === h) current = undefined;
  if (!h.jobs.size && h.process.connected) h.process.disconnect();
}
function start(fonts: Font[]): Helper {
  const child = spawn(process.execPath, ["-e", program, library()], {
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    serialization: "advanced",
  });
  const h: Helper = {
    process: child,
    fonts: new Set(fonts.map((f) => f.file)),
    jobs: new Map(),
  };
  // Waiting pictures keep the server alive, a resting helper does not.
  child.unref();
  child.channel?.unref();
  const lost = () => {
    const jobs = [...h.jobs.values()];
    h.jobs.clear();
    if (current === h) current = undefined;
    for (const job of jobs) job.fail(Error("The picture could not be drawn."));
  };
  child.on("error", lost);
  child.send(
    { fonts: fonts.map(({ family, file }) => ({ family, file })) },
    () => {},
  );
  child.on("exit", lost);
  child.on(
    "message",
    (m: { id: number; bytes?: Uint8Array; error?: string }) => {
      const job = h.jobs.get(m.id);
      h.jobs.delete(m.id);
      if (!h.jobs.size) child.channel?.unref();
      if (m.bytes) job?.done(Buffer.from(m.bytes));
      else job?.fail(Error(m.error));
      if (h.retired) retire(h);
    },
  );
  return h;
}
// Draws markup with these fonts, which are all fonts the server has so far.
export function paint(svg: string, shape: Shape, fonts: Font[]) {
  if (current && fonts.some((f) => !current!.fonts.has(f.file)))
    retire(current);
  const h = (current ??= start(fonts));
  clearTimeout(rest);
  rest = setTimeout(() => current && retire(current), idle);
  rest.unref();
  return new Promise<Buffer>((done, fail) => {
    const id = ++count;
    h.jobs.set(id, { done, fail });
    h.process.channel?.ref();
    h.process.send({ id, svg, shape }, (e) => {
      if (e && h.jobs.delete(id)) fail(e);
    });
  });
}
