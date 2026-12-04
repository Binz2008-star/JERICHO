import { useState } from "react";
import { t, type Locale } from "@jericho/i18n";
import type { Preview, BookingInput } from "./workspace-api";

export function BookingPreview({ preview, locale, busy, onAdd }: { preview: Preview | null; locale: Locale; busy: boolean; onAdd: (value: BookingInput) => void }) {
  const [customer, setCustomer] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const tr = (key: Parameters<typeof t>[1]) => t(locale, key);
  if (!preview || preview.status !== "ready") return <div className="empty-preview"><span className="preview-symbol" aria-hidden="true">◇</span><h2>{tr("build.preview.title")}</h2><p>{tr(busy ? "studio.checking" : preview?.status === "unsupported" ? "studio.unsupported" : "studio.not_ready")}</p></div>;
  const p = preview;
  const appText = (key: Parameters<typeof t>[1]) => t(p.spec.locale, key);
  return <article className={"booking-app " + p.spec.theme} dir={p.spec.locale === "ar" ? "rtl" : "ltr"} lang={p.spec.locale}>
    <div className="app-kicker"><span className="live-dot"/>{tr("studio.preview_label")}</div>
    <header className="booking-header"><div><p className="booking-overline">{appText("booking.heading")}</p><h2>{p.spec.appName}</h2></div><div className="booking-stat"><strong>{p.bookings.length}</strong><span>{appText("booking.total")}</span></div></header>
    <section className="booking-form"><h3>{appText("booking.new")}</h3>
      <form onSubmit={e => { e.preventDefault(); if (!busy && customer.trim() && date && time) onAdd({ customer: customer.trim(), date, time }); }}>
        <label>{appText("booking.customer")}<input value={customer} onChange={e => setCustomer(e.target.value)} required maxLength={80}/></label>
        <div className="booking-fields"><label>{appText("booking.date")}<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label><label>{appText("booking.time")}<input type="time" value={time} onChange={e => setTime(e.target.value)} required/></label></div>
        <button className="booking-submit" disabled={busy || !customer.trim() || !date || !time} type="submit">{appText("booking.add")}</button>
      </form>
    </section>
    <section className="booking-list"><h3>{appText("booking.heading")}</h3>{p.bookings.length ? <ul>{p.bookings.map(b => <li key={b.id}><strong>{b.customer}</strong><span dir="ltr">{b.date} · {b.time}</span></li>)}</ul> : <p>{appText("booking.empty")}</p>}</section>
  </article>;
}
