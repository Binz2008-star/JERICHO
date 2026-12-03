import { RunStateSchema, type RunState } from "@jericho/shared";
import type { Locale } from "@jericho/i18n";

export type SessionUser = { id: string; name: string; email: string };
export type Project = { id: string; locale: Locale; createdAt: string };
export type SavedRun = { id: string; projectId: string; state: RunState; prompt: string };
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
  return { id: str(o.id), locale: o.locale, createdAt };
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
