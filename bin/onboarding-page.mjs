// onboarding-page.mjs: the browser half of bin/selftest-onboarding.sh. It drives the real dashboard that suite started on an empty data folder (QD_LINK is its one-time
// pairing link, QD_HOME_DIR the fake HOME, QD_OUTSIDE a folder outside it, QD_SHOTS where the pictures go) the way a newcomer would, in headless Chromium, and prints one
// line per check: "ok ...", "FAIL ..." or "skip ...". Nothing here goes to the internet, and nothing real is touched.
//   node bin/onboarding-page.mjs probe     exit 0 when a browser can start here, 3 when none can
import {createRequire} from "node:module";
import path from "node:path";

function load() {
  const req = createRequire(import.meta.url), tries = [];
  if (process.env.QD_PLAYWRIGHT_PATH) tries.push(createRequire(path.join(process.env.QD_PLAYWRIGHT_PATH, "x.js")));
  tries.push(req);
  for (const r of tries) for (const n of ["playwright", "playwright-core"]) { try { return r(n); } catch (e) { /* next */ } }
  return null;
}
const pw = load();
if (!pw) { console.log("skip no playwright here"); process.exit(3); }
let browser;
try { browser = await pw.chromium.launch({headless: true, ...(process.env.QD_CHROME ? {executablePath: process.env.QD_CHROME} : {})}); }
catch (e) { console.log("skip no browser: " + String(e.message).split("\n")[0]); process.exit(3); }
if (process.argv[2] === "probe") { await browser.close(); process.exit(0); }

let bad = 0;
const ok = (label, cond, extra) => { if (cond) console.log("ok " + label); else { bad++; console.log("FAIL " + label + (extra !== undefined ? " | " + String(extra).slice(0, 500) : "")); } };
const ctx = await browser.newContext({viewport: {width: 1280, height: 900}}), page = await ctx.newPage(); page.setDefaultTimeout(10000);
// the page's clipboard is a recorder: what the Copy buttons write is read from here (the test reads it; the page never reads the clipboard)
await ctx.addInitScript(() => { window.__copied = []; window.__refuse = false; Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: t => window.__refuse ? Promise.reject(new Error("refused")) : (window.__copied.push(String(t)), Promise.resolve())}}); });
const problems = [], writes = [];
page.on("console", m => { if (m.type() === "error" && !/status of 400/.test(m.text())) problems.push(m.text()); }); page.on("pageerror", e => problems.push(e.message));
page.on("response", r => { if (r.status() >= 400 && !(r.status() === 400 && /\/api\/attach$/.test(r.url()))) problems.push(r.url() + " " + r.status()); });
page.on("request", r => { if (r.method() === "POST" && /\/api\/attach$/.test(r.url()) && (r.postData() || "").includes('"apply":true')) writes.push(r.postData()); });
const sleep = ms => new Promise(r => setTimeout(r, ms)), text = async s => (await page.locator(s).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const shot = name => page.screenshot({path: path.join(process.env.QD_SHOTS, name + ".png")}).catch(() => null);      // a picture is a bonus
const listed = () => page.waitForSelector("#page li.row .t", {timeout: 60000});

try {
  // ---- the setup page: what is missing first, each with the command to run ----
  await page.goto(process.env.QD_LINK); await listed();
  const f = await page.evaluate(() => ({h1: document.querySelector("#page h1").textContent, title: document.title, rows: [...document.querySelectorAll("#page li.row")].map(r => [r.querySelector("b").textContent, r.querySelector(".t").textContent, r.nextElementSibling?.matches(".fix") ? r.nextElementSibling.querySelectorAll("pre").length + "/" + r.nextElementSibling.querySelectorAll("button").length : ""]),
    main: [...document.querySelectorAll("#page .btn.main")].map(b => b.textContent), text: document.querySelector("#page").innerText}));
  const rank = f.rows.map(r => ["Missing", "Not checked"].includes(r[1]) ? 0 : r[1] === "Optional" ? 1 : 2);
  ok("an empty data folder opens on Set up, which lists the doctor's eight checks by name, what is needed and missing first and what is ready last", f.h1 === "Set up Quarterdeck" && f.title === "Set up \u00b7 Quarterdeck" && f.rows.length === 8 && rank.every((r, i) => !i || r >= rank[i - 1]), JSON.stringify(f.rows));
  const by = Object.fromEntries(f.rows.map(r => [r[0], r]));
  ok("  from the stand-ins on PATH: Claude Code and its sign-in are Ready, GitHub sign-in has its command, and a command has one box and one Copy button", by["Claude Code"]?.[1] === "Ready" && by["Claude Code sign-in"]?.[1] === "Ready" && by["GitHub sign-in"]?.[2] === "1/1" && f.rows.every(r => !r[2] || r[2] === "1/1" && r[1] !== "Ready"), JSON.stringify(f.rows));
  ok("  at most one main button, and no em or en dash", f.main.length <= 1 && !/[\u2013\u2014]/.test(f.text), JSON.stringify(f.main));
  await shot("setup");
  await page.click('[data-do="copy|f-gh_auth"]'); await sleep(200);
  ok("  Copy writes exactly that one command, and says so", await page.evaluate(() => window.__copied.length === 1 && window.__copied[0] === "gh auth login") && /^Copied\. Paste it in a terminal\./.test(await text("#msg")), await text("#msg"));
  await page.evaluate(() => { window.__refuse = true; }); await page.click('[data-do="copy|f-gh_auth"]'); await sleep(200);
  ok("  if the browser refuses, the command is selected and the page says which keys copy it", await page.evaluate(() => String(getSelection()).trim() === "gh auth login") && /^Selected\. Press /.test(await text("#msg")), await text("#msg"));
  await page.setViewportSize({width: 390, height: 844}); await sleep(300);
  ok("  at 390px wide nothing scrolls sideways", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#page").scrollWidth <= innerWidth)); await shot("setup-phone");
  await page.setViewportSize({width: 1280, height: 900});

  // ---- Skip ----
  await page.click('[data-do="begin|live"]'); await page.waitForFunction(() => document.querySelector("#page h1").textContent === "Live"); await page.reload(); await page.waitForSelector("#shell:not([hidden]) h1"); await sleep(400);
  ok("Skip this opens Live, and it stays skipped after a reload", await text("#page h1") === "Live", await text("#page"));

  // ---- the first project: look first, add on a second click ----
  await page.evaluate(() => { location.hash = "settings"; }); await page.waitForSelector("#s-path");
  const look = async p => { await page.fill("#s-path", p); await page.click('[data-do="look"]'); await page.waitForFunction(() => document.querySelector('[data-do="look"]:not([disabled]), #page .note')); await sleep(250); return text("#msg"); };
  const H = process.env.QD_HOME_DIR, said = [];
  for (const [what, p, re] of [["nothing typed", "   ", /^Write the folder first\./], ["a folder that is not there", "~/projects/not-there/", /nothing at that path/], ["a file", `${H}/projects/sample-react/package.json`, /is a file, not a folder/], ["a hidden folder", `${H}/.hidden-proj`, /hidden folder/],
    ["a folder outside the allowed places", process.env.QD_OUTSIDE, /outside the places/], ["the home folder", "~", /whole folder of projects/]]) { const m = await look(p); if (!re.test(m) || await page.locator('[data-do="attach"]').count()) said.push(what + ": " + m); }
  ok("a folder that cannot be added is refused in one plain line, and nothing is offered", !said.length, said.join(" | "));
  await look("~/projects/sample-react"); const note = await text("#page .note");
  ok("Look at the folder shows the name, what was found and the check command, and says the folder is not changed; nothing is written yet", /^It would be added as sample-react/.test(note) && /React/.test(note) && /npm test/.test(note) && /Nothing in the folder is changed\./.test(note) && !writes.length, note); await shot("add-project");
  await page.locator('[data-do="attach"]').dblclick(); await page.waitForFunction(() => location.hash === "#project/sample-react"); await sleep(500);
  ok("Add this project writes once, even on a double click, and opens the project's page", writes.length === 1 && await text("#page h1") === "sample-react", writes.length + " " + await text("#page h1"));
  await page.evaluate(() => { location.hash = "settings"; }); await page.waitForSelector("#s-path"); await look("~/projects/sample-react");
  ok("  the same folder again is not added twice: it offers to open the project", /^This folder is already the project sample-react/.test(await text("#page .note")) && !(await page.locator('[data-do="attach"]').count()), await text("#page .note"));
  ok("no console error, no page error and no failed request in all of this", !problems.length, problems.join(" | "));
} catch (e) {
  bad++; console.log("FAIL the page test crashed | " + String(e && e.stack || e).split("\n").slice(0, 4).join(" / "));
}
await browser.close(); process.exit(bad ? 1 : 0);
