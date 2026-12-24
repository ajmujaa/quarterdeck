// History (the jobs that are over, GET /api/history) and the short Settings page. Served with work.js, unless QUARTERDECK_UI=classic.
"use strict";
{
const H = {jobs: null, at: 0, error: ""};
async function load(){
  if(Date.now() - H.at < 15000) return;
  H.at = Date.now();
  try{
    const r = await fetch("/api/history"), j = await r.json();
    if(r.status === 401) return showUnpaired();
    if(!r.ok) throw new Error(j.error || "the list could not be read");
    H.jobs = j.jobs; H.error = "";
  }catch(e){ H.error = String(e.message || e); }
  if(view === "history") render();
}
function page(){
  const demo = !!(S.demo && S.demo.on);
  if(H.demo !== demo) Object.assign(H, {demo, jobs: null, at: 0});
  setTimeout(load, 0);
  if(!H.jobs) return H.error ? emptyState({title: "The list could not be read", body: H.error, label: "Try again", click: act("hsReload")}) : `<sl-skeleton effect="sheen" style="height:140px"></sl-skeleton>`;
  if(!H.jobs.length) return emptyState({title: "Nothing is finished yet", body: "A job comes here when you have merged it, discarded it or put it away.", label: "Go to Work", click: act("go", "work")});
  return `<div class="wk"><p class="sub">${H.jobs.length} finished ${plural(H.jobs.length, "job")}, ${esc(usd(H.jobs.reduce((n, j) => n + Number(j.cost || 0), 0)))} in total.</p>
    <section class="wk-sec" aria-label="Finished work">${H.jobs.map(j => `<div class="wk-next"><span>${esc(j.title)}<small>${esc(j.outcome)} · ${esc(j.project)} · ${esc(usd(j.cost))} · ${esc(ago(j.finished))}</small></span>
      ${btn("Open", {size: "small", click: act("wkOpen", j.id), attrs: `aria-label="Open: ${esc(j.title)}"`})}</div>`).join("")}</section></div>`;
}
// Projects, limits, connections, add-ons. Everything else the page had is one click further down.
function settings(sec, limits, rest){
  const ps = S.projects || [], adds = addonList();
  return sec("Projects", (ps.length ? ps.map(p => `<div class="wk-next"><span>${esc(p.name)}</span>${btn("Open", {size: "small", click: act("selectProject", p.name), attrs: `aria-label="Open ${esc(p.name)}"`})}</div>`).join("") : `<p class="sub">No project yet.</p>`)
      + `<div class="btns wk-end">${btn("Add a project", {click: act("openAttach")})}</div>`)
    + sec("Spend limits", `<div class="wk-limits">${limits}</div>`)
    + sec("Connections", `<p>GitHub, Slack and the other services you switched on.</p><div class="btns wk-end">${btn("Open connections", {click: act("dockGo", "connections")})}</div>`)
    + sec("Add-ons", window.QD_BUILTIN.map(b => `<div class="wk-next"><span>${esc(b.label)}<small>${esc(b.what)}</small></span>${slSwitch(`<span class="sr-only">${esc(b.label)}</span>`, {checked: b.on, change: actOn("change", "addonSwitch", b.id, T.checked)})}</div>`).join("")
      + adds.map(a => `<div class="wk-next"><span>${esc(a.label)}</span>${a.place ? btn("Open", {size: "small", click: act("selectPlace", a.place), attrs: `aria-label="Open ${esc(a.label)}"`}) : ""}</div>`).join("")
      + `<p class="sub">Switching one off deletes nothing.</p>`)
    + `<details class="wk-more"><summary>More settings: appearance, your data, billing, privacy and version</summary>${rest}</details>`;
}
window.QD_EXT.views.push({id: "history", label: "History", ic: "clock-history", title: "History", sub: "Finished work: how it ended and what it cost.", render: page});
window.QD_EXT.settings = settings;
window.QD_EXT.sub.settings = "Your projects, limits, connections and add-ons.";
window.QD_EXT.actions.addonSwitch = async (id, on) => { if(await post("/api/addons", {id, on})) location.reload(); else render(); };
window.QD_EXT.actions.hsReload = () => { H.at = 0; load(); };
}
