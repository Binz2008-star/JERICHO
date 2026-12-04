import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";

const browserModule = process.env.JERICHO_PLAYWRIGHT_MODULE;
if (!browserModule) throw new Error("JERICHO_PLAYWRIGHT_MODULE is required");
const { chromium } = await import(pathToFileURL(browserModule).href);
const base = process.env.JERICHO_BROWSER_URL ?? "http://127.0.0.1:5173";
const out = resolve(process.env.JERICHO_BROWSER_ARTIFACTS ?? "browser-evidence");
await mkdir(out, { recursive: true });
const password = randomBytes(24).toString("base64url");
const alice = "alice-browser@example.test";
const bob = "bob-browser@example.test";
const browser = await chromium.launch({ headless: true });
const a = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await a.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", e => errors.push(e.name));
const screenshot = async (p, name) => p.screenshot({ path: resolve(out, name + ".png"), fullPage: true });
const button = (p, name) => p.getByRole("button", { name, exact: true });

async function signup(p, email, name) {
  await p.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  await button(p, "Create account").click();
  await p.getByLabel("Name", { exact: true }).fill(name);
  await p.getByLabel("Email", { exact: true }).fill(email);
  await p.getByLabel("Password", { exact: true }).fill(password);
  await p.locator("form button[type=submit]").click();
  await p.getByRole("heading", { name: "What do you want to build today?" }).waitFor();
}

try {
  await page.goto(base);
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  await screenshot(page, "01-sign-in-desktop");
  await signup(page, alice, "Alice test");
  await screenshot(page, "02-start-desktop");
  await page.getByLabel("What do you want to build today?").fill("Create a booking app with customers and a dashboard");
  const createdResponse = page.waitForResponse(r => r.url().endsWith("/runs") && r.request().method() === "POST");
  await page.locator(".start .cta").click();
  const created = await createdResponse;
  assert.equal(created.status(), 201);
  const { run } = await created.json();
  assert.match(run.projectId, /^[0-9a-f-]{36}$/);
  await page.getByText("Create a booking app with customers and a dashboard", { exact: true }).waitFor();
  await page.locator(".booking-app.default").waitFor();
  await page.getByLabel("Customer name", { exact: true }).fill("Acceptance customer");
  await page.getByLabel("Date", { exact: true }).fill("2027-01-15");
  await page.getByLabel("Time", { exact: true }).fill("10:30");
  await button(page, "Add booking").click();
  await page.locator(".booking-list").getByText("Acceptance customer", { exact: true }).waitFor();
  await screenshot(page, "03-build-desktop");
  await page.locator(".composer textarea").fill("Make it more luxurious");
  await page.locator(".composer button").click();
  await page.locator(".booking-app.luxury").waitFor();
  await page.locator(".booking-list").getByText("Acceptance customer", { exact: true }).waitFor();
  await screenshot(page, "09-luxury-preview");
  await page.locator(".composer textarea").fill("Add payment processing");
  await page.locator(".composer button").click();
  await page.getByText("That change is not supported. Your last working design and bookings are preserved.", { exact: true }).waitFor();
  await page.locator(".booking-app.luxury").waitFor();
  await page.locator(".booking-list").getByText("Acceptance customer", { exact: true }).waitFor();
  await page.getByText("Request not supported", { exact: true }).waitFor();
  await screenshot(page, "10-rejected-change");
  await page.locator(".composer textarea").fill("Make the theme simple");
  await page.locator(".composer button").click();
  await page.locator(".booking-app.default").waitFor();
  await page.locator(".booking-list").getByText("Acceptance customer", { exact: true }).waitFor();
  await button(page, "My projects").click();
  await page.locator(".project-card").waitFor();
  assert.equal(await page.locator(".project-card").count(), 1);
  await page.locator(".project-card").getByText("Create a booking app with customers and a dashboard", { exact: true }).waitFor();
  await screenshot(page, "04-projects-desktop");
  await page.locator(".project-card").click();
  await page.getByText("Make the theme simple", { exact: true }).waitFor();
  await button(page, "Sign out").click();
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  assert.equal(await page.locator(".project-card").count(), 0);
  assert.equal((await a.request.get(base + "/projects")).status(), 401);
  await page.getByLabel("Email", { exact: true }).fill(alice);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
  await page.getByRole("heading", { name: "What do you want to build today?" }).waitFor();
  await button(page, "My projects").click();
  await page.locator(".project-card").click();
  await page.getByText("Make the theme simple", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "What do you want to build today?" }).waitFor();
  await button(page, "My projects").click();
  await page.locator(".project-card").click();
  await page.getByText("Create a booking app with customers and a dashboard", { exact: true }).waitFor();
  await page.locator(".booking-list").getByText("Acceptance customer", { exact: true }).waitFor();

  // Actual mobile viewport and Arabic direction, no mock data.
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "العربية").click();
  await page.waitForFunction(() => document.documentElement.dir === "rtl" && document.documentElement.lang === "ar");
  await screenshot(page, "05-arabic-mobile-chat");
  await button(page, "تطبيقي").click();
  await page.locator(".panel-app").waitFor({ state: "visible" });
  await screenshot(page, "06-arabic-mobile-preview");
  await button(page, "مشاريعي").click();
  await page.locator(".project-card").waitFor();
  await screenshot(page, "07-arabic-mobile-projects");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "mobile horizontal overflow");

  // Real Arabic venue request via the integrated evaluated parser.
  await button(page, "البداية").click();
  await page.getByLabel("شو بدك تصنع اليوم؟", { exact: true }).fill("ابني لي نظام مواعيد لصالون تجميل");
  await page.locator(".start .cta").click();
  await button(page, "تطبيقي").click();
  await page.locator(".booking-app[lang=ar][dir=rtl]").waitFor();
  await screenshot(page, "11-arabic-venue-preview");

  // Second real account in an independent browser cookie jar.
  const b = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(15000);
    await p.goto(base);
    await signup(p, bob, "Bob test");
    await button(p, "My projects").click();
    await p.getByText("No projects yet. Start with an idea.", { exact: true }).waitFor();
    assert.equal((await b.request.get(base + "/projects/" + run.projectId + "/runs")).status(), 404);
    assert.equal((await b.request.get(base + "/projects/" + run.projectId + "/preview")).status(), 404);
    assert.equal((await b.request.post(base + "/projects/" + run.projectId + "/preview/bookings", {data:{customer:"Foreign",date:"2027-01-15",time:"10:30"}})).status(), 404);
    const denied = await b.request.post(base + "/runs", { data: { projectId: run.projectId, prompt: "foreign request", locale: "en" } });
    assert.equal(denied.status(), 404);
    await screenshot(p, "08-second-account-empty");
  } finally { await b.close(); }
  assert.deepEqual(errors, [], "uncaught page errors");
  console.log("PASS: Chromium desktop/mobile, Arabic RTL, real accounts, persisted booking, luxury/simple themes, rejected unsupported edit, reload and cross-account isolation");
} finally {
  await browser.close();
}
