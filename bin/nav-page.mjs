// nav-page.mjs: the browser half of bin/selftest-nav.sh. It drives the real dashboard that suite started (QD_LINK and QD_LINK2 are its one-time pairing links, QD_SHOTS
// is where the pictures go) in headless Chromium and prints one line per check: "ok ...", "FAIL ..." or "skip ...". Nothing here goes to the internet, and nothing real
// is touched.
//   node bin/nav-page.mjs probe     exit 0 when a browser can start here, 3 when none can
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

const LINK = process.env.QD_LINK, BASE = new URL(LINK).origin + "/", NONCE = LINK.split("#pair=")[1];
let bad = 0;
const ok = (label, cond, extra) => { if (cond) console.log("ok " + label); else { bad++; console.log("FAIL " + label + (extra !== undefined ? " | " + String(extra).slice(0, 400) : "")); } };
const problems = [];
const open = async () => {
  const p = await (await browser.newContext({viewport: {width: 1280, height: 900}})).newPage(); p.setDefaultTimeout(10000);
  p.on("console", m => { if (m.type() === "error" && !/status of 401/.test(m.text())) problems.push(m.text()); }); p.on("pageerror", e => problems.push(e.message));
  p.on("requestfailed", r => { const why = (r.failure() || {}).errorText || ""; if (!/ERR_ABORTED/.test(why)) problems.push(r.url() + " " + why); });
  p.on("response", r => { if (r.status() >= 400 && r.status() !== 401) problems.push(r.url() + " " + r.status()); });
  return p;
};
let page = await open();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = name => page.screenshot({path: path.join(process.env.QD_SHOTS, name + ".png")}).catch(() => null);      // a picture is a bonus
const ready = () => page.waitForSelector("#shell:not([hidden]) #page h1", {timeout: 30000});
const snap = () => page.evaluate(() => ({hash: location.hash, len: history.length, h1: document.querySelector("#page h1").textContent.trim(), title: document.title, here: [...document.querySelectorAll("#nav [aria-current]")].map(a => a.textContent.trim())}));
const entries = async () => { const c = await page.context().newCDPSession(page), h = await c.send("Page.getNavigationHistory"); await c.detach(); return h.entries.map(e => e.url); };
const go = async h => { await page.locator(`#nav a[href="${h}"], #page a[href="${h}"]`).first().click(); await sleep(300); return snap(); };
const back = async () => { await page.goBack().catch(() => null); await sleep(300); return snap(); };

try {
  // ---- pairing: the one-time link opens the page, and its code is gone at once from the address, the history and what the page stores ----
  await page.goto("about:blank"); await page.goto(LINK); await ready(); await sleep(300);
  let s = await snap();
  const left = await page.evaluate(() => JSON.stringify([history.state, Object.entries(localStorage), Object.entries(sessionStorage), document.documentElement.outerHTML]));
  ok("the one-time link opens Live, and its code is not left in the address, the browser's history, the page or what the page stores", s.h1 === "Live" && !page.url().includes("pair") && !(await entries()).some(u => u.includes("pair=")) && !left.includes(NONCE.slice(0, 12)), page.url() + " " + left.slice(0, 200));
  await shot("01-live");

  // ---- one history entry a page; Back, Forward and a reload work; the menu and the tab's title say where you are ----
  const base = s.len, seen = [s];
  for (const h of ["#history", "#settings", "#projects", "#project/alpha-app"]) seen.push(await go(h));
  ok("a click opens the page, adds one history entry, and the address, the heading, the tab's title and the marked menu item agree", seen.every((x, i) => x.len === base + i && (!i || x.title.includes(x.h1) && (i === 4 || x.here.length === 1 && x.here[0].startsWith(x.h1)))) && seen[4].h1 === "alpha-app", JSON.stringify(seen));
  const was = []; for (let i = 0; i < 4; i++) was.push(await back());
  ok("Back four times shows the same pages in the opposite order and adds no entry", was.every((x, i) => x.h1 === seen[3 - i].h1 && x.len === base + 4), JSON.stringify(was));
  await page.goForward(); await sleep(300); s = await snap(); await page.reload(); await ready(); await sleep(300); const re = await snap();
  ok("Forward goes on, and a reload opens the same page with no new entry", s.h1 === "History" && re.h1 === "History" && re.hash === "#history" && re.len === s.len, JSON.stringify([s, re]));

  // ---- a job: its address opens it, and Escape goes back to where it is listed ----
  await page.goto("about:blank"); await page.goto(BASE + "#job/cyc-alpha-app-7-1"); await ready(); await page.waitForFunction(() => /Reset button/.test(document.querySelector("#page").textContent), null, {timeout: 10000}).catch(() => null);
  ok("a pasted address opens the job it names", /Add a Reset button/.test(await page.textContent("#page")) && await page.evaluate(() => route()[0] === "job"), await page.textContent("#page h1"));
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press("Escape"); await sleep(400); s = await snap();
  ok("  Escape goes back to the list it is on", /^#(live|history)/.test(s.hash) && s.h1 !== "Review", JSON.stringify(s));

  // ---- an address from before the page was replaced, one that names nothing, and a hostile one ----
  const odd = [];
  for (const h of ["#/home/overview", "#/projects/missions?project=alpha-app", "#nonsense", "#__proto__", "#constructor/x", "#project/nope", "#job/..%2F..%2Fetc%2Fpasswd", "#project/%E0%A4%A", "#" + "live/".repeat(400),
    "#project/<script>window.__pwn=1</script>", "#project/%3Cimg%20src%3Dx%20onerror%3Dwindow.__pwn%3D1%3E", "#job/%3Cimg%20src%3Dx%20onerror%3Dwindow.__pwn%3D1%3E", "#history/0/%3Cimg%20src%3Dx%20onerror%3Dwindow.__pwn%3D1%3E", "#new/%22%3E%3Cimg%20src%3Dx%20onerror%3Dwindow.__pwn%3D1%3E"]) {
    await page.goto("about:blank"); await page.goto(BASE + h); const drew = await ready().then(() => true, () => false); await sleep(250);
    const r = await page.evaluate(() => ({h1: document.querySelector("#page h1")?.textContent, pwn: window.__pwn, made: document.querySelectorAll("#shell script, #shell img").length}));
    if (!drew || r.pwn !== undefined || r.made || (/^#(\/|nonsense|__|con)/.test(h) && r.h1 !== "Live")) odd.push(h.slice(0, 50) + " " + JSON.stringify(r));
  }
  const not = problems.filter(x => /\/api\/job\?| 404| 400|status of 40[04]/.test(x)); problems.splice(0, problems.length, ...problems.filter(x => !not.includes(x)));      // a job that does not exist is asked for, and refused
  ok("an old or unknown address opens Live, one that names nothing says so, and a hostile one runs nothing and puts nothing on the page", !odd.length, odd.join(" "));

  // ---- the page refreshes itself every few seconds without touching the address or the history ----
  await page.goto("about:blank"); await page.goto(BASE + "#history"); await ready(); const p0 = await snap();
  await page.evaluate(() => { const f = window.fetch; window.__polls = 0; window.fetch = (u, ...a) => { if (String(u).includes("/api/team")) window.__polls++; return f(u, ...a); }; });
  await sleep(11000); const p1 = await snap(), polls = await page.evaluate(() => window.__polls);
  ok("ten seconds of refreshing adds no history entry and does not touch the address (at least two refreshes ran)", p1.len === p0.len && p1.hash === p0.hash && polls >= 2, JSON.stringify([p0, p1, polls]));
  ok("the browser's history holds only this page's addresses, and no pairing link", (await entries()).every(u => u === "about:blank" || u.startsWith(BASE) && !u.includes("pair=")), (await entries()).join(" ").slice(0, 300));

  // ---- a tab that asked for a page without a link is sent to that page by the next sign-in, once ----
  page = await open(); await page.goto(BASE + "#history"); await page.waitForSelector("#gate:not([hidden])", {timeout: 15000});
  ok("a tab that is not signed in shows how to open Quarterdeck, and nothing else", await page.evaluate(() => document.querySelector("#shell").hidden && /qtdeck dashboard/.test(document.querySelector("#gate").innerText)));
  await page.goto("about:blank"); await page.goto(process.env.QD_LINK2); await ready(); s = await snap();
  ok("  the link then opens the page that tab had asked for, and the note of it is gone", s.hash === "#history" && s.h1 === "History" && await page.evaluate(() => localStorage.getItem("quarterdeck.return") === null), JSON.stringify(s));

  // ---- a schedule in Settings: what it does and when, and both buttons that matter ask first ----
  await go("#settings"); await page.waitForSelector('[data-do="sched|s1|resume"]', {timeout: 10000});
  const rows = () => page.evaluate(() => [...document.querySelectorAll(".row.act")].map(r => r.innerText.replace(/\s+/g, " ")).sort().reverse()), r0 = await rows();
  ok("Settings lists the schedules, with the project, how often, and whether it is paused", r0.length === 2 && /^Surveyor.*alpha-app\. Every 6 hours, paused\./.test(r0[0]) && /^Panel.*beta-api\. Every day at \d\d:\d\d, next in 1[12] h\./.test(r0[1]), JSON.stringify(r0));
  const ask = async (sel, yes) => { await page.click(sel); const t = await page.evaluate(() => document.querySelector("#ask").open ? document.querySelector("#ask-p").textContent : ""); await (yes ? page.click("#ask-ok") : page.keyboard.press("Escape")); await sleep(900); return t; };
  const t1 = await ask('[data-do="sched|s1|resume"]', false), r1 = await rows(), t2 = await ask('[data-do="sched|s1|resume"]', true), r2 = await rows(), t3 = await ask('[data-do="sched|s2|remove"]', true), r3 = await rows();
  ok("  Resume says it costs money and does nothing on Escape; on yes it runs again; Remove asks too, and takes the row away", /costs money/.test(t1) && /paused/.test(r1[0]) && t2 === t1 && !/paused/.test(r2[0]) && /no longer start by itself/.test(t3) && r3.length === 1, JSON.stringify([t1, r1, r2, t3, r3]));
  await page.click('[data-do="sched|s1|pause"]'); await sleep(900);
  ok("  Pause stops it at once, without a question", /paused/.test((await rows())[0]) && !(await page.evaluate(() => document.querySelector("#ask").open)));
  await page.click('[data-do="sform"]'); await page.selectOption("#t-project", "beta-api"); await sleep(200);
  const jobs = () => page.evaluate(() => [...document.querySelectorAll("#t-what option")].map(o => o.textContent).join()), only = await jobs();
  await page.selectOption("#t-project", "alpha-app"); await sleep(200); const both = await jobs();
  await page.selectOption("#t-what", "surveyor"); await page.selectOption("#t-every", "10m"); await page.selectOption("#t-write", "1"); await shot("02-schedule");
  const t4 = await ask('[data-do="sadd"]', false), r4 = await rows(), t5 = await ask('[data-do="sadd"]', true), r5 = await rows();
  ok("  New schedule offers only what the project may run, says what it costs, and does nothing on Escape; on yes it is in the list and the form is gone", only === "Hold a design panel" && both === "Review each new pull request,Hold a design panel"
    && /Review each new pull request, in alpha-app, every 10 minutes\. Each time costs money/.test(t4) && r4.length === 1 && t5 === t4 && r5.length === 2 && r5.some(r => /^Surveyor.*alpha-app\. Every 10 minutes, next in (9|10) min\. It may write\./.test(r)) && !(await page.$("#t-what")), JSON.stringify([only, both, t4, r4, r5]));
  await shot("02-settings");

  // ---- every page at a desk width, a phone width and a wide screen. The Brain is left out: it needs a graphics card, which a test machine may not have ----
  const off = [];
  for (const width of [1280, 390, 2560]) {
    await page.setViewportSize({width, height: 900});
    for (const at of ["live", "projects", "project", "history", "team", "settings", "new"]) {
      await page.evaluate(a => { location.hash = a === "project" ? (document.querySelector('#nav a[href^="#project/"]') || {hash: "#projects"}).hash : a; }, at); await sleep(500);
      const got = await page.evaluate(async () => {
        await document.fonts.ready;
        return {side: [document.scrollingElement, ...document.querySelectorAll("#shell *")].filter(e => e.scrollWidth > e.clientWidth + 1 && (e === document.scrollingElement || ["auto", "scroll"].includes(getComputedStyle(e).overflowX)) && !e.closest("pre, #nav")).map(e => e.tagName + "." + e.className),
          title: (document.querySelector("#page h1") || {}).textContent || "", family: getComputedStyle(document.body).fontFamily, files: [...document.fonts].map(f => f.family.replace(/"/g, "") + " " + f.status).join(),
          odd: [...new Set([...document.querySelectorAll("#shell *")].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => { const s = getComputedStyle(e); return (s.fontFamily.startsWith("ui-monospace") ? "typed " : "") + parseFloat(s.fontSize) + "px " + s.fontWeight; }).filter(k => !/^((12|14|16|20)px|typed (12|13)px) (400|600|700)$/.test(k)))],
          wide: innerWidth < 1680 ? "" : (() => { const pane = document.querySelector(".detail") || document.querySelector("#page>main"), body = pane.querySelector(":scope>.pad,:scope>.body"), b = getComputedStyle(body), l = parseFloat(b.paddingLeft), r = parseFloat(b.paddingRight), tops = [...body.querySelectorAll(":scope>.sec")].map(e => Math.round(e.getBoundingClientRect().top)), split = document.querySelector("#page.split"), two = pane.matches(".detail") || body.querySelector(":scope>.sec.form");
            return l < 100 ? "the page hugs the left, " + l + "px from it" : split && Math.abs(r - 24) > 1 ? "not against its side pane: " + r + "px from it" : !split && Math.abs(l - r) > 1 ? "not in the middle: " + l + "px and " + r + "px" : getComputedStyle(pane.querySelector(":scope>.top")).paddingLeft !== b.paddingLeft ? "the bar and the page start on different edges" : two && (b.display !== "grid" || tops.length > 1 && tops[0] !== tops[1]) ? "its sections are not side by side" : ""; })()};
      });
      if (got.side.length || !got.title || got.files !== "Geist loaded" || got.odd.length || got.wide || !/^"?Geist"?,/.test(got.family)) off.push(width + " " + at + " " + JSON.stringify(got));
    }
  }
  ok("every page draws in Geist from the one file that ships with it, only in its sizes (12, 14, 16, 20, and 12 or 13 for what is typed) and its weights (400, 600, 700), nothing scrolls sideways at 1280, 390 and 2560 wide, and on the wide one each page sits in the middle of its pane (against its side pane where it has one) with its bar on the same edge, and the sections of Settings and of a job on Live stand side by side", off.length === 0, off.join(" | "));
  // the Brain comes last: without a graphics card it cannot start, and then this says so
  await page.setViewportSize({width: 1280, height: 900}); await page.evaluate(() => { location.hash = "brain"; });
  const drew = await page.waitForSelector(".brain-stats button", {timeout: 15000}).then(() => true, () => false);
  const kept = drew && await page.evaluate(() => Object.fromEntries([".brain-canvas", ".brain-stats", ".brain-legend", "#brain-side"].map(s => [s, !document.querySelector(s).dispatchEvent(new WheelEvent("wheel", {bubbles: true, cancelable: true, ctrlKey: true, deltaY: 5}))])));
  ok("the Brain: a pinch over the picture, its counts or its areas zooms the picture and not the page; over the side panel it is the browser's" + (drew ? "" : " (NOT TRIED: the Brain could not start on this machine)"), !drew || JSON.stringify(Object.values(kept)) === "[true,true,true,false]", JSON.stringify(kept));
  ok("no console error, no page error and no failed request in all of this", !problems.length, problems.join(" | "));
} catch (e) {
  bad++; console.log("FAIL the page test crashed | " + (await page.innerText("#page").catch(() => "")).replace(/\s+/g, " ").slice(0, 160) + " / " + String(e && e.stack || e).split("\n").slice(0, 4).join(" / "));
}
await browser.close(); process.exit(bad ? 1 : 0);
