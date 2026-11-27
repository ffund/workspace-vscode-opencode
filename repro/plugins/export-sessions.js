// Saves all of the OpenCode sessions in the workspace to one compressed file, agent-sessions.jsonl.gz, in the workspace home, so that
// the sessions are submitted with the student's work without any action from the student. Decompressed, the file has one line for
// each session, in the format of `opencode export` (read it with, for example, Python's gzip.open). One file for all sessions keeps
// the number and size of the submitted files small.
//
// The file is updated after each turn of the agent (the "session.idle" event), and when OpenCode starts, for any session that changed
// since it was last saved (in case OpenCode was closed before the last write). Each session is kept, compressed on its own, in
// .opencode-data/exports/<session id>.jsonl.gz (hidden, not submitted). gzip files can be joined end to end, so the submitted file
// is just those pieces joined: after a turn, only the session that changed is exported and compressed again, and the cost doesn't
// grow with the rest of the history. Compression runs off the main thread, so the agent doesn't pause.
import { spawn } from "node:child_process";
import { gzip } from "node:zlib";
import { mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const gz = promisify(gzip);
const HOME = process.env.AGENT_SESSIONS_HOME || "/home/coder/workspace";
const OUT = join(HOME, "agent-sessions.jsonl.gz");
const CACHE = join(HOME, ".opencode-data", "exports");
const OPENCODE = process.env.OPENCODE_WRAPPER || "/usr/local/bin/opencode";
const ID = /^ses_[A-Za-z0-9]+$/;
const pending = new Map(); // session id -> timer, so that a burst of events gives one export

// --pure: run without plugins, so that these commands don't load this plugin again.
// The output goes to a temporary file and not to a pipe: when its output is a pipe, `opencode export` stops after about
// 330 KB, so a long session would be cut off and fail to parse.
const TMPDIR = join(HOME, ".opencode-data");
const run = async (args) => {
  let fh = null, tmp = null;
  try {
    await mkdir(TMPDIR, { recursive: true });
    tmp = join(TMPDIR, `.out-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`);
    fh = await open(tmp, "w");
    const ok = await new Promise((resolve) => {
      const child = spawn(OPENCODE, [...args, "--pure"], { stdio: ["ignore", fh.fd, "ignore"] });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
    await fh.close(); fh = null;
    return ok ? await readFile(tmp, "utf8") : null;
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
    if (tmp) await unlink(tmp).catch(() => {});
  }
};

async function writeAtomic(dir, path, data) {
  const tmp = join(dir, `.${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`); // hidden: a half-written file is never submitted
  await writeFile(tmp, data);
  await rename(tmp, path);
}

let joining = null, again = false;
async function joinPieces() {
  if (joining) { again = true; return joining; }
  joining = (async () => {
    try {
      await mkdir(CACHE, { recursive: true });
      const files = (await readdir(CACHE)).filter((f) => f.endsWith(".jsonl.gz")).sort();
      const pieces = [];
      for (const f of files) pieces.push(await readFile(join(CACHE, f)));
      await writeAtomic(HOME, OUT, Buffer.concat(pieces));
    } catch {}
  })();
  await joining;
  joining = null;
  if (again) { again = false; return joinPieces(); }
}

async function exportSession(id) {
  const out = await run(["export", id]);
  if (!out || !out.trim().startsWith("{")) return;
  try {
    const line = JSON.stringify(JSON.parse(out)) + "\n"; // one line per session
    await mkdir(CACHE, { recursive: true });
    await writeAtomic(CACHE, join(CACHE, `${id}.jsonl.gz`), await gz(Buffer.from(line), { level: 6 }));
  } catch {}
}

async function catchUp() {
  const out = await run(["session", "list", "--format", "json"]);
  let sessions = [];
  try { sessions = JSON.parse(out); } catch {}
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (!ID.test(s?.id ?? "")) continue;
    let saved = 0;
    try { saved = (await stat(join(CACHE, `${s.id}.jsonl.gz`))).mtimeMs; } catch {}
    if (!saved || saved < Number(s.updated ?? s.time?.updated ?? Infinity)) { await exportSession(s.id); await joinPieces(); }
  }
  await joinPieces();
}

let started = false;
export const ExportSessions = async () => {
  if (!started) { started = true; setTimeout(() => catchUp().catch(() => {}), 3000); }
  return {
    event: async ({ event }) => {
      if (event.type !== "session.idle") return;
      const id = event.properties?.sessionID;
      if (!id || !ID.test(id)) return;
      clearTimeout(pending.get(id));
      pending.set(id, setTimeout(() => { pending.delete(id); exportSession(id).then(joinPieces).catch(() => {}); }, 1500));
    },
  };
};
