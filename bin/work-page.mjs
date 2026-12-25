// work-page.mjs: the browser half of bin/selftest-workpage.sh. It drives the dashboard that suite started and prints "ok ..." or "FAIL ..." for each check.
// Nothing here goes to the internet, and nothing real is touched: gh is a stand-in and there is no model.
//   node bin/work-page.mjs probe     exit 0 when a browser can start here, 3 when none can
import {createRequire} from "node:module";
import fs from "node:fs";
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

const T = process.env.QD_T, SHOTS = process.env.QD_SHOTS, LINK = process.env.QD_LINK;
let bad = 0;
const ok = (label, cond, extra) => { if (cond) console.log("ok " + label); else { bad++; console.log("FAIL " + label + (extra !== undefined ? " | " + String(extra).slice(0, 400) : "")); } };
const ctx = await browser.newContext({viewport: {width: 1280, height: 1000}});
const page = await ctx.newPage(), errors = [], posts = [];
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", e => errors.push(String(e.message)));
await page.route("**/api/{cycle,ticket}/{start,answer,continue}", async r => {          // recorded and answered here: the server's side of each is tested without a browser
  posts.push({url: new URL(r.request().url()).pathname, body: r.request().postDataJSON()}); await r.fulfill({json: {id: "cyc-x"}}); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const text = async sel => (await page.locator(sel).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const here = async (sel, ms = 20000) => { try { await page.waitForSelector(sel, {state: "visible", timeout: ms}); return true; } catch (e) { return false; } };
const shot = name => page.screenshot({path: path.join(SHOTS, name + ".png"), fullPage: true}).catch(() => {});
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("#view sl-button")].every(b => b.getBoundingClientRect().height < 56));
const button = (scope, label) => page.locator(scope + " sl-button", {hasText: label}).first();
const last = p => posts.filter(x => x.url === p).at(-1)?.body;
try {
  await page.goto(LINK);
  ok("the dashboard opens on the Work page", await here(".wk-ask") && (await text("#ptitle")) === "Work" && /#\/work\/work/.test(page.url()), page.url());
  const need = await text('.wk-sec[aria-label="Needs you"]');
  ok("what needs you is listed with its question and its limit", /The Shipwright asks you/.test(need) && /Reached your limit at \$15\.20/.test(need), need);
  ok("a script in a question is shown as text and does not run", /<script>/.test(need) && !(await page.evaluate(() => window.hacked)));
  await sleep(400); await shot("1-work");

  await button("#wk-cyc-shop-t91-1", "Send").click(); await sleep(200);
  ok("an empty answer is not sent", !last("/api/cycle/answer"));
  await page.locator("#wk-answer-cyc-shop-t91-1 textarea").fill("Blue");
  await sleep(3500);                                                                     // a poll goes by while the owner is typing
  ok("a poll does not take away what is being typed", await page.locator("#wk-answer-cyc-shop-t91-1 textarea").inputValue() === "Blue");
  await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await sleep(400);
  ok("Tab and Enter send the answer", JSON.stringify(last("/api/cycle/answer")) === JSON.stringify({id: "cyc-shop-t91-1", answer: "Blue", confirm: true}), JSON.stringify(posts));
  const plan = await text("#wk-cyc-shop-t93-1");
  ok("a plan is shown step by step, as text, before anything is built", /Check the plan/.test(plan) && /Step <i>one<\/i>/.test(plan) && !/Add the button/.test(plan) && await page.locator("#wk-cyc-shop-t93-1 .wk-list li").count() === 1, plan);
  await page.locator("#wk-cyc-shop-t93-1 .wk-step summary").click(); await sleep(3500);
  ok("  a step opens to say how, and a poll leaves it open", /Add the button/.test(await text("#wk-cyc-shop-t93-1 .wk-step p")) && await page.locator("#wk-cyc-shop-t93-1 .wk-step p").isVisible());
  await button("#wk-cyc-shop-t93-1", "Build it").click(); await sleep(400);
  ok("  Build it needs no words", last("/api/cycle/answer")?.id === "cyc-shop-t93-1" && last("/api/cycle/answer")?.answer === "Yes, build this plan.", JSON.stringify(posts));
  await button("#wk-cyc-shop-t92-1", "Raise limit").click(); await sleep(400);
  ok("a job at its limit goes on with a higher one", last("/api/cycle/continue")?.limit === "20", JSON.stringify(posts));

  ok("Draft it waits for words", await page.locator("#wk-go").evaluate(b => b.disabled));
  await page.locator("#wk-request textarea").fill("add a reset button");
  await page.locator("#wk-go").click();
  ok("the request comes back as one card with a Start work button", await here(".wk-draft", 60000));
  await sleep(500);
  const d = await text(".wk-draft");
  ok("  it says what is built, the limit, that nothing is pushed, and what comes after it", /Add a reset button/.test(d) && /Stops at \$15\.00/.test(d) && /Nothing is pushed or merged/.test(d) && /1 more ticket/.test(d), d);
  ok("  markup in it is text", /<b>bold<\/b>/.test(d));
  await shot("2-draft");
  await page.locator(".wk-draft sl-textarea textarea").fill("Press Reset: it shows 0\n\nPress it twice: still 0");
  await page.evaluate(() => { const b = [...document.querySelectorAll(".wk-draft sl-button")].find(x => /Start work/.test(x.textContent)); b.click(); b.click(); }); await sleep(600);
  const st = posts.filter(x => x.url === "/api/ticket/start");
  ok("  a double click starts it once, with the checks as they were edited", st.length === 1 && JSON.stringify(st[0].body.checks) === '["Press Reset: it shows 0","Press it twice: still 0"]' && st[0].body.confirm === true, JSON.stringify(st));

  await button("#wk-cyc-hub-t1-1", "Review").click();
  ok("Review opens the job on its own address", await here("#wk-job .wk-diff") && /#\/work\/job\/cyc-hub-t1-1/.test(page.url()), page.url());
  await sleep(400);
  const job = await text("#wk-job");
  ok("  with the checks before and after, the finding and the change", /npm test failed \(exit 1\) passed/.test(job) && /A <i>name<\/i>/.test(job) && /onerror=window\.hacked/.test(job), job);
  ok("  all of it as text", !(await page.evaluate(() => window.hacked)));
  await shot("6-decide");
  await page.reload(); ok("  a reload stays on it", await here("#wk-job .wk-diff"));
  await page.setViewportSize({width: 390, height: 844}); await sleep(400); ok("  it fits at 390 pixels", await fits()); await shot("7-decide-phone"); await page.setViewportSize({width: 1280, height: 1000});
  await button("#wk-job", "Open as pull request").click(); await here("#confirm-dlg[open]"); await sleep(300); await page.locator("#confirm-yes").click();
  ok("Open as pull request pushes the branch and shows Merge", await here('#wk-job sl-button:has-text("Merge into main")'), await text("#wk-job"));
  const calls = () => fs.readFileSync(path.join(process.env.QD_T, "gh-calls"), "utf8");
  ok("  once, into the default branch, with nothing merged", calls().match(/^pr create/gm).length === 1 && /pr create -R demo\/hub --base main --head ticket\/1-x/.test(calls()) && !/pr merge/.test(calls()));
  await button("#wk-job", "Merge into").click(); await here("#confirm-dlg[open]"); await sleep(300); await page.locator("#confirm-yes").click(); await here(".wk-ask #wk-request");
  ok("Merge is pinned to the commit that was shown", /pr merge 7 -R demo\/hub .*--match-head-commit [0-9a-f]{40}/.test(calls()), calls());

  const rail = () => page.locator("#dock-links .rail-btn span:not(.dotn)").allInnerTexts();
  ok("the menu holds four things", JSON.stringify(await rail()) === '["Work","History","Settings","More tools"]', JSON.stringify(await rail()));
  await page.locator("#dock-links .rail-btn", {hasText: "History"}).click(); await here(".wk-next");
  const hist = await text("#view");
  ok("History lists what is over, how it ended and what it cost", /Discarded · hub · \$1\.50/.test(hist) && /Merged · hub/.test(hist) && !/Job number 91/.test(hist), hist); await shot("9-history");
  await button("#view", "Open").click(); await here("#wk-job"); await button("#wk-job", "Back").click();
  ok("  a job opened from it goes back to it", await here(".wk-next") && /#\/history\/history/.test(page.url()), page.url());
  await page.locator("#dock-links .rail-btn", {hasText: "Settings"}).click(); await here(".set-card");
  const heads = () => page.locator("#view > .set-card > h2, #view .set-card > h2").evaluateAll(hs => hs.filter(h => h.checkVisibility()).map(h => h.textContent));
  ok("Settings is short, with the rest one click away", JSON.stringify(await heads()) === '["Projects","Spend limits","Connections","Add-ons"]', JSON.stringify(await heads())); await shot("10-settings");
  await page.locator("#view .wk-more summary").click(); ok("  and that click shows it", (await heads()).includes("Appearance") && (await heads()).includes("This version"));
  await page.locator("#dock-links .rail-btn", {hasText: "More tools"}).click(); await here("#more[open]"); await sleep(400);
  ok("More tools holds every other place", /Home.*Projects.*Agents.*Connections.*Library/.test(await text("#more-links")), await text("#more-links")); await shot("11-more");
  await page.locator("#more-links button", {hasText: "Agents"}).click(); await sleep(500);
  ok("  and opens it", /#\/agents\//.test(page.url()) && await page.locator('#dock-links .rail-btn.on', {hasText: "More tools"}).count() === 1, page.url());

  await page.evaluate(() => { location.hash = "#/work/inbox"; }); await sleep(500);
  ok("an address from before still opens its page", /#\/projects\/inbox/.test(page.url()), page.url());
  await page.goBack(); await sleep(400); ok("  and Back leaves it", /#\/agents\//.test(page.url()), page.url()); await page.evaluate(() => go("work")); await here(".wk-ask");
  await page.setViewportSize({width: 390, height: 844}); await sleep(500);
  ok("at 390 pixels nothing sticks out and no button wraps", await fits()); await shot("3-phone");
  await page.setViewportSize({width: 1280, height: 1000});
  await page.evaluate(() => document.activeElement.blur());
  await page.route("**/api/state", async r => { const a = await r.fetch(); await sleep(1200); await r.fulfill({response: a}); }, {times: 1});       // a poll with the real state is still on its way when Demo is switched on
  await page.evaluate(() => { tick(); }); await sleep(200); await page.evaluate(() => post("/api/demo", {on: true}).then(() => tick()));
  ok("real jobs leave the screen the moment Demo mode is on", !/Job number/.test(await text("#view")), await text("#view"));
  await here(".wk-ask"); await page.waitForFunction(() => /last-used currency/.test(document.querySelector("#view").innerText), null, {timeout: 9000}).catch(() => {});
  ok("  and its own invented jobs are shown", /Remember the last-used currency/.test(await text("#view")) && !/Job number/.test(await text("#view")), await text("#view")); await shot("4-demo");
  await button(".wk-job:has-text('recipe card')", "Review").click();
  ok("  and the Decide view of one", await here("#wk-job .wk-diff") && /print\.css/.test(await text("#wk-job"))); await sleep(300); await shot("8-demo-decide");
  await page.locator("#dock-links .rail-btn", {hasText: "History"}).click(); ok("  and its own history", await here(".wk-next") && /Sort places by distance/.test(await text("#view")));
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; }); await sleep(200); await shot("5-light");
  // ---- the built-in add-ons: this data folder is new, so they are off
  await page.evaluate(() => post("/api/demo", {on: false})); await page.reload(); await here(".wk-ask"); await sleep(500);
  const extra = () => page.evaluate(() => performance.getEntriesByType("resource").map(r => r.name.split("/assets/")[1]).filter(n => /^(helm|dock|turns|convo|suggest|brain|brainlists|rhythm-ui|attention|feeds)\.js$/.test(n)));
  ok("in a new data folder Brain and Helm are off: no script, no panel, no menu entry", (await extra()).length === 0 && !(await page.locator("#helm").isVisible()) && !/Brain/.test(await page.evaluate(() => { renderMore(); return document.querySelector("#more-links").textContent; })), JSON.stringify(await extra()));
  await page.evaluate(() => { location.hash = "#/brain/map"; }); ok("  an old Brain address says it is off", await here("#view .empty, #view h2") && /The Brain is off/.test(await text("#view")), await text("#view"));
  await page.evaluate(() => go("settings")); await here("#view sl-switch");
  await Promise.all([page.waitForEvent("load"), page.locator("#view .wk-next", {hasText: "Helm"}).locator("sl-switch").click()]);
  ok("a switch in Settings turns Helm on, and only Helm", await here("#helm") && (await extra()).includes("dock.js") && !(await extra()).includes("brainlists.js"), JSON.stringify(await extra())); await sleep(500); await shot("12-addons");
  ok("no error in the console", errors.length === 0, errors.join(" | "));
} catch (e) { bad++; console.log("FAIL the page test stopped: " + String(e.message).split("\n")[0]); }
await browser.close(); process.exit(bad ? 1 : 0);
