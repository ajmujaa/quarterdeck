// a11y-check.mjs: an accessibility checker for the dashboard that needs nothing from the internet (axe-core is not vendored).
// It starts its own throwaway dashboard (a temp QUARTERDECK_HOME, a free port, pairing through the one-time link, Demo's made-up data), opens it in
// Playwright's Chromium, and checks every page with the browser's own accessibility tree (CDP) plus the DOM.
//
//   node bin/a11y-check.mjs [--views live,settings] [--quick]
//   --quick  four pages and one theme per screen: what selftest.py runs
//
// Rules: name (every control has an accessible name), ids (unique), headings (one h1, no skipped level), landmarks, aria (valid roles, attributes and references; nothing
// focusable inside aria-hidden), tabindex (none positive), contrast (text at least 4.5:1, large 3:1), font (one family, nothing under 12px), target (40px where a finger
// reaches it), focus (every tab stop shows the ring, and none holds the keyboard), dialogs (open from the keyboard, hold Tab, Esc closes, focus goes back).
// Exit 0 clean, 1 findings, 3 no Playwright or no browser (the JSON says so; the suites treat that as a skip, never a pass).
import {createRequire} from "node:module";
import {spawn, spawnSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import {fileURLToPath} from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), QUICK = process.argv.includes("--quick"), at = process.argv.indexOf("--views");
const VIEWS = at > 0 ? process.argv[at + 1].split(",") : QUICK ? ["live", "project", "job", "settings"] : ["live", "projects", "project", "history", "new", "team", "settings", "setup", "job", "brain"];
const SCREENS = [["dark", {viewport: {width: 1500, height: 900}}], ["light", {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true}],
  ...(QUICK ? [] : [["light", {viewport: {width: 1500, height: 900}}], ["dark", {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true}]])];

function load() {
  const req = createRequire(import.meta.url), tries = [];
  if (process.env.QD_PLAYWRIGHT_PATH) tries.push(createRequire(path.join(process.env.QD_PLAYWRIGHT_PATH, "x.js")));
  tries.push(req);
  for (const r of tries) for (const n of ["playwright", "playwright-core"]) { try { return r(n); } catch (e) { /* next */ } }
  return null;
}
const pw = load();
if (!pw) { console.log(JSON.stringify({skipped: true, why: "playwright is not installed (npm i playwright; npx playwright install chromium)"})); process.exit(3); }
let browser;
try { browser = await pw.chromium.launch({headless: true, ...(process.env.QD_CHROME ? {executablePath: process.env.QD_CHROME} : {})}); }
catch (e) { console.log(JSON.stringify({skipped: true, why: "no browser: " + String(e.message).split("\n")[0]})); process.exit(3); }

// ---- a throwaway dashboard ----
const home = fs.mkdtempSync(path.join(os.tmpdir(), "qd-a11y-"));
const port = await new Promise(r => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
fs.mkdirSync(path.join(home, "config"));
fs.writeFileSync(path.join(home, "config", "addons.json"), JSON.stringify({brain: true, helm: true, social: true}));      // everything on, so everything is checked
const env = {...process.env, QUARTERDECK_HOME: home, QUARTERDECK_DASHBOARD_PORT: String(port)};
const srv = spawn("python3", [path.join(ROOT, "bin", "dashboard.py")], {env, stdio: "ignore"});
const done = async code => { try { await browser.close(); } catch (e) { /* closed */ } srv.kill(); try { fs.rmSync(home, {recursive: true, force: true}); } catch (e) { /* gone */ } process.exit(code); };
for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.status) break; } catch (e) { /* not yet */ } await new Promise(r => setTimeout(r, 250)); }
const newLink = () => spawnSync("python3", [path.join(ROOT, "bin", "dashboard.py"), "link"], {env, encoding: "utf8"}).stdout.trim();

const issues = [];
const add = (rule, where, detail, on) => issues.push({rule, where, detail, on});

// ---- in the page: ids, headings, aria, tabindex, landmarks, contrast, type, touch size ----
function inPage() {
  const out = [], say = (rule, where, detail) => out.push({rule, where, detail});
  const desc = el => el.localName + (el.id ? "#" + el.id : "") + [...el.classList].slice(0, 2).map(c => "." + c).join("") + ` "${(el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30)}"`;
  const dialog = document.querySelector("dialog[open]"), all = [...document.querySelectorAll("body, body *")];
  const shown = el => el.checkVisibility({visibilityProperty: true}) && el.getBoundingClientRect().width > 0 && (!dialog || dialog.contains(el));
  const ids = new Set(); for (const el of document.querySelectorAll("[id]")) { if (ids.has(el.id)) say("ids", desc(el), "duplicate id " + el.id); ids.add(el.id); }
  const hs = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(shown); let prev = 0;
  if (!dialog && hs.filter(h => h.localName === "h1").length !== 1) say("headings", "page", "want exactly one h1: " + hs.filter(h => h.localName === "h1").map(desc).join(" | "));
  for (const h of hs) { const l = +h.localName[1]; if (prev && l > prev + 1) say("headings", desc(h), `h${prev} followed by h${l}`); prev = l; }
  const ROLES = new Set("alert button checkbox combobox dialog group heading img link list listbox listitem log main navigation none note option presentation progressbar region row search separator status switch tab table tablist tabpanel textbox toolbar tooltip".split(" "));
  const ATTRS = new Set("atomic busy checked controls current describedby disabled expanded haspopup hidden invalid keyshortcuts label labelledby level live modal orientation placeholder pressed readonly required roledescription selected valuemax valuemin valuenow valuetext".split(" "));
  const CAN = "a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex='-1'])";
  for (const el of all) {
    const r = el.getAttribute("role"); if (r && !ROLES.has(r)) say("aria", desc(el), "unknown role " + r);
    for (const a of el.attributes) {
      if (!a.name.startsWith("aria-")) continue;
      if (!ATTRS.has(a.name.slice(5))) say("aria", desc(el), "unknown attribute " + a.name);
      if (/^aria-(labelledby|describedby|controls)$/.test(a.name)) for (const id of a.value.split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) say("aria", desc(el), `${a.name} points at #${id}, which is not there`);
    }
    if (el.getAttribute("aria-hidden") === "true" && shown(el) && (el.matches(CAN) || el.querySelector(CAN))) say("aria", desc(el), "focusable content inside aria-hidden");
    if (+el.getAttribute("tabindex") > 0) say("tabindex", desc(el), "positive tabindex");
    if (el.matches("div[data-do],span[data-do],li[data-do]")) say("keyboard", desc(el), "a click action on something the keyboard cannot reach");
    if (el.localName === "img" && !el.hasAttribute("alt") && shown(el)) say("name", desc(el), "img without alt");
  }
  if (!dialog) {
    const mains = all.filter(e => e.matches("main,[role=main]") && shown(e)).length; if (mains !== 1) say("landmarks", "page", mains + " main landmarks (want 1)");
    for (const t of ["nav", "aside"]) { const l = all.filter(e => e.localName === t && shown(e)).map(e => e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || ""); if (l.length > 1 && (l.some(n => !n) || new Set(l).size !== l.length)) say("landmarks", t, "more than one, and they cannot be told apart"); }
  }
  const parse = s => { const m = /rgba?\(([^)]+)\)/.exec(s), p = m ? m[1].split(/[ ,\/]+/).filter(Boolean).map(Number) : null; return p && {c: p.slice(0, 3), a: p[3] ?? 1}; };
  const over = (f, b, a) => f.map((v, i) => v * a + b[i] * (1 - a)), lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const fams = new Map(), finger = matchMedia("(pointer:coarse)").matches; let texts = 0;
  for (const el of all) {
    if (/^(script|style|option|datalist|canvas)$/.test(el.localName) || el.closest("svg") || !shown(el)) continue;
    const cs = getComputedStyle(el), box = el.getBoundingClientRect();
    const floor = el.closest(".brain") ? 24 : 40;                                   // a name in the Brain floats beside the circle it belongs to, and the circle takes the tap too
    if (finger && el.matches("button,select,summary,input:not([type=hidden]),.btn,#nav a,a.row") && box.height < floor - .5) say("target", desc(el), `${Math.round(box.width)}x${Math.round(box.height)} (the floor is ${floor} high)`);
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const size = parseFloat(cs.fontSize), fam = cs.fontFamily.split(",")[0].replace(/["']/g, "");
    if (!/mono/.test(fam) && !fams.has(fam)) fams.set(fam, desc(el));
    if (size < 12) say("font", desc(el), cs.fontSize + " text (the floor is 12px)");
    if (el.closest("[aria-hidden=true],:disabled,[aria-disabled=true]")) continue;
    const layers = []; let clear = true, fade = 1;
    for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p), c = parse(s.backgroundColor); fade *= +s.opacity; if (s.backgroundImage !== "none" && !p.matches("select")) { clear = false; break; } if (c && c.a) layers.push(c); if (c && c.a === 1) break; }
    const fg = parse(cs.color); if (!clear || !fg) continue;                         // text over a picture is not judged here
    let bg = parse(getComputedStyle(document.body).backgroundColor)?.c || [255, 255, 255]; for (const l of layers.reverse()) bg = over(l.c, bg, l.a);
    const a = lum(over(fg.c, bg, fg.a * fade)), b = lum(bg), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), need = size >= 24 || size >= 18.66 && +cs.fontWeight >= 700 ? 3 : 4.5; texts++;
    if (ratio < need) say("contrast", desc(el), `${ratio.toFixed(2)}:1 (needs ${need}) ${cs.color} on rgb(${bg.map(Math.round)})`);
  }
  if (fams.size > 1) say("font", "page", "more than one font: " + [...fams].map(([f, d]) => `${f} (${d})`).join(", "));
  if (!texts) say("contrast", "page", "no text was read, so nothing was checked");
  return out;
}

let pages = 0, stops = 0;
// ---- one screen: every page on it, then the keyboard and the two dialogs ----
async function screen(theme, opts) {
const ctx = await browser.newContext({...opts, colorScheme: theme}), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), on = v => `${v}/${theme}/${opts.viewport.width}`;
await cdp.send("Accessibility.enable"); await cdp.send("DOM.enable");

// the accessibility tree: every control has a name
async function axNames(on) {
  const {nodes} = await cdp.send("Accessibility.getFullAXTree");
  const NEED = new Set(["button", "link", "textbox", "searchbox", "combobox", "checkbox", "switch", "radio", "tab", "menuitem", "slider", "spinbutton", "listbox", "option"]);
  const hits = [];
  for (const n of nodes) {
    if (n.ignored || !n.role || !NEED.has(n.role.value)) continue;
    const props = Object.fromEntries((n.properties || []).map(p => [p.name, p.value && p.value.value]));
    if (props.hidden || props.disabled) continue;
    if ((n.name && n.name.value || "").trim()) continue;
    if (n.role.value === "option" || n.role.value === "listbox") continue;     // options of a closed select
    hits.push(n);
  }
  for (const n of hits.slice(0, 30)) {
    let d = "";
    try { const {node} = await cdp.send("DOM.describeNode", {backendNodeId: n.backendDOMNodeId}); const a = node.attributes || []; const g = k => { const i = a.indexOf(k); return i < 0 ? "" : a[i + 1]; }; d = node.localName + (g("id") ? "#" + g("id") : "") + (g("class") ? "." + g("class").split(" ")[0] : "") + (g("aria-label") ? ` aria-label="${g("aria-label")}"` : ""); } catch (e) { d = "?"; }
    add("name", d, `${n.role.value} with no accessible name`, on);
  }
}

// ---- the keyboard: Tab through the page; every stop shows the ring, and the walk gets to the end ----
const top = () => page.evaluate(() => { document.activeElement?.blur(); document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute("tabindex"); });
async function focusWalk(on) {
  await top(); let first = "", prev = "", same = 0;
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const c = getComputedStyle(a), r = a.getBoundingClientRect(); window.__n ||= new WeakMap(); if (!window.__n.has(a)) window.__n.set(a, Math.random());
      return {key: window.__n.get(a), desc: a.localName + (a.id ? "#" + a.id : "") + ` "${(a.getAttribute("aria-label") || a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30)}"`, ring: a.matches(":focus-visible") && c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2, size: r.width > 1 && r.height > 1}; });
    if (!s || s.key === first) break;
    first ||= s.key; stops++; same = s.key === prev ? same + 1 : 0; prev = s.key;
    if (same > 1) { add("focus", s.desc, "the keyboard is stuck here", on); break; }
    if (!s.ring) add("focus", s.desc, "no visible focus ring", on);
    if (!s.size) add("focus", s.desc, "a tab stop with no size", on);
  }
}

// ---- the two dialogs: the jump box (Cmd or Ctrl and K), and the question asked before anything that spends, stops or removes ----
async function dialog(name, sel, open, on) {
  const inside = () => page.evaluate(s => !!document.activeElement?.closest(s), sel), isOpen = () => page.evaluate(s => document.querySelector(s).open, sel);
  await open(); await page.waitForTimeout(150);
  if (!(await isOpen())) return add("dialogs", name, "did not open from the keyboard", on);
  if (!(await inside())) add("dialogs", name, "focus is not inside it after it opens", on);
  for (const x of await page.evaluate(inPage)) add(x.rule, name + ": " + x.where, x.detail, on);
  await axNames(on);
  const was = await page.evaluate(() => window.__opener?.isConnected && window.__opener);
  await page.evaluate(() => { document.querySelector("#page")._h = document.querySelector("#nav")._h = ""; draw(); });      // news arrives while the question is open: the button behind it must still be there afterwards
  for (let i = 0; i < 8; i++) { await page.keyboard.press("Tab"); if (await page.evaluate(s => { const a = document.activeElement; return a && a !== document.body && !a.closest(s); }, sel)) { add("dialogs", name, "Tab reaches the page behind it", on); break; } }
  const hash = await page.evaluate(() => { document.activeElement?.blur(); return location.hash; });      // Tab can leave a dialog for the browser's own buttons: Escape must still close it, and do nothing else
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  if (hash !== await page.evaluate(() => location.hash)) add("dialogs", name, "Esc also leaves the page behind it", on);
  if (await isOpen()) add("dialogs", name, "Esc does not close it", on);
  else if (was && !(await page.evaluate(() => { const which = e => e.dataset.do || e.getAttribute("href"); return !!which(window.__opener) && which(document.activeElement) === which(window.__opener); })))      // the same control: a later redraw may have made a new copy of it
    add("dialogs", name, "focus does not go back to what opened it, but to " + await page.evaluate(() => document.activeElement.localName), on);
}
async function dialogs(on) {
  const mac = await page.evaluate(() => MOD === "\u2318");
  await page.evaluate(() => { location.hash = "projects"; }); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__opener = document.querySelector("#nav a"); window.__opener.focus(); });
  await dialog("jump", "#jump", () => page.keyboard.press(mac ? "Meta+k" : "Control+k"), on);
  const asks = '[data-do^="hide|"],[data-do^="stop|"],[data-do^="build|"],[data-do^="discard|"],[data-do^="throw|"],[data-do^="openpr|"],[data-do$="|remove"]';
  for (const h of await page.evaluate(() => [...J.jobs.flatMap(j => [to("live", "j:" + j.id), to("job", j.id)]), ...D.projects.map(p => to("project", p.name)), "#settings", "#new"])) {
    await page.evaluate(h => { location.hash = h; }, h); await page.waitForTimeout(400);
    if (await page.evaluate(s => { const b = [...document.querySelectorAll(s)].find(b => b.checkVisibility() && !b.disabled); window.__opener = b; b?.focus(); return !!b; }, asks)) return dialog("the question before a write", "#ask", () => page.keyboard.press("Enter"), on);
  }
  add("dialogs", "the question before a write", "no button that asks first was found on any page, so it was not checked", on);
}

// ---- the pages ----
const link = newLink(); if (!link.startsWith("http")) return add("page", "start", "no pairing link", on("start"));
await page.goto(link);
if (!(await page.waitForSelector("#shell:not([hidden]) h1", {timeout: 20000}).then(() => true, () => false))) return add("page", "start", "the page did not open", on("start"));
await page.evaluate(async () => { await post("/api/demo", {on: true}); await again(); });
for (const v of VIEWS) {
  const hash = await page.evaluate(v => v === "project" ? to("project", D.projects[0].name) : v === "job" ? to("job", J.jobs.find(j => j.group === "needs").id) : "#" + v, v);
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.waitForFunction(() => !/Reading (it|them)|Checking this computer/.test(document.querySelector("#page").textContent), null, {timeout: 8000}).catch(() => null); await page.waitForTimeout(v === "brain" ? 1500 : 250);
  for (const x of await page.evaluate(inPage)) add(x.rule, x.where, x.detail, on(v));
  await axNames(on(v)); if (!opts.isMobile) await focusWalk(on(v)); pages++;
}
if (!opts.isMobile) await dialogs(on("dialogs"));
await ctx.close();
}
await Promise.all(SCREENS.map(([theme, opts]) => screen(theme, opts).catch(e => add("page", "crash", String(e.message).split("\n")[0], theme + "/" + opts.viewport.width))));

const by = {};
for (const i of issues) (by[`${i.rule} | ${i.where} | ${i.detail}`] ||= new Set()).add(i.on);
for (const [k, v] of Object.entries(by)) console.log(`${k}   [${[...v].slice(0, 4).join(", ")}${v.size > 4 ? ", +" + (v.size - 4) : ""}]`);
console.log(JSON.stringify({pages, tabStops: stops, issues: issues.length}));
await done(issues.length ? 1 : 0);
