// The protocol library: a folder of Markdown files that is its own git
// repository. Every save is a commit, so history, diffs and restore come from git.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseProtocol } from "./protocol.js";

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "../..");
const SEED_DIR = path.join(REPO_ROOT, "seed", "protocols");
const DEFAULT_LIBRARY = path.join(REPO_ROOT, "protocol-library");

export class ProtocolStore {
  constructor(dir = process.env.PROTOCOL_LIBRARY_DIR || DEFAULT_LIBRARY) {
    this.dir = path.resolve(dir);
    this.listeners = new Set();
  }

  async git(...args) {
    const { stdout } = await run("git", ["-C", this.dir, ...args], { maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  }

  /** Create the library from the seed protocols if it does not exist yet. */
  async init() {
    let exists = true;
    try { await fs.access(path.join(this.dir, ".git")); } catch { exists = false; }
    if (exists) { await this.syncUntouchedLibrary(); return; }
    await fs.mkdir(this.dir, { recursive: true });
    for (const f of await fs.readdir(SEED_DIR)) {
      if (f.endsWith(".md")) await fs.copyFile(path.join(SEED_DIR, f), path.join(this.dir, f));
    }
    await this.git("init", "-q", "-b", "main");
    await this.git("config", "user.name", "Protocol Library");
    await this.git("config", "user.email", "library@localhost");
    await this.git("config", "commit.gpgsign", "false");
    await this.git("add", "-A");
    await this.git("commit", "-q", "-m", "Initial protocol set (adapted from published primary care pathways)",
      "--author", "GI Clinical Lead <gi-lead@localhost>");
    await this.git("tag", "seed");
  }

  /**
   * If nobody has edited the library (it still holds only seed commits), refresh it from
   * the seed protocols. A library with any user edit is left exactly as it is.
   */
  async syncUntouchedLibrary() {
    const authors = (await this.git("log", "--format=%ae")).trim().split("\n");
    if (authors.some((a) => a !== "gi-lead@localhost")) return;
    for (const f of await fs.readdir(SEED_DIR)) {
      if (f.endsWith(".md")) await fs.copyFile(path.join(SEED_DIR, f), path.join(this.dir, f));
    }
    await this.git("add", "-A");
    if (!(await this.git("diff", "--cached", "--name-only")).trim()) return;
    await this.git("commit", "-q", "-m", "Update protocol set from seed", "--author", "GI Clinical Lead <gi-lead@localhost>");
  }

  /** Throw away all edits and return to the seed protocols. Only touches the library folder. */
  async resetToSeed() {
    if (path.basename(this.dir) !== "protocol-library" && !process.env.PROTOCOL_LIBRARY_DIR) {
      throw new Error("Refusing to reset an unexpected directory");
    }
    await fs.rm(this.dir, { recursive: true, force: true });
    await this.init();
    this.notify();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  notify() { for (const fn of this.listeners) fn(); }

  fileFor(id) {
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`Invalid protocol id "${id}"`);
    return `${id}.md`;
  }

  async head() {
    return (await this.git("rev-parse", "--short", "HEAD")).trim();
  }

  async ids() {
    return (await fs.readdir(this.dir)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
  }

  /** Raw file text at HEAD or at a given commit. */
  async readRaw(id, commit) {
    const file = this.fileFor(id);
    if (commit) {
      if (!/^[0-9a-f]{4,40}$|^seed$/.test(commit)) throw new Error("Invalid version reference");
      return this.git("show", `${commit}:${file}`);
    }
    try {
      return await fs.readFile(path.join(this.dir, file), "utf8");
    } catch {
      throw new Error(`No protocol with id "${id}". Known ids: ${(await this.ids()).join(", ")}`);
    }
  }

  /** Last commit that changed this protocol. */
  async lastCommit(id, at = "HEAD") {
    const out = await this.git("log", "-1", "--format=%h%x1f%an%x1f%aI%x1f%s", at, "--", this.fileFor(id));
    const [commit, author, date, message] = out.trim().split("\x1f");
    return { commit, author, date, message };
  }

  /** Parsed protocol plus the commit it came from. Throws if the file is invalid. */
  async get(id, commit) {
    const raw = await this.readRaw(id, commit);
    const parsed = parseProtocol(raw);
    if (!parsed.ok) throw new Error(`Protocol "${id}" is invalid: ${parsed.errors.join("; ")}`);
    return { ...parsed.protocol, revision: await this.lastCommit(id, commit || "HEAD") };
  }

  async all() {
    const out = [];
    for (const id of await this.ids()) {
      try { out.push(await this.get(id)); } catch (e) { out.push({ id, invalid: e.message }); }
    }
    return out;
  }

  async history(id) {
    const out = await this.git("log", "--format=%h%x1f%an%x1f%aI%x1f%s", "--", this.fileFor(id));
    return out.trim().split("\n").filter(Boolean).map((line) => {
      const [commit, author, date, message] = line.split("\x1f");
      return { commit, author, date, message };
    });
  }

  /** Unified diff of one protocol between two commits (to defaults to the working file). */
  async diff(id, from, to) {
    for (const c of [from, to]) {
      if (c && !/^[0-9a-f]{4,40}$|^seed$/.test(c)) throw new Error("Invalid version reference");
    }
    const args = ["diff", "--no-color", "-U2", from];
    if (to) args.push(to);
    return this.git(...args, "--", this.fileFor(id));
  }

  /**
   * Validate and commit a new version of a protocol.
   * @returns {{ ok: true, commit: string } | { ok: false, errors: string[] }}
   */
  async save(id, content, { message, author } = {}) {
    const parsed = parseProtocol(content);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    if (parsed.protocol.id !== id) {
      return { ok: false, errors: [`The id in the file ("${parsed.protocol.id}") must stay "${id}".`] };
    }
    const file = this.fileFor(id);
    await fs.writeFile(path.join(this.dir, file), content.endsWith("\n") ? content : content + "\n");
    await this.git("add", file);
    const staged = (await this.git("diff", "--cached", "--name-only")).trim();
    if (!staged) return { ok: true, commit: await this.head(), unchanged: true };
    const who = (author || "Demo editor").replace(/[<>\n]/g, "").trim() || "Demo editor";
    await this.git("commit", "-q", "-m", (message || `Update ${id}`).trim(), "--author", `${who} <editor@localhost>`);
    this.notify();
    return { ok: true, commit: await this.head() };
  }

  /** Bring back an earlier version as a new commit (history is never rewritten). */
  async restore(id, commit, { author } = {}) {
    const content = await this.readRaw(id, commit);
    return this.save(id, content, { message: `Restore ${id} to version ${commit}`, author });
  }
}
