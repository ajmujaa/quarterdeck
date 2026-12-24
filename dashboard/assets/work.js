// The Work page: say what you want, answer what is asked, watch what runs. Served only when QUARTERDECK_UI=simple (config/quarterdeck.env).
// It uses the page's own helpers (btn, card, act, post) and reads one address, GET /api/jobs, which gives the same rows as `qtdeck work`.
// Everything a model wrote goes through esc(): it is shown as text, never as markup. Every write is one click that posts confirm:true.
"use strict";
{
const W = {data: null, at: 0, loading: false, error: "", project: "", request: "", asked: "", draftError: "", checks: {}, size: {}, answer: {}, limit: {}};
const money = v => "$" + Number(v || 0).toFixed(2);
const on = () => W.data.projects.filter(p => p.on);
const typing = () => !!document.activeElement?.matches("#view :is(input, textarea, sl-input, sl-textarea, sl-select)");
const dkey = d => d.project + "/" + d.id;
const checksOf = d => W.checks[dkey(d)] ?? d.tickets[0].acceptance.join("\n");
const sizeOf = d => W.size[dkey(d)] || (d.tickets.length === 1 || !(W.data.projects.find(p => p.name === d.project) || {}).full ? "quick" : "standard");
const demo = () => !!(S && S.demo && S.demo.on);
const redraw = () => { if(view === "work") render(); };

async function load(force){
  if(W.loading || (!force && Date.now() - W.at < 2500)) return;
  const world = demo();
  W.loading = true; W.at = Date.now();
  try{
    const r = await fetch("/api/jobs");
    if(r.status === 401) return showUnpaired();
    const j = await r.json();
    if(world !== demo()){ W.at = 0; return; }                   // Demo was switched while this was read: it belongs to the other world
    if(!r.ok) throw new Error(j.error || "the list could not be read");
    if(W.asked && !j.drafting.includes(W.asked)){              // the draft this page asked for has ended: say how, once
      const p = W.asked, fresh = j.drafts.filter(d => d.project === p && !W.before.includes(d.id));
      W.asked = "";
      if(fresh.length){ W.request = ""; announce("The draft is ready. Nothing has started."); focusSoon("#wk-draft-" + CSS.escape(p) + "-" + fresh[0].id + " h2"); }
      else W.draftError = j.draft_errors[p] || "No draft came back. Try again with a little more detail.";
    }
    const changed = JSON.stringify(j) !== JSON.stringify(W.data) || W.error;
    W.data = j; W.error = "";
    if(changed && !typing()) redraw();
  }catch(e){ W.error = String(e.message || e); if(!W.data) redraw(); }
  finally{ W.loading = false; }
}
const after = async () => { await tick(); await load(true); redraw(); };

// ---- what you want ----
function askCard(){
  const ps = on(), d = W.data, busy = W.asked || d.drafting[0];
  if(!d.projects.length) return emptyState({title: "Add your first project", body: "Quarterdeck works in a folder that is a git repository. Nothing in it changes when you add it.", label: "Add a project", click: act("openAttach")});
  if(!ps.length) return card("Allow work in a project", `<p>No project allows it yet. When you switch it on, jobs can build on a new local branch there and spend money, only when you start one.</p>
    <div class="btns">${d.projects.slice(0, 5).map(p => btn(esc(p.name), {click: act("wkSetUp", p.name)})).join("")}</div>`);
  if(!ps.some(p => p.name === W.project)) W.project = (ps.find(p => p.name === keptSel) || ps[0]).name;
  const spent = d.budget == null ? `${money(d.spent)} today` : `${money(d.spent)} of ${money(d.budget)} today`;
  return card(null, `${slTextarea({id: "wk-request", label: "What do you want built?", rows: 2, value: W.request, placeholder: "For example: add a reset button to the counter", attrs: `maxlength="${d.request_limit}" ${actOn("input", "wkRequest", T.value)} ${busy ? "disabled" : ""}`})}
    ${W.draftError ? `<p class="wk-err" role="alert">${esc(W.draftError)}</p>` : ""}
    <div class="wk-row">${ps.length > 1 ? slSelect({id: "wk-project", label: "Project", value: W.project, options: ps.map(p => [p.name, p.name]), change: actOn("change", "wkProject", T.sel), cls: "nolabel"}) : `<span class="sub">In ${esc(W.project)}</span>`}
      ${btn(busy ? "Drafting…" : "Draft it", {variant: "primary", click: act("wkDraft"), disabled: busy || !W.request.trim(), attrs: 'id="wk-go"'})}
      <span class="sub wk-spent">${esc(spent)}</span></div>
    ${busy ? `<p class="sub"><sl-spinner></sl-spinner> The planner is reading ${esc(busy)}. This takes about a minute and costs a few cents.</p>` : `<p class="sub">A draft costs a few cents. Nothing is built until you press Start work.</p>`}`, {label: "New work", cls: "wk-ask"});
}
// ---- the one card between a draft and money ----
function draftCard(d){
  const t = d.tickets[0], more = d.tickets.slice(1), e = d.estimate, full = (W.data.projects.find(p => p.name === d.project) || {}).full, k = dkey(d), size = sizeOf(d);
  const past = e.basis === "own" ? (e.runs > 1 ? ` Jobs here have cost ${money(e.min)} to ${money(e.max)}.` : ` The one job finished here cost ${money(e.max)}.`) : " The first measured job cost about $7.";
  return card(null, `<h2 class="wk-t" tabindex="-1">${esc(t.title)}</h2><p class="wk-body">${esc(t.body)}</p>
    ${slTextarea({id: "wk-checks-" + d.project + "-" + d.id, label: "Done when (one check per line, change them as you like)", rows: Math.min(8, t.acceptance.length + 1), value: checksOf(d), attrs: actOn("input", "wkChecks", k, T.value)})}
    ${more.length ? `<details class="wk-more"><summary>${more.length} more ${plural(more.length, "ticket")} after this one</summary><ol>${more.map(x => `<li>${esc(x.title)}</li>`).join("")}</ol></details>` : ""}
    ${full ? slSelect({id: "wk-size-" + d.project + "-" + d.id, label: "Size", value: size, options: [["quick", "Quick: build and review"], ["standard", "Standard: requirements, a plan, build and review"]], change: actOn("change", "wkSize", k, T.sel)}) : ""}
    <p class="sub">${esc(`Stops at ${money(e.ceiling)}.` + past)} It builds on a new local branch. Nothing is pushed or merged.</p>
    <div class="btns">${btn("Start work", {variant: "primary", click: act("wkStart", d.project, d.id), attrs: `id="wk-start-${esc(d.project)}-${esc(d.id)}"`})}${btn("Discard", {click: act("wkDiscard", d.project, d.id)})}</div>`,
    {kicker: d.project + " · ready to start", cls: "wk-draft", attrs: `id="wk-draft-${esc(d.project)}-${esc(d.id)}"`, label: "Draft: " + t.title});
}
// ---- one job ----
function jobCard(j){
  const running = j.group === "progress", asks = j.actions.includes("answer"), id = j.id, a = [];
  if(running) a.push(btn("Stop", {click: act("wkStop", id)}));
  if(asks) a.push(btn("Send and continue", {variant: "primary", click: act("wkAnswer", id)}));
  if(j.status === "awaiting-review") a.push(j.pr ? btn("Open the pull request", {variant: "primary", href: j.pr}) : btn("Review", {variant: "primary", click: act("openMissionPage", "cycle:" + id)}));
  if(j.actions.includes("continue")) a.push(btn(j.status === "stopped-ceiling" ? "Raise limit and continue" : "Continue", {variant: "primary", click: act("wkContinue", id)}));
  if(j.pr || j.status !== "awaiting-review") a.push(btn("Details", {click: act("openMissionPage", "cycle:" + id)}));
  if(j.actions.includes("hide")) a.push(btn("Put away", {click: act("wkHide", id)}));
  return `<article class="wk-job ${running ? "on" : ""}" id="wk-${esc(id)}"><div class="wk-top">${pill(running ? "running" : ["failed", "needs-human"].includes(j.status) && !asks ? "blocked" : "awaiting", j.says)}
      <span class="sub">${esc(j.project)} · ${esc(money(j.cost) + (j.limit ? " of " + money(j.limit) : ""))}${running ? " · " + elapsedSpan(j.started) : ""}</span></div>
    <h3 class="wk-t">${esc(j.title)}</h3><p class="wk-body">${esc(j.detail)}</p>
    ${asks ? slTextarea({id: "wk-answer-" + id, label: "Your answer", rows: 2, value: W.answer[id] || "", attrs: `maxlength="2000" ${actOn("input", "wkSay", id, T.value)}`}) : ""}
    ${j.status === "stopped-ceiling" ? slInput({id: "wk-limit-" + id, label: "New limit in dollars", type: "number", value: W.limit[id] ?? Math.ceil(Number(j.limit || j.cost) + 5), input: actOn("input", "wkLimit", id, T.value), attrs: 'inputmode="decimal" min="1"', cls: "wk-num"}) : ""}
    <div class="btns">${a.join("")}</div></article>`;
}
const section = (title, rows) => `<section class="wk-sec" aria-label="${title}"><h2>${title}${rows.length ? ` <span class="count">${rows.length}</span>` : ""}</h2>${rows.join("")}</section>`;

function page(){
  if(W.demo !== demo()) Object.assign(W, {demo: demo(), data: null, at: 0, asked: "", request: "", draftError: "", project: "", checks: {}, size: {}, answer: {}, limit: {}});      // real jobs never stay on screen in Demo mode
  setTimeout(load, 0);
  if(!W.data) return W.error ? emptyState({title: "The list could not be read", body: W.error, label: "Try again", click: act("wkReload")}) : `<sl-skeleton effect="sheen" style="height:140px"></sl-skeleton>`;
  const need = W.data.jobs.filter(j => j.group === "needs"), run = W.data.jobs.filter(j => j.group === "progress"), next = W.data.next;
  return `<div class="wk">${askCard()}${W.data.drafts.map(draftCard).join("")}
    ${need.length ? section("Needs you", need.map(jobCard)) : ""}
    ${run.length ? section("In progress", run.map(jobCard)) : ""}
    ${next.length ? section("Not started", next.slice(0, 5).map(t => `<div class="wk-next"><span>${esc(t.title)}<small>${esc(t.project)}</small></span>${btn("Start", {size: "small", click: act("wkNext", t.project, t.id), attrs: `aria-label="Start: ${esc(t.title)}"`})}</div>`)
      .concat(next.length > 5 ? [`<p class="sub">${next.length - 5} more are on the Projects page.</p>`] : [])) : ""}
    ${!need.length && !run.length && on().length ? `<p class="wk-calm">Nothing needs you and nothing is running.</p>` : ""}</div>`;
}

const job = id => W.data.jobs.find(j => j.id === id);
const draftOf = (p, id) => W.data.drafts.find(d => d.project === p && d.id === id);
const actions = {
  wkReload: () => load(true),
  wkSetUp: p => selectProject(p),
  wkRequest: v => { W.request = String(v); W.draftError = ""; const b = $("#wk-go"); if(b) b.disabled = !W.request.trim(); },
  wkProject: v => { W.project = v; },
  wkChecks: (k, v) => { W.checks[k] = String(v); },
  wkSize: (k, v) => { W.size[k] = v; },
  wkSay: (id, v) => { W.answer[id] = String(v); },
  wkLimit: (id, v) => { W.limit[id] = String(v); },
  wkDraft: () => once("wk:draft", async () => {
    const p = W.project;
    W.before = W.data.drafts.filter(d => d.project === p).map(d => d.id);
    if(!await post("/api/ticket/draft", {project: p, request: W.request.trim(), confirm: true})) return;
    W.asked = p; W.draftError = ""; announce("The planner is drafting. Nothing has started."); redraw();
  }),
  wkStart: (p, id) => once("wk:start", async () => {
    const d = draftOf(p, id); if(!d) return;
    const checks = checksOf(d).split("\n").map(x => x.trim()).filter(Boolean);
    if(!checks.length) return fieldError($(`#wk-checks-${CSS.escape(p)}-${id}`), "Write at least one check, so the crew knows when it is done.");
    const b = $(`#wk-start-${CSS.escape(p)}-${id}`); if(b) b.loading = true;
    const j = await post("/api/ticket/start", {project: p, draft: id, size: sizeOf(d), checks, confirm: true});
    if(b) b.loading = false;
    if(!j) return;
    toast("Work has started."); await after();
  }),
  wkDiscard: async (p, id) => {
    if(!await confirmDlg("This draft is gone for good. Asking again costs a few cents.", {title: "Discard this draft?", ok: "Discard", danger: true})) return;
    if(await post("/api/ticket/discard", {project: p, draft: id, confirm: true})){ await after(); focusSoon("#wk-request"); }
  },
  wkNext: async (p, n) => {
    const e = await fetch("/api/cycle/estimate?project=" + encodeURIComponent(p)).then(r => r.json()).catch(() => ({}));
    if(!await confirmDlg(`It builds and reviews on a new local branch${e.ceiling ? `, and stops at ${money(e.ceiling)}` : ""}. Nothing is pushed or merged.`, {title: "Start this one?", ok: "Start work"})) return;
    if(await post("/api/cycle/start", {project: p, ticket: n, size: "quick", confirm: true})){ toast("Work has started."); await after(); }
  },
  wkAnswer: id => once("wk:" + id, async () => {
    const answer = (W.answer[id] || "").trim();
    if(!answer) return fieldError($("#wk-answer-" + CSS.escape(id)), "Write an answer first.");
    if(await post("/api/cycle/answer", {id, answer, confirm: true})){ delete W.answer[id]; toast("Answer sent. The work goes on."); await after(); }
  }),
  wkStop: async id => {
    if(!await confirmDlg("The step that is running ends now and starts again when you continue. What it cost so far is counted.", {title: "Stop this job?", ok: "Stop it"})) return;
    await once("wk:" + id, async () => { if(await post("/api/cycle/stop", {id, confirm: true})){ toast("Stopped. You can continue it here."); await after(); } });
  },
  wkContinue: async id => {
    const j = job(id), raise = j.status === "stopped-ceiling", limit = raise ? Number(W.limit[id] ?? Math.ceil(Number(j.limit || j.cost) + 5)) : undefined;
    if(raise && !(limit > j.cost)) return fieldError($("#wk-limit-" + CSS.escape(id)), `Write an amount above ${money(j.cost)}, which is what it has cost.`);
    if(!raise && !await confirmDlg("It goes on from the step that did not finish, and spends money again within the same limit.", {title: "Continue this job?", ok: "Continue"})) return;
    await once("wk:" + id, async () => { if(await post("/api/cycle/continue", {id, confirm: true, ...(raise ? {limit: String(limit)} : {})})){ toast("The job goes on."); await after(); } });
  },
  wkHide: async id => {
    if(!await confirmDlg("It leaves this list. The branch, the ticket and the record stay, and you can bring it back from Missions.", {title: "Put this job away?", ok: "Put away"})) return;
    if(await post("/api/mission/action", {id: "cycle:" + id, action: "dismiss"})) await after();
  },
};
window.QD_EXT.groups = [{id: "work", label: "Work", ic: "inbox", views: ["work"]}];
window.QD_EXT.views.push({id: "work", label: "Work", ic: "inbox", title: "Work", sub: "Say what you want. Get back a checked change. You decide.", render: page});
Object.assign(window.QD_EXT.actions, actions);
}
