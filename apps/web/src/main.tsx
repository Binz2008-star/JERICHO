import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { dir, t, type Locale, type MessageKey } from "@jericho/i18n";
import "./styles.css";
import { messageText, type ChatMessage } from "./messages";
import { startRun, stateKey, type RunNotice } from "./run-session";

type View = "start" | "build" | "publish";
type MobileTab = "chat" | "app";

function readLocale(): Locale {
  try { return localStorage.getItem("jericho.locale") === "ar" ? "ar" : "en"; } catch { return "en"; }
}

function App() {
  const [locale, setLocale] = useState<Locale>(readLocale);
  const [view, setView] = useState<View>("start");
  const [prompt, setPrompt] = useState("");
  const [mobileTab, setMobileTab] = useState<MobileTab>("chat");
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const navKeys: Record<View, MessageKey> = { start: "nav.start", build: "nav.build", publish: "nav.publish" };

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir(locale);
    try { localStorage.setItem("jericho.locale", locale); } catch { /* ignore */ }
  }, [locale]);

  const switchLang = () => setLocale(locale === "ar" ? "en" : "ar");

  const startProject = () => {
    if (prompt.trim().length < 3) return;
    const idea = prompt;
    setMessages([{ role: "user", text: idea }]);
    setView("build");
    void startRun({
      prompt: idea,
      locale,
      onNotice: (notice: RunNotice) => {
        const key = notice.kind === "state" ? stateKey(notice.state) : notice.key;
        setMessages((m) => [...m, { role: "assistant", key }]);
      },
    });
  };

  const sendMessage = (text: string) => {
    if (!text.trim()) return;
    setMessages((m) => [
      ...m,
      { role: "user", text },
      { role: "assistant", key: "run.error.unavailable" },
    ]);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">JERICHO</div>
        <nav className="nav" aria-label="Primary">
          {(["start", "build", "publish"] as View[]).map((v) => (
            <button key={v} type="button" aria-current={view === v} onClick={() => setView(v)}>
              {t(locale, navKeys[v])}
            </button>
          ))}
        </nav>
        <button type="button" className="lang" onClick={switchLang}>{t(locale, "lang.switch")}</button>
      </header>

      <div className="banner" role="status">{t(locale, "demo.banner")}</div>

      <main className="main">
        {view === "start" && (
          <section className="start">
            <h1>{t(locale, "start.title")}</h1>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t(locale, "start.placeholder")}
              aria-label={t(locale, "start.title")}
            />
            <div>
              <button type="button" className="cta" disabled={prompt.trim().length < 3} onClick={startProject}>
                {t(locale, "start.cta")}
              </button>
            </div>
            <div className="examples">
              <span style={{ fontSize: "0.875rem", color: "var(--text-muted)" }}>{t(locale, "start.examples")}:</span>
              <button type="button" onClick={() => setPrompt(locale === "ar" ? "تطبيق حجوزات مع عملاء ولوحة تحكم" : "A booking app with customers and a dashboard")}>
                {locale === "ar" ? "حجوزات" : "Bookings"}
              </button>
              <button type="button" onClick={() => setPrompt(locale === "ar" ? "متجر ملابس أونلاين" : "An online clothing store")}>
                {locale === "ar" ? "متجر" : "Store"}
              </button>
            </div>
          </section>
        )}

        {view === "build" && (
          <div className="build">
            <div className={`panel panel-chat ${mobileTab === "app" ? "mobile-hidden" : ""}`}>
              <div className="panel-header">{t(locale, "tab.chat")}</div>
              <div className="chat-messages">
                {messages.length === 0 ? (
                  <div style={{ color: "var(--text-muted)", textAlign: "center", marginTop: "2rem" }}>{t(locale, "status.empty")}</div>
                ) : messages.map((m, i) => (
                  <div key={i} className={`message ${m.role}`}>{messageText(m, (k) => t(locale, k))}</div>
                ))}
              </div>
              <form className="composer" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const text = String(fd.get("msg") || ""); sendMessage(text); e.currentTarget.reset(); }}>
                <textarea name="msg" placeholder={t(locale, "build.chat.placeholder")} rows={1} />
                <button type="submit">{t(locale, "build.send")}</button>
              </form>
            </div>
            <div className={`panel panel-app ${mobileTab === "chat" ? "mobile-hidden" : ""}`}>
              <div className="panel-header">
                {t(locale, "build.preview.title")}
                <span style={{ fontSize: "0.75rem", fontWeight: 400, color: "var(--text-muted)" }}>{t(locale, "build.preview.demo")}</span>
              </div>
              <div className="preview-content">
                <div>
                  <p style={{ fontSize: "1.1rem", marginBottom: "0.5rem" }}>{t(locale, "status.empty")}</p>
                  <p style={{ fontSize: "0.875rem" }}>{t(locale, "run.state.preview_ready")}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {view === "publish" && (
          <section className="publish">
            <h1>{t(locale, "publish.title")}</h1>
            <div className="card">
              <h2>{t(locale, "publish.ready")}</h2>
              <p style={{ color: "var(--text-muted)", margin: "0 0 1rem" }}>{t(locale, "publish.demo")}</p>
              <ul className="checklist">
                <li><strong>{t(locale, "publish.working")}:</strong> {t(locale, "publish.working.detail")}</li>
                <li><strong>{t(locale, "publish.tested")}:</strong> {t(locale, "publish.tested.detail")}</li>
                <li><strong>{t(locale, "publish.missing")}:</strong> {t(locale, "publish.missing.detail")}</li>
              </ul>
            </div>
            <button type="button" className="publish-cta" disabled title={t(locale, "publish.demo")}>
              {t(locale, "nav.publish")} — {t(locale, "publish.demo")}
            </button>
          </section>
        )}
      </main>

      {view === "build" && (
        <nav className="mobile-tabs" aria-label="Mobile views">
          <button type="button" aria-current={mobileTab === "chat"} onClick={() => setMobileTab("chat")}>{t(locale, "tab.chat")}</button>
          <button type="button" aria-current={mobileTab === "app"} onClick={() => setMobileTab("app")}>{t(locale, "tab.app")}</button>
        </nav>
      )}
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
