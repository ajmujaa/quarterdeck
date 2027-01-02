// Helper for bin/rehearse.py: runs Helm's own fixed-phrase parser and answer builders over demo states
// handed in on stdin as {views, projects, duties, phrases, states: {second: state}}. Prints one JSON object.
import {parseCommand, runningLines, awayDigest, nextUp} from "../dashboard/assets/assistant.js";
import {detect} from "../dashboard/assets/suggest.js";
import * as AT from "../dashboard/assets/attention.js";
import fs from "node:fs";
const inp = JSON.parse(fs.readFileSync(0, "utf8"));
const out = {phrases: {}, seconds: {}};
for (const t of inp.phrases) out.phrases[t] = parseCommand(t, {views: inp.views, projects: inp.projects, duties: inp.duties});
for (const [sec, S] of Object.entries(inp.states)) {
  const now = Date.parse(S.now);
  const d = awayDigest(S.runs, null, now);
  out.seconds[sec] = {running: runningLines(S.agents, now), digest: {total: d.total, failed: d.failed, prs: d.prs},
    next: nextUp({attention: S.inbox.filter(x => !x.acknowledged && !x.place).map(x => ({source: (x.project || "Local") + " · " + x.duty, text: x.text, view: "inbox", kind: x.severity})),
                  runs: S.runs, agents: S.agents, prs: S._prs, now}).title};
}
// What the Brain would suggest between two polls: {prev, cur} are second numbers (cur alone: the first look).
out.suggest = {};
for (const [a, b] of inp.pairs || []) {
  const snap = sec => ({S: inp.states[sec], prs: inp.states[sec]._prs});
  out.suggest[a + ">" + b] = detect(a === null ? null : snap(a), snap(b), Date.parse(inp.states[b].now)).map(e => ({kind: e.kind, sev: e.sev, title: e.title, action: e.action && e.action.type}));
}
// Where my attention goes, from the demo world's invented buckets (the same shape the real endpoint returns).
if (inp.attention) {
  const a = inp.attention, names = inp.projects, st = a.status || {}, S70 = inp.states[inp.attention_second];
  out.attention = {
    phrases: Object.fromEntries(["which projects are dormant", "what is emerging", "how was my week", "what is my focus this week", "park wayfarer mobile"].map(t => [t, parseCommand(t, {views: inp.views, projects: names, duties: inp.duties})])),
    dormant: AT.dormant(a.days, a.today, names, st).map(x => x.project), dormantText: AT.dormantText(AT.dormant(a.days, a.today, names, st)),
    emerging: AT.emerging(a.days, a.today).map(x => x.project), emergingText: AT.emergingText(AT.emerging(a.days, a.today)),
    week: AT.weekText(a.days, a.today, a.intent), home: AT.homeLine(a.days, a.today),
    focus: AT.focusVsReality(a.intent, a.days, a.today), sizes: AT.sizeWeights(a.days, a.today),
    parked: AT.dormant(a.days, a.today, names, {...st, "wayfarer-mobile": {status: "park", at: a.today}}).map(x => x.project),
    suggest: detect(null, {S: S70, prs: S70._prs, attention: {days: a.days, today: a.today, projects: names, statuses: st, intents: [a.intent]}}, Date.parse(S70.now)).filter(e => ["dormant-pr", "focus-check", "emerging"].includes(e.kind)).map(e => ({kind: e.kind, title: e.title, action: e.action && e.action.type, live: e.live})),
  };
}
console.log(JSON.stringify(out));
