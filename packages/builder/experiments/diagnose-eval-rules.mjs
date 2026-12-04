// Offline diagnostic only. Does not replace Eval-001, Zod validation, or the sandbox driver.
// Run with Node 22: node --experimental-strip-types packages/builder/experiments/diagnose-eval-rules.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, copyFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CASES } from "./eval-001/dataset.ts";
import { datasetSha256, criteriaSha256 } from "./eval-001/criteria.ts";
import { bookingTheme } from "../src/interpret-rules.ts";
assert.equal(datasetSha256(), "cec4e17e25048e516063af9ba54a8c1771a12c3426e13d6f8f9dd15e79eaf12c");
assert.equal(criteriaSha256(), "2f60e9eeaf4f5e24329ed2288e2248c3a0542eebfeb0221466dfb29f928c1ed6");
async function withTemplate(root, work) {
  const child = spawn(process.execPath, [join(root, "server.mjs")], { cwd: root, env: { PORT: "0", NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "exit");
  try {
    const base = await new Promise((resolve, reject) => {
      let buffer = "";
      const timer = setTimeout(() => reject(new Error("template startup timeout")), 3000);
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("template exited before startup")); });
      child.stdout.on("data", b => { buffer += b; const m = /"listening":(\d+)/.exec(buffer); if (m) { clearTimeout(timer); resolve("http://127.0.0.1:" + m[1]); } });
    });
    return await work(base);
  } finally { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); await closed; }
}
async function lifecycle(c, theme) {
  const root = await mkdtemp(join(tmpdir(), "jericho-offline-diagnostic-"));
  try {
    const spec = {kind:"booking", locale:c.locale, appName:c.locale === "ar" ? "نظام الحجوزات" : "Booking Manager", theme};
    for (const name of ["server.mjs","client.js"]) await copyFile(new URL("../templates/booking/" + name, import.meta.url), join(root,name));
    await writeFile(join(root,"spec.json"), JSON.stringify(spec));
    await withTemplate(root, async base => {
      const response = await fetch(base, {signal:AbortSignal.timeout(3000)});
      assert.equal(response.status,200);
      const html=await response.text();
      for (const marker of [`lang="${c.locale}"`, `dir="${c.locale === "ar" ? "rtl":"ltr"}"`, `data-theme="${theme}"`]) assert.ok(html.includes(marker));
      assert.ok(!html.includes(c.prompt.trim()));
      const post=await fetch(base+"/api/bookings",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({customer:"Diagnostic",date:"2027-01-15",time:"10:30"}),signal:AbortSignal.timeout(3000)});
      assert.equal(post.status,201);
    });
    await withTemplate(root, async base => {
      const response=await fetch(base+"/api/bookings",{signal:AbortSignal.timeout(3000)});
      assert.equal(response.status,200);const rows=await response.json();assert.equal(rows.length,1);assert.equal(rows[0].customer,"Diagnostic");
    });
  } finally { await rm(root,{recursive:true,force:true}); }
}
const rows=[];
for(const c of CASES){
  const p=c.prompt.trim(); // mirrors length only; does not execute actual Zod gate
  const theme=bookingTheme(c.prompt);
  const actual=p.length<3||p.length>4000?"rejected_input":theme===null?"unsupported":"built";
  const result={id:c.id,locale:c.locale,expected:c.expected,actual,theme:actual==="built"?theme:null,expectedTheme:c.expectedTheme??null,templateCheck:null};
  if(actual==="built") { try {await lifecycle(c,theme);result.templateCheck="PASS";} catch(e){result.templateCheck="FAIL";console.error(c.id,String(e));} }
  rows.push(result);
}
const expectedBuilds=rows.filter(r=>r.expected==="built"&&r.actual==="built");
const checks=rows.filter(r=>r.templateCheck!==null);
const report={kind:"offline_parser_and_direct_template_diagnostic_NOT_official_eval",datasetSha256:datasetSha256(),criteriaSha256:criteriaSha256(),outcome:{correct:rows.filter(r=>r.expected===r.actual).length,total:rows.length},theme:{correct:expectedBuilds.filter(r=>r.theme===r.expectedTheme).length,total:expectedBuilds.length},potentialFalseBuilds:rows.filter(r=>r.expected!=="built"&&r.actual==="built").length,directTemplate:{passed:checks.filter(r=>r.templateCheck==="PASS").length,total:checks.length},mismatches:rows.filter(r=>r.expected!==r.actual).map(r=>r.id),rows};
console.log(JSON.stringify(report,null,2));
if(report.outcome.correct<27||report.theme.correct!==report.theme.total||report.potentialFalseBuilds!==0||report.directTemplate.passed!==report.directTemplate.total)process.exitCode=1;
