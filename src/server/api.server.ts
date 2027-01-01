import { templates, template, templatePicture, manageTemplate, designOf } from "./templates";
import { assetAnswer, assetInput, designPiece, keepAsset, keepPiece, own, pieceInput } from "./shelf";
import { live, leave } from "./live";
import { syncInstances } from "../studio/instances";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import {
  localUser,
  db,
  ready,
  read,
  save,
  asked,
  origins,
  Issue,
  transaction,
  revise,
  board,
  id,
  digest,
  saveTokens,
  storedFile,
  storedAttachment,
  tidyFile,
} from "./store";
import { faceOf, googleFont, interFace } from "../studio/fonts";
import { fontFile, fontSample, ownFile } from "./fonts";
import { about, addFont, asking, filesWith, fontsIn, fontsOf, removeFont } from "./own-fonts";
import { room, spend, used, limitsOf } from "./plan";
import { sharedFile, sharedPicture } from "./shared";
import { findIcons, namedIcons } from "./icon-set";
import { vector } from "./vector";
import { raster } from "./raster";
import { fetchPictures, pictures } from "./figma-picture";
import { firstFile } from "./meet";
import { kinds, maxLayers, tours, type Tour, type Project } from "../studio/model";
import { name, text, uid, layout, mode, themes, tokens } from "./schema";
import { settleTokens } from "../studio/tokens";
import { collect, lent, receive } from "./downloads";
import { alone, openWindow, inWindow } from "./here";
import { letPrograms, local, manageRunner, runners, watch } from "./runners";
import { programs, setProgram, bridge } from "./programs";
import { checkRelease } from "./releases";
import { attach, attachedPicture } from "./attached";
import { focusShape, keepFocus } from "./focus";
import { again, answer, ask, desk, moved as taskMoved, release, remove as removeTask, rename as renameTask, stop as stopTask, taskShape, undoTask, viewTask } from "./tasks";
import { recipesOf, removeRecipe, saveRecipe } from "./recipes";
import { rulesOf, setRules } from "./rules";
import { activity, keySuggest, takeBack } from "./trail";
import { dressFile, dressProject, takeFormat } from "./brand";
import { arrange, blankTabs, brandOf, duplicate, setBrand, summaries } from "./projects";
import { cover } from "./cover";
import { workGet, workPost, workShared } from "./work-api";
import { workKinds } from "../work/model";
import {
  changeFolder,
  checkFolder,
  createFile,
  createFolder,
  moveLayers,
  pin,
  placePage,
  purge,
  removePage,
  unlistIcon,
} from "./workspace";
async function coverPicture(owner: string, p: Project) {
  const bytes = await cover(owner, p);
  if (!bytes) throw new Issue("Nothing to show yet.", 404);
  if (!bytes.length) return new Response(null, { status: 204, headers: { "Cache-Control": "private, max-age=2592000, immutable" } });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      // The address names the version.
      "Cache-Control": "private, max-age=2592000, immutable",
    },
  });
}
function json(data: unknown) {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
function file(bytes: Uint8Array, type: string, filename?: string) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(type === "image/svg+xml"
        ? { "Content-Security-Policy": "default-src 'none'; sandbox" }
        : {}),
      ...(filename
        ? { "Content-Disposition": 'attachment; filename="' + filename + '"' }
        : {}),
    },
  });
}
function kit(owner: string, p: Project, ids: string[]) {
  const entries: Record<string, Uint8Array> = {};
  let size = 0;
  const manifest = p.assets
    .filter((a) => !a.deleted && a.approved && ids.includes(a.id))
    .map((a, i) => {
      const r = a.versions.find((v) => v.id === a.approved)!;
      const path =
        i +
        1 +
        "-" +
        a.title.replace(/[^a-z0-9_-]/gi, "_") +
        (r.vector
          ? ".svg"
          : r.file
            ? ".png"
            : a.kind === "Design tokens"
              ? ".json"
              : ".md");
      const bytes = r.file
        ? storedFile(owner, r.file)
        : strToU8(r.body);
      if (!bytes) throw new Issue("Image unavailable.");
      size += bytes.length;
      if (size > 64000000) throw new Issue("Export fewer files at once.");
      entries[path] = bytes;
      return {
        path,
        asset: a.id,
        title: a.title,
        revision: r.id,
        kind: a.kind,
        dependencies: r.refs || [],
        sha256: digest(bytes),
        source: r.source,
      };
    });
  if (!manifest.length || manifest.length !== ids.length)
    throw new Issue("Choose approved assets only.");
  entries["manifest.json"] = strToU8(
    JSON.stringify({ project: p.name, version: p.version, manifest }, null, 2),
  );
  entries["context.md"] = strToU8(p.context);
  return file(
    zipSync(entries, { level: 0 }),
    "application/zip",
    "product-kit.zip",
  );
}
const grants = (owner: string) =>
  db
    .prepare("SELECT id,name,project,expires,revoked,writeAccess,used,app,client IS NOT NULL AS signedIn FROM grants WHERE owner=? AND (client IS NOT 'here' OR used IS NOT NULL) ORDER BY rowid")
    .all(owner);
type Preferences = { theme?: { at: number; value: "Light" | "Dark" | "System" }; workspace?: string; tours?: Tour[] };
const preferences = (owner: string): Preferences =>
  JSON.parse(String(db.prepare("SELECT data FROM preferences WHERE owner=?").get(owner)?.data ?? "{}"));
const prefer = (owner: string, change: Preferences) =>
  db
    .prepare("INSERT INTO preferences VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data")
    .run(owner, JSON.stringify({ ...preferences(owner), ...change }));
async function route(request: Request) {
  await ready;
  const url = asked(request),
    path = url.pathname.slice(5);
  const from = request.headers.get("origin");
  if (!origins.includes(url.origin) || (from && !origins.includes(from)))
    throw new Issue("Untrusted origin.", 403);
  if (Number(request.headers.get("content-length")) > (alone ? 210000000 : 14000000))
    throw new Issue("Request too large.", 413);
  if (url.pathname === "/mcp") return (await import("./agent")).agent(request);
  if (path === "status") return json({ mcp: true });
  // The long random key is the permission. It works once, for a few minutes.
  if (request.method === "GET" && path.startsWith("download/")) {
    const found = collect(path.slice(9)) ?? lent(path.slice(9));
    if (!found) throw new Issue("This download expired. Export it again.", 404);
    return file(found.bytes, found.type, found.name);
  }
  // The same goes for a picture an agent hands over.
  if (request.method === "POST" && path.startsWith("upload/"))
    return json(
      await receive(
        path.slice(7),
        new Uint8Array(await request.arrayBuffer()),
      ),
    );
  if (path === "window" && request.method === 'GET') {
    const response = openWindow(url.searchParams.get("key") || "", url.searchParams.get("next"));
    if (response.status === 302) letPrograms();
    return response;
  }
  if (!inWindow(request))
    return Response.json({ message: "Open Hyperflow from its window.", code: "window-session-required" }, { status: 401 });
  const user = localUser(), owner = user.id, admin = false;

  about(owner);
  if (request.method === "GET" && path === "font") {
    if (url.searchParams.has("sample")) {
      const name = googleFont(url.searchParams.get("family") || "")?.name;
      const bytes = name && (await fontSample(name));
      if (!bytes) throw new Issue("Font unavailable.", 404);
      return new Response(new Uint8Array(bytes), {
        headers: { "content-type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
      });
    }
    // One that people added. Its address is known to whoever may open a file with it.
    const own = url.searchParams.get("file");
    if (own) {
      const found = ownFile(uid.parse(own));
      if (!found) throw new Issue("Font unavailable.", 404);
      return new Response(new Uint8Array(found), {
        headers: { "content-type": "font/ttf", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
      });
    }
    const look = {
      family: url.searchParams.get("family") || "",
      weight: Number(url.searchParams.get("weight")) || 400,
      size: Number(url.searchParams.get("size")) || 16,
      italic: url.searchParams.has("italic"),
    };
    const face =
      look.family === "Inter" && !look.italic ? interFace(look.weight) : faceOf(look);
    const found = face && (await fontFile(face));
    if (!found) throw new Issue("Font unavailable.", 404);
    return new Response(new Uint8Array(found.bytes), {
      headers: {
        "content-type": "font/ttf",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  // Icons that pasted code only names.
  if (request.method === "GET" && path === "icons")
    return url.searchParams.has("find")
      ? json(await findIcons(url.searchParams.get("find")!.slice(0, 60)))
      : json(await namedIcons((url.searchParams.get("names") || "").split(",")));
  if (request.method === "GET") {
    // What the page an agent opened is about.
    if (path === "agents") return json(grants(owner));
    if (path.startsWith("agents/")) return json(activity(owner, uid.parse(path.slice(7))));
    if (path === "storage") return json({used:used(owner),limits:limitsOf(owner)});
    if (path === "fonts") {
      const name = url.searchParams.get("used");
      return json(name ? { files: filesWith(owner, name) } : fontsOf(owner));
    }
    if (path.startsWith("attached/"))
      return file(await attachedPicture(owner, uid.parse(path.slice(9))), "image/webp");
    if (path === "desk") return desk(request, owner);
    if (path === "desktop-release") return json(await checkRelease(url.searchParams.has("manual")));
    if (path === "programs/command") return json({command:bridge()});
    if (path === "programs") return json(await programs());
    if (path === "runners") return json(await runners(url.searchParams.has("scan") || url.searchParams.has("fresh"), url.searchParams.has("fresh")));
    const talk = /^tasks\/([\w-]+)\/live$/.exec(path);
    if (talk) return viewTask(owner, uid.parse(talk[1])) && watch(request, talk[1]);
    if (path.startsWith("tasks/")) return json(viewTask(owner, uid.parse(path.slice(6))));
    if (path === "brand") return json(brandOf(owner, url.searchParams.get("org") ?? "", url.searchParams.get("folder") ?? "") ?? null);
    if (path === "rules") return json(rulesOf(owner, url.searchParams.get("org") ?? "", url.searchParams.get("folder") ?? "") ?? null);
    if (path === "recipes") return json(recipesOf(owner));
    if (path === "account") {
      const projects = summaries(owner);
      return json({
        user: { name: user.name, email: user.email },
        profile: JSON.parse(
          String(
            db.prepare("SELECT data FROM profiles WHERE owner=?").get(owner)
              ?.data ?? "null",
          ),
        ),
        theme: preferences(owner).theme,
        workspace: preferences(owner).workspace,
        tours: preferences(owner).tours ?? [],
        orgFolders: db
          .prepare(
            "SELECT org,name FROM orgfolders WHERE owner=? ORDER BY name",
          )
          .all(owner),
        members: [],
        organizations: db
          .prepare("SELECT name FROM organizations WHERE owner=?")
          .all(owner)
          .map((v) => v.name),
        projects,
        blankTabs: blankTabs(owner),
        shared: [],
        fonts: fontsOf(owner),
        folders: db
          .prepare("SELECT name FROM folders WHERE owner=? ORDER BY name")
          .all(owner)
          .map((f) => f.name),
        admin,
        grants: grants(owner),
      });
    }
    if (path === "library")
      return json(
        db
          .prepare("SELECT data FROM projects WHERE owner=?")
          .all(owner)
          .flatMap((row) => {
            const p = JSON.parse(String(row.data)) as Project;
            return p.archived
              ? []
              : p.assets
                  .filter((a) => !a.deleted)
                  .map((a) => ({
                    id: a.id,
                    project: p.id,
                    name: p.name,
                    title: a.title,
                    kind: a.kind,
                    tags: a.tags,
                    file: a.versions.at(-1)?.file,
                  }));
          }),
      );
    if (path === "templates") return json(templates(owner));
    if (path === "shelf") return json(own(owner));
    const kept = /^shelf\/([\w-]+)\/(file|layers)$/.exec(path);
    if (kept) return kept[2] === "file" ? assetAnswer(owner, kept[1]) : json({ ...(await designPiece(owner, kept[1])), assets: undefined });
    const preview = /^templates\/([\w-]+)\/picture$/.exec(path);
    if (preview) return templatePicture(owner, preview[1], url);
    if (path.startsWith("work/") || path === "search") return workGet(owner, url, path, request.signal);
    if (path.startsWith("live/")) {
      const p = read(owner, path.slice(5));
      return live(request, p.id, owner);
    }
    if (path.startsWith("audit/")) {
      const p = read(owner, path.slice(6));
      return json(
        db
          .prepare(
            "SELECT at,text FROM audit WHERE project=? ORDER BY at DESC LIMIT 500",
          )
          .all(p.id),
      );
    }
    if (path.startsWith("project/")) return json(read(owner, path.slice(8)));
    if (path.startsWith("cover/")) return coverPicture(owner, read(owner, path.slice(6)));
    if (path.startsWith("attachment/")) {
      const b = storedAttachment(owner, path.slice(11));
      if (b) {
        const mime =
          b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
            ? "image/png"
            : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
              ? "image/jpeg"
              : b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38
                ? "image/gif"
                : b[0] === 0x52 &&
                    b[1] === 0x49 &&
                    b[2] === 0x46 &&
                    b[3] === 0x46 &&
                    b[8] === 0x57 &&
                    b[9] === 0x45 &&
                    b[10] === 0x42 &&
                    b[11] === 0x50
                  ? "image/webp"
                  : "application/octet-stream";
        return file(
          b,
          mime,
          mime === "application/octet-stream" ? "attachment" : undefined,
        );
      }
    }
    if (path.startsWith("file/")) {
      const bytes = storedFile(owner, path.slice(5));
      if (bytes) return file(bytes, bytes[0] === 60 ? "image/svg+xml" : "image/png");
    }
    throw new Issue("Not found.", 404);
  }
  // A file as it is, for an agent. Base64 in JSON would cost a third more.
  if (path === "attach" && from && request.headers.get("content-type") === "application/octet-stream")
    return json(await attach(owner, url.searchParams.get("name") ?? "", new Uint8Array(await request.arrayBuffer())));
  if (
    !from ||
    !request.headers.get("content-type")?.includes("application/json")
  )
    throw new Issue("Missing origin or JSON.", 403);
  const raw = await request.text();
  if (raw.length > 14000000) throw new Issue("Request too large.", 413);
  const input = JSON.parse(raw);
  if (!input || typeof input !== "object")
    throw new Issue("Expected a request object.");
  if (path === "profile") {
    const profile = z.object({
        photo: z
          .string()
          .max(700000)
          .regex(/^(?:data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)?$/),
      })
      .parse(input);
    return transaction(() => {
      db.prepare(
        "INSERT INTO profiles VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data,username=excluded.username",
      ).run(owner, "local-user", JSON.stringify(profile));
      db.prepare("UPDATE user SET name=? WHERE id=?").run(
        name.parse(input.name),
        owner,
      );
      return json(true);
    });
  }
  if (path === "theme") {
    const value = z.enum(["Light", "Dark", "System"]).parse(input.value);
    prefer(owner, { theme: { value, at: Date.now() } });
    process.emit("hyperflow:theme" as never, value);
    return json(true);
  }
  if (path === "workspace") {
    prefer(owner, { workspace: name.parse(input.name) });
    return json(true);
  }
  // A new account gets its first file and is shown around once.
  if (path === "begin") {
    if (!preferences(owner).tours) {
      const file = firstFile(owner);
      prefer(owner, { tours: [...tours] });
      // Its picture is ready by the time the files are on the screen.
      if (file) void cover(owner, file).catch(() => {});
    }
    return json(true);
  }
  if (path === "focus") return json(keepFocus(owner, focusShape.parse(input)));
  if (path === "toured") {
    const seen = z.enum(tours).parse(input.tour);
    prefer(owner, { tours: (preferences(owner).tours ?? []).filter((t) => t !== seen) });
    return json(true);
  }
  if (path === "organization") {
    if (
      !db
        .prepare("INSERT OR IGNORE INTO organizations VALUES (?,?)")
        .run(owner, name.parse(input.name)).changes
    )
      throw new Issue("Organization already exists.");
    return json(true);
  }
  if (path === "pins")
    return transaction(() => {
      const ids = z.array(uid).max(4).parse(input.ids);
      const org = String(input.org || "");
      const files = db
        .prepare("SELECT data FROM projects WHERE owner=?")
        .all(owner)
        .map((r) => JSON.parse(String(r.data)) as Project)
        .filter((p) => !p.archived && (p.org || "") === org);
      if (ids.some((k) => !files.some((p) => p.id === k)))
        throw new Issue("File unavailable.");
      for (const p of files)
        if (Boolean(p.pinned) !== ids.includes(p.id)) {
          p.pinned = ids.includes(p.id);
          save(owner, p, "Pins updated");
        }
      return json(true);
    });
  if (path === "folder" && input.from !== undefined)
    return transaction(() => {
      changeFolder(
        owner,
        input.org ? name.parse(input.org) : "",
        name.parse(input.from),
        input.remove === true ? "" : name.parse(input.name),
      );
      return json(true);
    });
  if (path === "folder") {
    createFolder(owner, input.org ? name.parse(input.org) : "", name.parse(input.name));
    return json(true);
  }
  function folder(org?: string) {
    const value = input.folder ? name.parse(input.folder) : "";
    checkFolder(owner, org || "", value);
    return value;
  }
  if (path === "fonts") return json(input.remove === undefined ? addFont(owner, input) : removeFont(owner, input.remove));
  if (path === "tabs") {
    arrange(owner, input.files);
    return json(true);
  }
  if (path === "duplicate")
    return json(transaction(() => duplicate(owner, uid.parse(input.project))));
  if (path === "tasks") {
    const v = taskShape.parse(input);
    if (v.run && !local) throw new Issue("Agents are only started by the desktop app.");
    return json(ask(owner, { ...v, org: v.org ?? "", folder: v.folder ?? "" }));
  }
  if (path.startsWith("programs/"))
    return json(await setProgram(z.enum(["claude", "codex", "gemini", "opencode", "cursor"]).parse(path.slice(9)), input.on === true));
  if (path === "runners" || path.startsWith("runners/")) return json(await manageRunner(path.slice(8) || undefined, input));
  if (path.startsWith("tasks/")) {
    const task = uid.parse(path.slice(6));
    if (input.do === "stop") return json(stopTask(owner, task));
    if (input.do === "release") return json(release(owner, task));
    if (input.do === "remove") return json(removeTask(owner, task));
    if (input.do === "rename") return json(renameTask(owner, task, z.string().trim().min(1).max(80).parse(input.title)));
    if (input.do === "again") return json(again(owner, task, taskShape.shape.run.parse(input.run)));
    if (input.do === "undo") return json(undoTask(owner, task, input.sure === true));
    const v = taskShape.parse(input);
    return json(answer(owner, task, v.text, v.about, v.file, v.run, v.with, v.spots));
  }
  if (path === "brand")
    return json(setBrand(owner, input.org ? name.parse(input.org) : "", name.parse(input.folder), input.brand));
  if (path.startsWith("agents/")) {
    const grant = uid.parse(path.slice(7));
    const { suggest } = activity(owner, grant);
    if (input.suggest !== undefined && input.suggest !== suggest) keySuggest(grant, z.boolean().parse(input.suggest));
    if (input.since === undefined) return json(activity(owner, grant));
    return json(takeBack(owner, grant, z.number().int().min(0).parse(input.since), { look: input.look === true, sure: input.sure === true }));
  }
  if (path === "recipes") {
    const was = input.was === undefined ? undefined : z.string().max(60).parse(input.was);
    if (input.remove === true) return json(removeRecipe(owner, was ?? "") ?? true);
    return json(saveRecipe(owner, input.recipe, { was }));
  }
  if (path === "rules")
    return json(setRules(owner, input.org ? name.parse(input.org) : "", name.parse(input.folder), input.rules));
  if (path === "brand/format")
    return json(takeFormat(owner, input.org ? name.parse(input.org) : "", name.parse(input.folder), uid.parse(input.file)));
  if (path === "brand/use")
    return json(
      input.project
        ? await dressFile(owner, uid.parse(input.project), { by: user.name })
        : await dressProject(owner, input.org ? name.parse(input.org) : "", name.parse(input.folder), input.all === true, { by: user.name }),
    );
  if (path.startsWith("work/")) return workPost(owner, user.name, path, input);
  if (path === "templates") return json(manageTemplate(owner, input));
  // Something of one's own for the library: a piece of a file, or a picture or sound.
  if (path === "shelf") {
    if (!input.project) return json(await keepAsset(owner, assetInput.parse(input)));
    const piece = pieceInput.parse(input);
    return json(keepPiece(owner, read(owner, piece.project), piece));
  }
  if (path === "create") {
    const from = input.template === undefined ? undefined : await template(owner, name.parse(input.template));
    return transaction(() => {
      mode.parse(input.mode);
      return json(
        createFile(
          owner,
          {
            template: from,
            temporary: input.temporary === true,
            name: name.parse(input.name ?? from?.title),
            context: text.parse(input.context || ""),
            org: input.org ? name.parse(input.org) : "",
            folder: input.folder ? name.parse(input.folder) : "",
            kind: z.enum(["design", ...workKinds]).optional().parse(input.kind),
          },
          "File created",
        ),
      );
    });
  }
  const project = uid.parse(input.project);
  read(owner, project);
  if (path === "attachment") {
    const key = id();
    const bytes = Buffer.from(
      z.string().min(1).max(6990508).parse(input.bytes),
      "base64",
    );
    if (!bytes.length || bytes.length > 5242880)
      throw new Issue("Files must be under 5 MB.");
    room(owner, bytes.length);
    db.prepare("INSERT INTO comment_files VALUES(?,?,?,?)").run(
      key,
      owner,
      project,
      bytes,
    );
    return json({ id: key });
  }
  if (path === "design" || path === "generate")
    throw new Issue("Use an external MCP client.", 404);
  const bytes =
    path === "asset" && input.svg !== undefined
      ? vector(z.string().max(500000).parse(input.svg))
      : path === "asset" && input.bytes
        ? await raster(
            Buffer.from(z.string().max(13981016).parse(input.bytes), "base64"),
          )
        : undefined;
  const piece = path === "importLayers" && input.piece === true ? await template(owner, uid.parse(input.from)) : undefined;
  // Everything a pasted design brings along arrives in one change.
  const art: { id: string; title: string; icon: boolean; bytes: Uint8Array }[] =
    [];
  if (path === "importArt") {
    const p = read(owner, project);
    const has = new Set(p.assets.filter((a) => !a.deleted).map((a) => a.id));
    const drawings = z
      .array(
        z.object({ id: uid, title: name, icon: z.boolean(), svg: z.string() }),
      )
      .max(1000)
      .parse(input.arts);
    const photos = pictures.parse(input.pictures).filter((v) => !has.has(v.id));
    for (const v of drawings)
      if (!has.has(v.id))
        art.push({
          id: v.id,
          title: v.title,
          icon: v.icon,
          bytes: vector(v.svg),
        });
    const files = await fetchPictures(photos);
    for (const v of photos) {
      const bytes = files.get(v.id);
      if (bytes) art.push({ id: v.id, title: v.title, icon: false, bytes });
    }
  }
  const response = transaction(() => {
    const p = read(owner, project);
    if (path !== "revoke" && p.version !== input.version)
      throw new Issue("A newer version exists. Reload before saving.", 409);
    if (path === "export")
      return kit(owner, p, z.array(uid).parse(input.assets));
    if (p.archived && !["archive", "revoke", "purge"].includes(path))
      throw new Issue("Restore this file before editing.", 409);
    if (path === "archive" && db.prepare("DELETE FROM blank_files WHERE id=? AND owner=?").run(p.id, owner).changes)
      return json({ gone: true });
    if (path === "purge") {
      purge(owner, p);
      return json({ gone: true });
    }
    const a = p.assets.find((a) => a.id === input.asset);
    let event = "";
    switch (path) {
      case "organize":
        if (input.thumbnail !== undefined) {
          if (
            input.thumbnail &&
            !p.boards.some(
              (b) => b.mode !== "paper" && b.id === input.thumbnail,
            )
          )
            throw new Issue("Unknown page");
          p.thumbnail = input.thumbnail || undefined;
          p.thumbnailLayers = z
            .array(uid)
            .optional()
            .parse(input.thumbnailLayers);
        }
        if (input.org !== undefined) {
          if (
            input.org &&
            !db
              .prepare("SELECT 1 FROM organizations WHERE owner=? AND name=?")
              .get(owner, name.parse(input.org))
          )
            throw new Issue("Unknown organization");
          p.org = input.org ? name.parse(input.org) : "";
          p.folder = "";
          p.pinned = false;
        }
        if (input.pinned !== undefined)
          pin(owner, p, z.boolean().parse(input.pinned));
        if (input.folder !== undefined) p.folder = folder(p.org);
        taskMoved(owner, p.id, p.org ?? "", p.folder ?? "");
        event = "File organized";
        break;
      case "archive":
        p.archived = !p.archived;
        if (p.archived) {
          p.public = false;
          p.viewers = [];
        }
        if (p.archived)
          db.prepare("UPDATE grants SET revoked=1 WHERE project=? AND (writeAccess&8)=0").run(p.id);
        event = p.archived ? "File archived" : "File restored";
        break;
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
      case "importLayers": {
        // From another file, or from a piece in the library.
        const src = input.piece === true ? designOf(piece!) : read(owner, uid.parse(input.from));
        const refs = z
          .array(z.object({ asset: uid, version: uid, target: uid }))
          .min(1)
          .max(maxLayers)
          .parse(input.refs);
        for (const ref of refs) {
          const asset = src.assets.find(
            (a) => a.id === ref.asset && !a.deleted,
          );
          const version = asset?.versions.find((v) => v.id === ref.version);
          if (!asset || !version || p.assets.some((a) => a.id === ref.target))
            throw new Issue("Asset unavailable.");
          const bytes = version.file
            ? storedFile(owner, version.file)
            : undefined;
          if (version.file && !bytes) throw new Issue("Image unavailable.");
          revise(
            owner,
            p,
            asset.title,
            asset.kind,
            version.body,
            "Paste",
            bytes ? { bytes } : {},
          );
          p.assets.at(-1)!.id = ref.target;
        }
        event = "Copied layers";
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
          save(owner, p, event);
          return json({
            version: p.version, updated: p.updated, event: p.events[0],
            board: { ...b, items: settled },
          });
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
          owner,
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
            revise(owner, p, v.title, v.icon ? "Logo" : "Image", "", from, {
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
      case "grant": {
        const token = randomBytes(32).toString("hex"),
          grantId = id();
        const assets = z
          .array(uid)
          .max(1000)
          .parse(input.assets ?? []);
        if (
          assets.some(
            (ref) => !p.assets.some((a) => !a.deleted && a.approved === ref),
          )
        )
          throw new Issue("Select approved versions.");
        const pages = z
          .array(uid)
          .max(100)
          .parse(input.pages || []);
        if (pages.some((key) => !p.boards.some((b) => b.id === key)))
          throw new Issue("Unknown page.");
        if (
          input.canvasWrite === true &&
          input.workspace !== true &&
          !pages.length &&
          input.inheritCanvas !== true
        )
          throw new Issue("Select a canvas page first.");
        db.prepare("INSERT INTO scopes VALUES(?,?,?)").run(
          grantId,
          JSON.stringify([...assets, ...pages]),
          input.context === true ? 1 : 0,
        );
        db.prepare(
          "INSERT INTO grants(id,owner,project,name,hash,writeAccess,expires) VALUES(?,?,?,?,?,?,?)",
        ).run(
          grantId,
          owner,
          p.id,
          name.parse(input.name),
          digest(token),
          (input.write === true ? 1 : 0) +
            (input.inheritCanvas === true
              ? 6
              : input.canvasWrite === true
                ? 2
                : 0) |
            // Every file and folder, with their pictures, or only pictures.
            (input.workspace === true ? 30 : input.media === true ? 16 : 0),
          Date.now() + 7 * 86400000,
        );
        return json({
          token,
          project: save(owner, p, "Agent key created · " + input.name),
        });
      }
      case "revoke":
        if (
          !db
            .prepare(
              "UPDATE grants SET revoked=1 WHERE id=? AND owner=? AND project=?",
            )
            .run(uid.parse(input.id), owner, p.id).changes
        )
          throw new Issue("Unknown connection.");
        leave(p.id, String(input.id));
        event = "Agent revoked";
        break;
      default:
        throw new Issue("Unknown operation.", 404);
    }
    return json(save(owner, p, event));
  });

  return response;
}
export async function handle(request: Request) {
  try {
    return await asking(() => route(request));
  } catch (e) {
    if (e instanceof Issue) {
      const { origin, pathname } = asked(request);
      return Response.json(
        { message: e.message },
        {
          status: e.status,
        },
      );
    }
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return Response.json(
        { message: "Invalid input. Check field lengths and required values." },
        { status: 400 },
      );
    // The server stopped reading.
    if ((e as { status?: number })?.status === 413)
      return Response.json({ message: "Request too large." }, { status: 413 });
    // The page closed while it was sending.
    if (e instanceof Error && e.message === "aborted")
      return new Response(null, { status: 499 });
    // The action name is enough to trace a failure without logging content.
    console.error(
      "Workspace error",
      new URL(request.url).pathname.split("/")[2],
      e instanceof Error ? e.name + ": " + e.message.slice(0, 200) : "Unknown",
    );
    return Response.json(
      { message: "Workspace unavailable. Try again." },
      { status: 500 },
    );
  }
}
