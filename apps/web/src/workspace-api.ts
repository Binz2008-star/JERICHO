import { RunStateSchema, type RunState } from "@jericho/shared";
import type { Locale } from "@jericho/i18n";

export type SessionUser = { id: string; name: string; email: string };
export type Project = { id: string; locale: Locale; createdAt: string; title: string | null };
export type SavedRun = { id: string; projectId: string; state: RunState; prompt: string };
export type BookingInput = { customer: string; date: string; time: string };
export type Booking = BookingInput & { id: string };
export type PreviewDecision = { runId: string; supported: boolean };
export type Preview = { status: "unsupported"; source: "dev-deterministic"; decisions: PreviewDecision[] } | {
  status: "ready"; source: "dev-deterministic"; spec: { kind: "booking"; locale: Locale; appName: string; theme: "default" | "luxury" }; rejectedLatest: boolean; bookings: Booking[]; decisions: PreviewDecision[];
};
function parsePreview(value: unknown): Preview {
  const o = object(value);
  if (o.source !== "dev-deterministic") throw new ApiError(502);
  const decisions = array(o.decisions).map(v => { const d = object(v); if (typeof d.supported !== "boolean") throw new ApiError(502); return { runId: str(d.runId), supported: d.supported }; });
  if (decisions.length > 99 || new Set(decisions.map(d => d.runId)).size !== decisions.length) throw new ApiError(502);
  if (o.status === "unsupported") {
    if (decisions.some(d => d.supported)) throw new ApiError(502);
    return { status: "unsupported", source: o.source, decisions };
  }
  if (o.status !== "ready" || typeof o.rejectedLatest !== "boolean") throw new ApiError(502);
  const spec = object(o.spec);
  if (spec.kind !== "booking" || (spec.locale !== "ar" && spec.locale !== "en") || (spec.theme !== "default" && spec.theme !== "luxury")) throw new ApiError(502);
  if (!decisions.some(d => d.supported) || decisions.at(-1)?.supported !== !o.rejectedLatest) throw new ApiError(502);
  return { status: "ready", source: o.source, rejectedLatest: o.rejectedLatest, decisions,
    spec: { kind: spec.kind, locale: spec.locale, theme: spec.theme, appName: str(spec.appName) },
    bookings: array(o.bookings).map(v => { const b = object(v); return { id: str(b.id), customer: str(b.customer), date: str(b.date), time: str(b.time) }; }) };
}
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number) { super("Request failed"); this.status = status; }
}
type Obj = Record<string, unknown>;
function object(v: unknown): Obj {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ApiError(502);
  return v as Obj;
}
function str(v: unknown): string {
  if (typeof v !== "string" || !v.length) throw new ApiError(502);
  return v;
}
function array(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw new ApiError(502);
  return v;
}
function state(v: unknown): RunState {
  const parsed = RunStateSchema.safeParse(v);
  if (!parsed.success) throw new ApiError(502);
  return parsed.data;
}
function project(v: unknown): Project {
  const o = object(v);
  if (o.locale !== "ar" && o.locale !== "en") throw new ApiError(502);
  const createdAt = str(o.createdAt);
  if (!Number.isFinite(Date.parse(createdAt))) throw new ApiError(502);
  const title = o.title === null ? null : str(o.title);
  if (title !== null && title.length > 240) throw new ApiError(502);
  return { id: str(o.id), locale: o.locale, createdAt, title };
}
function savedRun(v: unknown): SavedRun {
  const o = object(v);
  return { id: str(o.id), projectId: str(o.projectId), prompt: str(o.prompt), state: state(o.state) };
}

export function createWorkspaceApi(fetcher: typeof fetch = fetch) {
  async function request(path: string, options: RequestInit = {}): Promise<unknown> {
    let res: Response;
    try {
      res = await fetcher(path, { ...options, credentials: "same-origin", cache: "no-store" });
    } catch { throw new ApiError(0); }
    if (!res.ok) throw new ApiError(res.status);
    try { return await res.json(); } catch { throw new ApiError(502); }
  }
  const post = (path: string, data: unknown) => request(path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
  });
  return {
    async session(): Promise<SessionUser | null> {
      const raw = await request("/api/auth/get-session");
      if (raw === null) return null;
      const u = object(object(raw).user);
      return { id: str(u.id), name: str(u.name), email: str(u.email) };
    },
    async signIn(email: string, password: string): Promise<SessionUser> {
      await post("/api/auth/sign-in/email", { email, password });
      const user = await this.session();
      if (!user) throw new ApiError(401);
      return user;
    },
    async signUp(name: string, email: string, password: string): Promise<SessionUser> {
      await post("/api/auth/sign-up/email", { name, email, password });
      const user = await this.session();
      if (!user) throw new ApiError(401);
      return user;
    },
    async signOut(): Promise<void> {
      await post("/api/auth/sign-out", {});
      if (await this.session()) throw new ApiError(409);
    },
    async projects(): Promise<Project[]> {
      return array(object(await request("/projects")).projects).map(project);
    },
    async history(projectId: string): Promise<SavedRun[]> {
      const rows = array(object(await request("/projects/" + encodeURIComponent(projectId) + "/runs")).runs).map(savedRun);
      if (rows.some(r => r.projectId !== projectId)) throw new ApiError(502);
      return rows;
    },
    async preview(projectId: string): Promise<Preview> {
      return parsePreview(object(await request("/projects/" + encodeURIComponent(projectId) + "/preview")).preview);
    },
    async book(projectId: string, input: BookingInput): Promise<Preview> {
      return parsePreview(object(await post("/projects/" + encodeURIComponent(projectId) + "/preview/bookings", input)).preview);
    },
    async createRun(prompt: string, locale: Locale, projectId?: string): Promise<SavedRun> {
      const body = object(await post("/runs", {
        prompt, locale, ...(projectId === undefined ? {} : { projectId }),
      }));
      const run = object(body.run);
      const result = savedRun({ ...run, prompt });
      if (projectId !== undefined && result.projectId !== projectId) throw new ApiError(502);
      return result;
    },
  };
}
