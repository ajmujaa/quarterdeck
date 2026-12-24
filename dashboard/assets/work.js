// The Work page: say what you want, answer what is asked, watch what runs. Not served when QUARTERDECK_UI=classic (config/quarterdeck.env).
// It uses the page's own helpers (btn, card, act, post) and reads one address, GET /api/jobs, which gives the same rows as `qtdeck work`.
// Everything a model wrote goes through esc(): it is shown as text, never as markup. Every write is one click that posts confirm:true.
"use strict";
{
const W = {data: null, at: 0, loading: false, error: "", project: "", request: "", asked: "", draftError: "", checks: {}, size: {}, answer: {}, limit: {}, open: "", job: null, jobError: ""};
const money = v => "$" + Number(v || 0).toFixed(2);
const on = () => W.data.projects.filter(p => p.on);
const typing = () => !!document.activeElement?.matches("#view :is(input, textarea, sl-input, sl-textarea, sl-select)");
const dkey = d => d.project + "/" + d.id;
const checksOf = d => W.checks[dkey(d)] ?? d.tickets[0].acceptance.join("\n");
const sizeOf = d => W.size[dkey(d)] || (d.tickets.length === 1 || !(W.data.projects.find(p => p.name === d.project) || {}).full ? "quick" : "standard");
const demo = () => !!(S && S.demo && S.demo.on);
const redraw = () => { if(view === "work" || view === "job") render(); };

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
    ${full ? slSelect({id: "wk-size-" + d.project + "-" + d.id, label: "Size", value: size, options: [["quick", "Quick: build and review"], ["standard", "Standard: requirements, a plan, build and review"], ["plan-first", "Standard, and show me the plan before it builds"]], change: actOn("change", "wkSize", k, T.sel)}) : ""}
    <p class="sub">${esc(`Stops at ${money(e.ceiling)}.` + past)} It builds on a new local branch. Nothing is pushed or merged.</p>
    <div class="btns">${btn("Start work", {variant: "primary", click: act("wkStart", d.project, d.id), attrs: `id="wk-start-${esc(d.project)}-${esc(d.id)}"`})}${btn("Discard", {click: act("wkDiscard", d.project, d.id)})}</div>`,
    {kicker: d.project + " · ready to start", cls: "wk-draft", attrs: `id="wk-draft-${esc(d.project)}-${esc(d.id)}"`, label: "Draft: " + t.title});
}
// ---- one job ----
function jobCard(j){
  const running = j.group === "progress", asks = j.actions.includes("answer"), plan = j.plan.length > 0, id = j.id, a = [];
  if(running) a.push(btn("Stop", {click: act("wkStop", id)}));
  if(asks) a.push(btn(plan ? "Build it" : "Send and continue", {variant: "primary", click: act("wkAnswer", id)}));
  const decide = !running && !asks && (j.pr || j.branch);
  if(decide) a.push(btn("Review", {variant: j.actions.includes("continue") ? "default" : "primary", click: act("wkOpen", id)}));
  if(j.actions.includes("continue")) a.push(btn(j.status === "stopped-ceiling" ? "Raise limit and continue" : "Continue", {variant: "primary", click: act("wkContinue", id)}));
  if(!decide) a.push(btn("Details", {click: act("openMissionPage", "cycle:" + id)}));
  if(j.actions.includes("hide")) a.push(btn("Put away", {click: act("wkHide", id)}));
  return `<article class="wk-job ${running ? "on" : ""}" id="wk-${esc(id)}"><div class="wk-top">${pill(running ? "running" : ["failed", "needs-human"].includes(j.status) && !asks ? "blocked" : "awaiting", j.says)}
      <span class="sub">${esc(j.project)} · ${esc(money(j.cost) + (j.limit ? " of " + money(j.limit) : ""))}${running ? " · " + elapsedSpan(j.started) : ""}</span></div>
    <h3 class="wk-t">${esc(j.title)}</h3>${plan ? `<p class="wk-body">Nothing is built yet.</p><ol class="wk-list">${j.plan.map(x => `<li>${x.do ? `<details class="wk-step"><summary>${esc(x.title)}</summary><p class="sub">${esc(x.do)}</p></details>` : esc(x.title)}</li>`).join("")}</ol>` : `<p class="wk-body">${esc(j.detail)}</p>`}
    ${asks ? slTextarea({id: "wk-answer-" + id, label: plan ? "Anything to do differently? (you can leave this empty)" : "Your answer", rows: 2, value: W.answer[id] || "", attrs: `maxlength="2000" ${actOn("input", "wkSay", id, T.value)}`}) : ""}
    ${j.status === "stopped-ceiling" ? slInput({id: "wk-limit-" + id, label: "New limit in dollars", type: "number", value: W.limit[id] ?? Math.ceil(Number(j.limit || j.cost) + 5), input: actOn("input", "wkLimit", id, T.value), attrs: 'inputmode="decimal" min="1"', cls: "wk-num"}) : ""}
    <div class="btns">${a.join("")}</div></article>`;
}
const section = (title, rows, n = rows.length) => `<section class="wk-sec" aria-label="${title}"><h2>${title}${n ? ` <span class="count">${n}</span>` : ""}</h2>${rows.join("")}</section>`;

function page(){
  if(S.first_run && !FR.gone){ loadFirstRun(); return firstRunCard(); }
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

// ---- Decide: one finished job. Everything on it is on the record, in the branch or on GitHub; nothing is asked of a model. ----
async function loadJob(id){
  W.job = null; W.jobError = "";
  try{
    const r = await fetch("/api/job?id=" + encodeURIComponent(id)), j = await r.json();
    if(r.status === 401) return showUnpaired();
    if(id !== W.open) return;
    if(!r.ok) throw new Error(j.error || "the job could not be read");
    W.job = j;
  }catch(e){ if(id !== W.open) return; W.jobError = String(e.message || e); }
  redraw(); focusSoon("#wk-job h2");
}
function decidePage(){
  const back = `<p>${btn("Back", {size: "small", click: act("wkBack")})}</p>`, j = W.job;
  if(!W.open) return emptyState({title: "No job is open", body: "Pick one on the Work page.", label: "All work", click: act("go", "work")});
  if(W.jobError) return back + emptyState({title: "This job could not be shown", body: W.jobError, label: "Try again", click: act("wkOpen", W.open)});
  if(!j) return back + `<sl-skeleton effect="sheen" style="height:140px"></sl-skeleton>`;
  const p = j.pr_info, ready = j.status === "awaiting-review", a = [], notes = [];
  if(p && p.open){
    a.push(btn(`Merge into ${esc(p.base)}`, {variant: "primary", click: act("wkMerge"), disabled: p.conflict || p.draft}));
    notes.push(`GitHub's checks: ${p.passed} passed, ${p.failed} failed, ${p.pending} still running.` + (p.conflict ? " It conflicts with newer work, so it cannot be merged yet." : p.draft ? " It is a draft, so it cannot be merged yet." : ""));
  } else if(p) notes.push("This pull request is already merged or closed.");
  if(j.pr) a.push(btn("Open on GitHub", {href: j.pr}));
  if(j.can_open_pr) a.push(btn("Open as pull request", {variant: "primary", click: act("wkOpenPr"), disabled: !j.head}));
  if(j.merge) a.push(btn("Copy merge command", {variant: j.can_open_pr ? "default" : "primary", click: act("copyCommand", j.merge)}));
  if(j.actions.includes("remove")) a.push(btn("Discard", {click: act("wkThrow")}));
  a.push(btn("Show details", {click: act("openMissionPage", "cycle:" + j.id)}));
  if(j.moved) notes.push("The branch has changed since the crew finished. The checks and findings below are about the earlier version.");
  if(j.no_repo) notes.push("This project has no GitHub repository, so it cannot become a pull request.");
  const files = j.files.length + j.more_files;
  return `<div class="wk" id="wk-job">${back}
    ${card(null, `<div class="wk-top">${pill(ready ? "awaiting" : "blocked", j.says)}<span class="sub">${esc(j.project)} · ${esc(money(j.cost))}</span></div>
      <h2 class="wk-t" tabindex="-1">${esc(j.title)}</h2><p class="wk-body">${esc(j.detail)}</p>${notes.map(n => `<p class="wk-body">${esc(n)}</p>`).join("")}
      <div class="btns">${a.join("")}</div>${j.merge ? `<pre class="fr-cmd wk-cmd" tabindex="0" aria-label="Merge command">${esc(j.merge)}</pre>` : ""}`, {label: "Decide", cls: "wk-ask"})}
    ${j.acceptance.length ? section("Done when", [`<ul class="wk-list">${j.acceptance.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`], "") : ""}
    ${section("The project's checks", [j.checks.length ? `<table class="wk-checks"><thead><tr><th scope="col">Check</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>${j.checks.map(c =>
      `<tr><td><code>${esc(c.command)}</code>${c.refused ? `<p class="sub">The sandbox refused something it needed, so this says nothing about the code.</p>` : ""}</td><td>${esc(c.before)}</td><td class="${c.ok ? "good" : "bad"}">${esc(c.after)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="sub">No checks are recorded for this job.</p>`], "")}
    ${j.findings.length ? section("Findings", j.findings.map(f => `<details class="wk-file"><summary><b>${esc(f.severity)}</b> ${esc(f.title)}</summary><p class="sub">${esc(f.file)}${f.line ? ":" + esc(f.line) : ""}</p><p class="wk-body">${esc(f.body)}</p></details>`)) : ""}
    ${section("Files changed", files ? j.files.map(f => `<details class="wk-file" ${files <= 3 ? "open" : ""}><summary><code>${esc(f.path)}</code> <span class="sub">+${f.add} −${f.del}</span></summary><div class="wk-diff" tabindex="0" role="region" aria-label="Change to ${esc(f.path)}">${diffHtml(f.patch)}</div>
        ${f.cut ? `<p class="sub">Only the start is shown.</p>` : ""}</details>`).concat(j.more_files ? [`<p class="sub">${j.more_files} more are not shown.</p>`] : [])
      : [`<p class="sub">${esc(j.why || "The change holds no files.")}</p>`], files || "")}</div>`;
}
const leave = async msg => { toast(msg); go("work"); await after(); };

const job = id => W.data.jobs.find(j => j.id === id);
const draftOf = (p, id) => W.data.drafts.find(d => d.project === p && d.id === id);
const actions = {
  wkBack: () => go(W.from || "work"),
  wkOpen: id => { if(view !== "job") W.from = view; W.open = id; if(view === "job") routeTouch(); else go("job"); loadJob(id); redraw(); },
  wkMerge: async () => {
    const j = W.job, p = j.pr_info;
    if(!await confirmDlg(`It merges pull request #${p.number} into ${p.base} and deletes its branch on GitHub. It is refused if anything was pushed since this page was drawn.`, {title: "Merge it?", ok: "Merge"})) return;
    await once("wk:decide", async () => { if(await post("/api/merge", {project: j.project, number: p.number, head_sha: j.head})) await leave("Merged."); });
  },
  wkOpenPr: async () => {
    const j = W.job;
    if(!await confirmDlg(`It pushes the branch ${j.branch} to GitHub and opens a pull request. Anyone who can see the repository can then see the change. Nothing is merged.`, {title: "Open a pull request?", ok: "Open it"})) return;
    await once("wk:decide", async () => { if(await post("/api/job/action", {id: j.id, action: "pr", head: j.head, confirm: true})){ toast("The pull request is open."); await loadJob(j.id); } });
  },
  wkThrow: async () => {
    const j = W.job;
    if(!await confirmDlg(`It deletes the branch ${j.branch} and what was built on it. The ticket goes back on the list.`, {title: "Discard this work?", ok: "Discard", danger: true})) return;
    await once("wk:decide", async () => { const r = await post("/api/job/action", {id: j.id, action: "discard", confirm: true}); if(r) await leave("Discarded. To undo it, run: " + r.undo); });
  },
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
    const answer = (W.answer[id] || "").trim() || (job(id).plan.length ? "Yes, build this plan." : "");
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
    if(!await confirmDlg("It leaves this list. A branch it built stays, and so does the ticket. You can bring the job back from Missions.", {title: "Put this job away?", ok: "Put away"})) return;
    if(await post("/api/mission/action", {id: "cycle:" + id, action: "dismiss"})) await after();
  },
};
window.QD_EXT.groups = [{id: "work", label: "Work", ic: "inbox", views: ["work"], badge: () => W.data ? W.data.jobs.filter(j => j.group === "needs").length : 0},
  {id: "history", label: "History", ic: "clock-history", views: ["history"]}];
window.QD_EXT.rail = ["work", "history", "settings"];
window.QD_EXT.views.push({id: "work", label: "Work", ic: "inbox", title: "Work", sub: "Say what you want. Get back a checked change. You decide.", render: page});
window.QD_EXT.views.push({id: "job", label: "Decide", ic: "inbox", title: "Decide", hidden: true, sub: "What was built, what was checked, and what you do with it.", render: decidePage});
window.QD_EXT.routeId = v => v === "job" ? W.open : "";
window.QD_EXT.openRoute = (v, id) => { if(v === "job" && id && id !== W.open){ W.open = id; loadJob(id); } };
Object.assign(window.QD_EXT.actions, actions);
}
