import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { dir, t, type Locale, type MessageKey } from "@jericho/i18n";
import "./styles.css";
import { BookingPreview } from "./booking-preview";
import { ApiError, createWorkspaceApi, type Project, type SavedRun, type SessionUser, type Preview, type BookingInput } from "./workspace-api";

type View = "start" | "projects" | "build" | "publish";
type MobileTab = "chat" | "app";
const api = createWorkspaceApi();
function readLocale(): Locale {
  try { return localStorage.getItem("jericho.locale") === "ar" ? "ar" : "en"; } catch { return "en"; }
}
function errorKey(error: unknown): MessageKey {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return "run.error.auth";
    if (error.status === 404) return "workspace.not_found";
    if (error.status === 409) return "workspace.conflict";
  }
  return "status.error";
}

function App() {
  const [locale, setLocale] = useState<Locale>(readLocale);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [signUp, setSignUp] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const logoutBlocked = useRef(false);
  const operation = useRef(false);
  const tr = (key: MessageKey) => t(locale, key);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir(locale);
    try { localStorage.setItem("jericho.locale", locale); } catch { /* ignore */ }
  }, [locale]);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    const check = async () => {
      if (operation.current || logoutBlocked.current) return;
      const version = ++sequence;
      // Hide private data while a restored or changed session is being verified.
      setChecking(true);
      try {
        const current = await api.session();
        if (active && version === sequence && !operation.current) {
          setUser(current); setLogoutFailed(false); setError(null);
        }
      } catch {
        if (active && version === sequence && !operation.current) { setUser(null); setError("auth.session_error"); }
      } finally {
        if (active && version === sequence && !operation.current) setChecking(false);
      }
    };
    void check();
    const visible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", visible);
    return () => { active = false; document.removeEventListener("visibilitychange", visible); };
  }, []);

  async function authenticate(form: HTMLFormElement) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError(null);
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    form.reset();
    try {
      const current = signUp ? await api.signUp(name, email, password) : await api.signIn(email, password);
      setUser(current); setSignUp(false);
    } catch { setUser(null); setError("auth.failed"); }
    finally { operation.current = false; setBusy(false); setChecking(false); }
  }
  async function logout() {
    if (operation.current) return;
    operation.current = true; setBusy(true); setUser(null); setError(null);
    try { await api.signOut(); logoutBlocked.current = false; setLogoutFailed(false); }
    catch { logoutBlocked.current = true; setLogoutFailed(true); setError("auth.logout_failed"); }
    finally { operation.current = false; setBusy(false); setChecking(false); }
  }
  const expire = () => { setUser(null); setError("run.error.auth"); };

  return <div className="app">
    <header className="topbar">
      <div className="logo"><span className="brand-mark" aria-hidden="true">J</span><span>JERICHO</span><small>STUDIO</small></div>
      <div className="account-actions">
        {user && !checking && <><span className="account-name">{user.name}</span><button className="lang" disabled={busy} onClick={() => void logout()}>{tr("auth.sign_out")}</button></>}
        <button className="lang" onClick={() => setLocale(locale === "ar" ? "en" : "ar")}>{tr("lang.switch")}</button>
      </div>
    </header>
    <div className="banner" role="status">{tr("demo.banner")}</div>
    {error && <p className="error-notice" role="alert">{tr(error)}</p>}
    {checking ? <main className="main" role="status">{tr("status.loading")}</main> :
      user ? <Workspace key={user.id} locale={locale} onExpired={expire} /> :
      <main className="main">
        <section className="auth-card card"><p className="eyebrow">JERICHO STUDIO / LOCAL PREVIEW</p>
          <h1>{tr(signUp ? "auth.sign_up" : "auth.sign_in")}</h1>
          {logoutFailed ? <button className="primary" disabled={busy} onClick={() => void logout()}>{tr("auth.retry_logout")}</button> :
          <form onSubmit={e => { e.preventDefault(); void authenticate(e.currentTarget); }}>
            {signUp && <label>{tr("auth.name")}<input name="name" autoComplete="name" required maxLength={100} /></label>}
            <label>{tr("auth.email")}<input name="email" type="email" autoComplete="email" required /></label>
            <label>{tr("auth.password")}<input name="password" type="password" autoComplete={signUp ? "new-password" : "current-password"} required minLength={signUp ? 8 : 1} maxLength={128} /></label>
            <button className="primary" disabled={busy} type="submit">{tr(busy ? "status.loading" : signUp ? "auth.sign_up" : "auth.sign_in")}</button>
            <button type="button" className="lang" disabled={busy} onClick={() => { setSignUp(!signUp); setError(null); }}>{tr(signUp ? "auth.sign_in" : "auth.sign_up")}</button>
          </form>}
        </section>
      </main>}
  </div>;
}

function Workspace({ locale, onExpired }: { locale: Locale; onExpired: () => void }) {
  const [view, setView] = useState<View>("start");
  const [prompt, setPrompt] = useState("");
  const [mobileTab, setMobileTab] = useState<MobileTab>("chat");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [runs, setRuns] = useState<SavedRun[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const mounted = useRef(true);
  const operation = useRef(false);
  const tr = (key: MessageKey) => t(locale, key);
  const navKeys: Record<View, MessageKey> = { start: "nav.start", projects: "nav.projects", build: "nav.build", publish: "nav.publish" };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function perform(task: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError(null);
    try { await task(); }
    catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { onExpired(); return; }
      setError(errorKey(e));
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function showProjects() {
    setView("projects"); setSelected(null); setRuns([]); setProjects([]); setPreview(null);
    void perform(async () => {
      const data = await api.projects();
      if (mounted.current) setProjects(data);
    });
  }
  function openProject(id: string) {
    setSelected(null); setRuns([]); setPreview(null);
    void perform(async () => {
      const data = await api.history(id);
      if (mounted.current) { setSelected(id); setRuns(data); setView("build"); }
      const result = await api.preview(id);
      if (mounted.current) setPreview(result);
    });
  }
  async function submitPrompt(text: string, existing?: string) {
    if (text.trim().length < 3 || text.trim().length > 4000) return;
    await perform(async () => {
      const saved = await api.createRun(text.trim(), locale, existing);
      if (!mounted.current) return;
      setSelected(saved.projectId);
      setRuns(prev => existing ? [...prev, saved] : [saved]);
      setPrompt(""); setView("build"); setPreview(null);
      const result = await api.preview(saved.projectId);
      if (mounted.current) setPreview(result);
    });
  }
  function addBooking(input: BookingInput) {
    if (!selected) return;
    const id = selected;
    void perform(async () => {
      const result = await api.book(id, input);
      if (mounted.current) setPreview(result);
    });
  }
  function navigate(v: View) {
    if (busy) return;
    if (v === "projects") { showProjects(); return; }
    if (v === "start") { setSelected(null); setRuns([]); setPrompt(""); setPreview(null); }
    setError(null); setView(v);
  }
  return <>
    <nav className="nav workspace-nav" aria-label={tr("workspace.navigation")}>
      {(["start", "projects", "build", "publish"] as View[]).map(v =>
        <button key={v} type="button" disabled={busy || (v === "build" && !selected)} aria-current={view === v} onClick={() => navigate(v)}>{tr(navKeys[v])}</button>)}
    </nav>
    <main className="main">
      {error && <p role="alert" className="error-notice">{tr(error)}</p>}
      {busy && <p role="status">{tr("status.loading")}</p>}
      {view === "start" && <section className="start">
        <p className="eyebrow">{tr("studio.eyebrow")}</p><h1>{tr("start.title")}</h1><p className="hero-copy">{tr("studio.subtitle")}</p><div className="prompt-shell">
        <textarea value={prompt} maxLength={4000} onChange={e => setPrompt(e.target.value)} placeholder={tr("start.placeholder")} aria-label={tr("start.title")} />
        <div><button type="button" className="cta" disabled={busy || prompt.trim().length < 3} onClick={() => void submitPrompt(prompt)}>{tr("start.cta")}</button></div>
        </div><div className="examples">
          <span>{tr("start.examples")}:</span>
          <button type="button" onClick={() => setPrompt(locale === "ar" ? "أنشئ تطبيق حجوزات للعملاء مع لوحة تحكم" : "Create a booking app with customers and a dashboard")}>{tr("example.booking")}</button>
          <button type="button" onClick={() => setPrompt(locale === "ar" ? "أنشئ تطبيق حجوزات فاخر" : "Create a luxury booking app")}>{tr("studio.luxury_example")}</button>
        </div>
      </section>}
      {view === "projects" && <section className="projects">
        <div className="section-head"><h1>{tr("nav.projects")}</h1><button className="lang" disabled={busy} onClick={showProjects}>{tr("workspace.refresh")}</button></div>
        {!busy && !error && projects.length === 0 && <p>{tr("workspace.empty")}</p>}
        <div className="project-grid">
          {projects.map(p => <button className="project-card card" key={p.id} disabled={busy} onClick={() => openProject(p.id)}>
            <strong dir="auto">{p.title ?? (tr("workspace.project") + " " + p.id.slice(0, 8))}</strong>
            <span>{new Date(p.createdAt).toLocaleString(locale === "ar" ? "ar-AE" : "en-AE")}</span>
            <span>{p.locale === "ar" ? "العربية" : "English"}</span>
          </button>)}
        </div>
        <p className="muted">{tr("workspace.limit")}</p>
      </section>}
      {view === "build" && <div className="build">
        <section className={"panel panel-chat " + (mobileTab === "app" ? "mobile-hidden" : "")}>
          <div className="panel-header">{tr("tab.chat")}<button className="lang" disabled={busy || !selected} onClick={() => { if (selected) openProject(selected); }}>{tr("workspace.refresh")}</button></div>
          <div className="chat-messages">
            {runs.length === 0 && <p>{tr("status.empty")}</p>}
            {runs.map(r => { const decision = preview?.decisions.find(d => d.runId === r.id); return <div className="run-entry" key={r.id}><div className="message user" dir="auto">{r.prompt}</div>{decision && <span className={"request-decision " + (decision.supported ? "supported" : "refused")}>{tr(decision.supported ? "studio.request_supported" : "studio.request_refused")}</span>}</div>; })}
          </div>
          <div className="studio-result" role="status">
            {busy ? tr("studio.checking") : preview?.status === "ready" ? tr(preview.rejectedLatest ? "studio.rejected_change" : "studio.ready") : preview?.status === "unsupported" ? tr("studio.unsupported") : tr("studio.not_ready")}
          </div>
          <p className="muted composer-note">{tr("studio.limits")}</p>
          {preview?.status === "ready" && <div className="theme-actions"><button type="button" className="lang" disabled={busy} onClick={() => void submitPrompt(locale === "ar" ? "خليه أفخم" : "Make it more luxurious", selected ?? undefined)}>{tr("studio.luxury")}</button><button type="button" className="lang" disabled={busy} onClick={() => void submitPrompt(locale === "ar" ? "خليه بسيط" : "Make it simple", selected ?? undefined)}>{tr("studio.simple")}</button></div>}
          <form className="composer" onSubmit={e => {
            e.preventDefault();
            if (selected) void submitPrompt(prompt, selected);
          }}>
            <textarea value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={4000} aria-label={tr("build.chat.placeholder")} placeholder={tr("build.chat.placeholder")} rows={1} />
            <button type="submit" disabled={busy || !selected || prompt.trim().length < 3}>{tr("build.send")}</button>
          </form>
        </section>
        <section className={"panel panel-app " + (mobileTab === "chat" ? "mobile-hidden" : "")}>
          <div className="panel-header">{tr("build.preview.title")}</div>
          <div className="preview-content"><BookingPreview preview={preview} locale={locale} busy={busy} onAdd={addBooking}/></div>
        </section>
      </div>}
      {view === "publish" && <section className="publish"><h1>{tr("publish.title")}</h1><div className="card"><p>{tr("publish.demo")}</p><p>{tr("publish.missing.detail")}</p></div><button className="publish-cta" disabled>{tr("nav.publish")}</button></section>}
    </main>
    {view === "build" && <nav className="mobile-tabs" aria-label={tr("workspace.navigation")}>
      <button type="button" aria-current={mobileTab === "chat"} onClick={() => setMobileTab("chat")}>{tr("tab.chat")}</button>
      <button type="button" aria-current={mobileTab === "app"} onClick={() => setMobileTab("app")}>{tr("tab.app")}</button>
    </nav>}
  </>;
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
