import initSqlJs, { type Database } from "sql.js";
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { transition, type RunState, type RunSnapshot, InvalidTransitionError } from "@jericho/shared";
import { casOutcome } from "@jericho/shared";

export interface Principal { readonly userId: string }

export interface CreateRunInput {
  readonly principal: Principal;
  readonly projectId?: string;
  readonly prompt: string;
  readonly locale: "ar" | "en";
  readonly idempotencyKey?: string;
}

export interface StoredProject {
  readonly title: string | null;
  readonly id: string;
  readonly locale: "ar" | "en";
  readonly createdAt: string;
}

export interface ProjectRun extends StoredRun {
  readonly prompt: string;
  readonly locale: "ar" | "en";
}

export interface StoredRun {
  readonly id: string;
  readonly projectId: string;
  readonly userId: string;
  readonly state: RunState;
  readonly retries: number;
  readonly version: number;
}

export interface StoredEvent {
  readonly id: string;
  readonly runId: string;
  readonly seq: number;
  readonly state: RunState;
  readonly at: string;
  readonly messageKey?: string;
  readonly previewUrl?: string;
}

export interface Lease {
  readonly runId: string;
  readonly workerId: string;
  readonly token: number;
  readonly expiresAt: string;
}

export class RunStoreError extends Error {
  readonly code: "not_found" | "forbidden" | "conflict" | "gap" | "invalid";

  constructor(code: RunStoreError["code"], message: string) {
    super(message);
    this.name = "RunStoreError";
    this.code = code;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_owner ON projects(user_id, created_at);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  locale TEXT NOT NULL,
  state TEXT NOT NULL,
  retries INTEGER NOT NULL,
  version INTEGER NOT NULL,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, idempotency_key)
);
CREATE TABLE IF NOT EXISTS run_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  state TEXT NOT NULL,
  at TEXT NOT NULL,
  message_key TEXT,
  preview_url TEXT,
  UNIQUE(run_id, seq)
);
CREATE TABLE IF NOT EXISTS run_claims (
  run_id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  fencing_token INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);
`;

function uid(): string {
  return crypto.randomUUID();
}

function processStamp(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const end = stat.lastIndexOf(")");
    const starttime = stat.slice(end + 2).split(" ")[19];
    return starttime ? `${pid}:${starttime}` : null;
  } catch {
    return null;
  }
}

function acquireLock(lockPath: string): number {
  // Fail closed: never auto-remove a lock, even if its owner appears dead.
  // Recovery requires an operator to verify that no writer is active.
  let fd: number;
  try { fd = openSync(lockPath, "wx", 0o600); }
  catch { throw new RunStoreError("conflict", "store already open or lock unavailable"); }
  try { writeFileSync(fd, processStamp(process.pid) ?? String(process.pid)); }
  catch (e) { closeSync(fd); unlinkSync(lockPath); throw e; }
  return fd;
}

export class RunStore {
  private db: Database;
  private readonly path: string | null;
  private lockFd: number | null;
  private readonly SQL: Awaited<ReturnType<typeof initSqlJs>>;

  private constructor(
    db: Database,
    path: string | null,
    lockFd: number | null,
    SQL: Awaited<ReturnType<typeof initSqlJs>>,
  ) {
    this.db = db;
    this.path = path;
    this.lockFd = lockFd;
    this.SQL = SQL;
  }

  /** In-memory only. Not durable. For unit tests of logic. */
  static async open(): Promise<RunStore> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(SCHEMA);
    return new RunStore(db, null, null, SQL);
  }

  /**
   * File-backed, single writer. A second open of the same path fails while the lock is held.
   * Success is returned only after persist() fsyncs and renames. A failed persist reloads the last file.
   */
  static async openFile(path: string): Promise<RunStore> {
    const lockFd = acquireLock(`${path}.lock`);
    try {
      const SQL = await initSqlJs();
      const exists = existsSync(path);
      const db = exists ? new SQL.Database(readFileSync(path)) : new SQL.Database();
      db.run(SCHEMA);
      const store = new RunStore(db, path, lockFd, SQL);
      if (!exists) store.persist();
      return store;
    } catch (e) {
      closeSync(lockFd);
      unlinkSync(`${path}.lock`);
      throw e;
    }
  }

  close(): void {
    if (this.lockFd == null || !this.path) return;
    closeSync(this.lockFd);
    this.lockFd = null;
    unlinkSync(`${this.path}.lock`);
  }

  private persist(): void {
    if (!this.path) return;
    if (this.lockFd === null) throw new RunStoreError("conflict", "store closed");
    const tmp = `${this.path}.tmp`;
    try {
      const bytes = this.db.export();
      const fd = openSync(tmp, "w", 0o600);
      try {
        writeFileSync(fd, bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, this.path);
      const dir = openSync(dirname(this.path), "r");
      try { fsyncSync(dir); } finally { closeSync(dir); }
    } catch (e) {
      this.reloadConfirmed();
      throw new RunStoreError("conflict", "persist failed");
    }
  }

  private reloadConfirmed(): void {
    if (!this.path || !existsSync(this.path)) return;
    this.db = new this.SQL.Database(readFileSync(this.path));
    this.db.run(SCHEMA);
  }

  create(input: CreateRunInput): StoredRun {
    if (this.path && this.lockFd === null) throw new RunStoreError("conflict", "store closed");
    if (input.projectId !== undefined) this.getProject(input.principal, input.projectId);
    if (input.idempotencyKey) {
      const existing = this.db.exec(
        "SELECT id, project_id, prompt, locale FROM runs WHERE user_id = ? AND idempotency_key = ?",
        [input.principal.userId, input.idempotencyKey],
      );
      const hit = existing[0]?.values[0];
      if (hit && typeof hit[0] === "string") {
        if ((input.projectId !== undefined && input.projectId !== hit[1]) || input.prompt !== hit[2] || input.locale !== hit[3]) {
          throw new RunStoreError("conflict", "idempotency key reused with different request");
        }
        this.getProject(input.principal, String(hit[1]));
        return this.requireOwned(input.principal, hit[0]);
      }
    }
    const id = uid();
    const projectId = input.projectId ?? uid();
    const at = new Date().toISOString();
    this.db.run("BEGIN");
    try {
      if (input.projectId === undefined) {
        this.db.run("INSERT INTO projects (id, user_id, locale, created_at) VALUES (?, ?, ?, ?)",
          [projectId, input.principal.userId, input.locale, at]);
      }
      this.db.run(
        `INSERT INTO runs (id, project_id, user_id, prompt, locale, state, retries, version, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, 'created', 0, 1, ?, ?)`,
        [id, projectId, input.principal.userId, input.prompt, input.locale, input.idempotencyKey ?? null, at],
      );
      this.db.run(
        `INSERT INTO run_events (id, run_id, seq, state, at) VALUES (?, ?, 1, 'created', ?)`,
        [uid(), id, at],
      );
      this.db.run("COMMIT");
      this.persist();
    } catch (e) {
      try { this.db.run("ROLLBACK"); } catch { /* commit already completed */ }
      throw e;
    }
    return this.requireOwned(input.principal, id);
  }

  listProjects(principal: Principal): StoredProject[] {
    const rows = this.db.exec("SELECT p.id, p.locale, p.created_at, (SELECT substr(r.prompt,1,120) FROM runs r WHERE r.project_id = p.id AND r.user_id = p.user_id ORDER BY r.created_at ASC, r.rowid ASC LIMIT 1) FROM projects p WHERE p.user_id = ? ORDER BY p.created_at DESC, p.id LIMIT 100", [principal.userId]);
    return (rows[0]?.values ?? []).map(toProject);
  }

  getProject(principal: Principal, id: string): StoredProject {
    const rows = this.db.exec("SELECT p.id, p.locale, p.created_at, (SELECT substr(r.prompt,1,120) FROM runs r WHERE r.project_id = p.id AND r.user_id = p.user_id ORDER BY r.created_at ASC, r.rowid ASC LIMIT 1) FROM projects p WHERE p.id = ? AND p.user_id = ?", [id, principal.userId]);
    const row = rows[0]?.values[0];
    if (!row) throw new RunStoreError("not_found", "project not found");
    return toProject(row);
  }

  listProjectRuns(principal: Principal, id: string): ProjectRun[] {
    this.getProject(principal, id);
    const rows = this.db.exec("SELECT id, project_id, user_id, state, retries, version, prompt, locale FROM runs WHERE project_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 100", [id, principal.userId]);
    return (rows[0]?.values ?? []).map(v => ({
      id: String(v[0]), projectId: String(v[1]), userId: String(v[2]), state: String(v[3]) as RunState,
      retries: Number(v[4]), version: Number(v[5]), prompt: String(v[6]), locale: String(v[7]) as "ar" | "en",
    }));
  }

  get(principal: Principal, runId: string): StoredRun {
    return this.requireOwned(principal, runId);
  }

  eventsAfter(principal: Principal, runId: string, lastSeq: number | null): StoredEvent[] | "gap" {
    this.requireOwned(principal, runId);
    if (lastSeq != null) {
      const known = this.db.exec("SELECT 1 FROM run_events WHERE run_id = ? AND seq = ?", [runId, lastSeq]);
      if (!known[0]) return "gap";
    }
    const after = lastSeq ?? 0;
    const rows = this.db.exec(
      "SELECT id, run_id, seq, state, at, message_key, preview_url FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq",
      [runId, after],
    );
    return (rows[0]?.values ?? []).map(toEvent);
  }

  /**
   * Atomic CAS: state update and event insert commit together or not at all.
   * Caller must hold a live claim before doing external work; this only guards the transition.
   */
  append(principal: Principal, runId: string, to: RunState, expectedVersion: number): StoredEvent {
    const cur = this.requireOwned(principal, runId);
    if (cur.version !== expectedVersion) throw new RunStoreError("conflict", "version mismatch");
    let next: RunSnapshot;
    try {
      next = transition({ state: cur.state, retries: cur.retries }, to);
    } catch (e) {
      if (e instanceof InvalidTransitionError) throw new RunStoreError("invalid", e.message);
      throw e;
    }
    const at = new Date().toISOString();
    const eventId = uid();
    const newVersion = cur.version + 1;
    this.db.run("BEGIN IMMEDIATE");
    try {
      this.db.run(
        `UPDATE runs SET state = ?, retries = ?, version = ? WHERE id = ? AND version = ? AND state = ?`,
        [next.state, next.retries, newVersion, runId, expectedVersion, cur.state],
      );
      const changed = this.db.getRowsModified();
      if (casOutcome(changed) !== "committed") {
        this.db.run("ROLLBACK");
        throw new RunStoreError("conflict", "lost update");
      }
      this.db.run(
        `INSERT INTO run_events (id, run_id, seq, state, at) VALUES (?, ?, ?, ?, ?)`,
        [eventId, runId, newVersion, next.state, at],
      );
      this.db.run("COMMIT");
      this.persist();
    } catch (e) {
      try { this.db.run("ROLLBACK"); } catch { /* already rolled back */ }
      throw e;
    }
    return {
      id: eventId,
      runId,
      seq: newVersion,
      state: next.state,
      at,
    };
  }

  /**
   * Claim or steal an expired lease. Returns a new fencing token.
   * Renewal of a live lease does not advance the token.
   */
  claim(runId: string, workerId: string, ttlMs: number, now = Date.now()): Lease | null {
    const expires = new Date(now + ttlMs).toISOString();
    this.db.run("BEGIN IMMEDIATE");
    try {
      const row = this.db.exec(
        "SELECT worker_id, fencing_token, expires_at FROM run_claims WHERE run_id = ?",
        [runId],
      );
      const current = row[0]?.values[0];
      if (!current) {
        this.db.run(
          "INSERT INTO run_claims (run_id, worker_id, fencing_token, expires_at) VALUES (?, ?, 1, ?)",
          [runId, workerId, expires],
        );
        this.db.run("COMMIT");
        this.persist();
        return { runId, workerId, token: 1, expiresAt: expires };
      }
      const owner = String(current[0]);
      const token = Number(current[1]);
      const exp = Date.parse(String(current[2]));
      if (owner === workerId && exp > now) {
        this.db.run("UPDATE run_claims SET expires_at = ? WHERE run_id = ? AND fencing_token = ?", [expires, runId, token]);
        this.db.run("COMMIT");
        this.persist();
        return { runId, workerId, token, expiresAt: expires };
      }
      if (exp > now) {
        this.db.run("ROLLBACK");
        return null;
      }
      const next = token + 1;
      this.db.run(
        "UPDATE run_claims SET worker_id = ?, fencing_token = ?, expires_at = ? WHERE run_id = ? AND fencing_token = ?",
        [workerId, next, expires, runId, token],
      );
      if (this.db.getRowsModified() !== 1) {
        this.db.run("ROLLBACK");
        return null;
      }
      this.db.run("COMMIT");
      this.persist();
      return { runId, workerId, token: next, expiresAt: expires };
    } catch (e) {
      try { this.db.run("ROLLBACK"); } catch { /* ignore */ }
      throw e;
    }
  }

  /** Heartbeat. Zero rows means the lease was stolen; caller must stop. */
  renew(runId: string, workerId: string, token: number, ttlMs: number, now = Date.now()): boolean {
    const expires = new Date(now + ttlMs).toISOString();
    this.db.run(
      `UPDATE run_claims SET expires_at = ?
       WHERE run_id = ? AND worker_id = ? AND fencing_token = ? AND expires_at > ?`,
      [expires, runId, workerId, token, new Date(now).toISOString()],
    );
    const ok = this.db.getRowsModified() === 1;
    if (ok) this.persist();
    return ok;
  }

  release(runId: string, workerId: string, token: number): void {
    this.db.run(
      "DELETE FROM run_claims WHERE run_id = ? AND worker_id = ? AND fencing_token = ?",
      [runId, workerId, token],
    );
    this.persist();
  }

  /** Append only if the caller still holds the live fence. */
  appendOwned(
    principal: Principal,
    runId: string,
    to: RunState,
    expectedVersion: number,
    workerId: string,
    token: number,
    now = Date.now(),
  ): StoredEvent {
    const live = this.db.exec(
      "SELECT 1 FROM run_claims WHERE run_id = ? AND worker_id = ? AND fencing_token = ? AND expires_at > ?",
      [runId, workerId, token, new Date(now).toISOString()],
    );
    if (!live[0]) throw new RunStoreError("conflict", "stale or missing lease");
    return this.append(principal, runId, to, expectedVersion);
  }

  private requireOwned(principal: Principal, runId: string): StoredRun {
    const rows = this.db.exec(
      "SELECT id, project_id, user_id, state, retries, version FROM runs WHERE id = ?",
      [runId],
    );
    const v = rows[0]?.values[0];
    if (!v) throw new RunStoreError("not_found", "run not found");
    if (String(v[2]) !== principal.userId) throw new RunStoreError("forbidden", "not owner");
    return {
      id: String(v[0]),
      projectId: String(v[1]),
      userId: String(v[2]),
      state: String(v[3]) as RunState,
      retries: Number(v[4]),
      version: Number(v[5]),
    };
  }
}

function toProject(v: unknown[]): StoredProject {
  const title = typeof v[3] === "string" ? v[3].replace(/\s+/g, " ").trim() : "";
  return { id: String(v[0]), locale: String(v[1]) as "ar" | "en", createdAt: String(v[2]), title: title || null };
}

function toEvent(v: unknown[]): StoredEvent {
  const messageKey = v[5] == null ? undefined : String(v[5]);
  const previewUrl = v[6] == null ? undefined : String(v[6]);
  return {
    id: String(v[0]),
    runId: String(v[1]),
    seq: Number(v[2]),
    state: String(v[3]) as RunState,
    at: String(v[4]),
    ...(messageKey ? { messageKey } : {}),
    ...(previewUrl ? { previewUrl } : {}),
  };
}
