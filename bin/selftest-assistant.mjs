import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {nextUp, awayDigest, parseCommand, runningLines, agendaFor, agendaText, remindersText, speakable, stripWake, pickByName, cleanIdea, dedupeEvents, actionAccepted, actionLine, ACTION_INTENTS, WRITES_NEED_CLICK} from "../dashboard/assets/assistant.js";
import {T as TT, listenParams, decide, sentenceFinished, followMs, needsWake, createSegmenter} from "../dashboard/assets/turns.js";
import {emptyMemory, push as cvPush, expire as cvExpire, forRequest, looksLikeCommand, route, MAX_TURNS, IDLE_MS} from "../dashboard/assets/convo.js";
import {detect, emptyStore, ingest, dismiss, snooze, pick, shouldSpeak, spokenText, LONG_MINUTES, KEEP} from "../dashboard/assets/suggest.js";
import {ordinal, filterNotes, nthOpen, notesText} from "../dashboard/assets/notes.js";
import * as AT from "../dashboard/assets/attention.js";
const ctx = {views: [{id: "overview", label: "Command center"}, {id: "ledger", label: "Ledger"}, {id: "brain", label: "Brain"}],
             projects: ["harvest-pipeline", "wayfarer-mobile", "wayfarer-web"]};
const p = t => parseCommand(t, ctx);
const T = (name, fn) => { fn(); console.log("  ok    " + name); };
const now = Date.parse("2026-10-03T10:00:00Z"), ago = m => new Date(now - m * 60000).toISOString();

T("commands are understood, and writes ask for a click", () => {
  assert.deepEqual(p("Hey Helm, what's running?"), {intent: "running"});
  assert.deepEqual(p("what's on today"), {intent: "agenda"});
  assert.deepEqual(p("what's my agenda"), {intent: "agenda"});
  assert.deepEqual(p("my reminders"), {intent: "reminders"});
  assert.deepEqual(p("what is next"), {intent: "next"});
  assert.deepEqual(p("brief me"), {intent: "brief"});
  assert.deepEqual(p("open the ledger"), {intent: "go", view: "ledger"});
  assert.deepEqual(p("go to command center"), {intent: "go", view: "overview"});
  assert.deepEqual(p("open wayfarer mobile"), {intent: "project", project: "wayfarer-mobile"});
  assert.deepEqual(p("find the Brand memory"), {intent: "find", query: "brand memory"});
  assert.deepEqual(p("start work on issue 13 on wayfarer mobile"), {intent: "work", action: "start", issue: 13, project: "wayfarer-mobile", confirm: true});
  assert.equal(p("blah blah").intent, "unknown");
  assert.equal(p("open the next steps doc").intent, "find");
  assert.equal(p("find the status memory").intent, "find");
  assert.equal(p("show summary of harvest-pipeline").intent, "project");
  assert.equal(p("   ").intent, "empty");
});
const cd = {...ctx, duties: ["surveyor", "joiner", "harbourmaster", "inspector", "shipwright", "panel"]};
const pd = t => parseCommand(t, cd);
T("helm runs duties: report-only unless the owner says apply, and only duties Helm may start", () => {
  assert.deepEqual(pd("run the surveyor on wayfarer mobile"), {intent: "run", duty: "surveyor", project: "wayfarer-mobile", pr: null, apply: false, confirm: true});
  assert.deepEqual(pd("review the pull request on harvest-pipeline"), {intent: "run", duty: "surveyor", project: "harvest-pipeline", pr: null, apply: false, confirm: true});
  assert.deepEqual(pd("Review pull request 12 on wayfarer mobile and apply it"), {intent: "run", duty: "surveyor", project: "wayfarer-mobile", pr: 12, apply: true, confirm: true});
  assert.equal(pd("run the shipwright on harvest-pipeline").intent, "unknown");          // it takes an issue: the work command does that
  assert.equal(pd("run the surveyor").project, null);
  assert.equal(pd("run the surveyor on wayfarer mobile").apply, false);
});
T("helm stops a duty, and a stop word alone still means be quiet", () => {
  assert.deepEqual(pd("stop the shipwright on wayfarer mobile"), {intent: "halt", duty: "shipwright", project: "wayfarer-mobile", confirm: true});
  assert.deepEqual(pd("stop"), {intent: "stop"});
  assert.equal(pd("stop the music").intent, "unknown");
});
T("job names are matched loosely, an exact name wins, and two matches become a question", () => {
  const jobs = [{name: "daily-promo-digest"}, {name: "sentry-fix"}, {name: "sentry-fix-weekly"}, {name: "scout-feed-refresh"}];
  const by = q => pickByName(q, jobs, j => j.name);
  assert.equal(by("daily promo digest").match.name, "daily-promo-digest");
  assert.equal(by("the scouts feed").match.name, "scout-feed-refresh");
  assert.equal(by("sentry fix").match.name, "sentry-fix");                    // exact beats the weekly one
  assert.equal(by("sentry").ambiguous.length, 2);
  assert.equal(by("invented thing").none, true);
  assert.equal(by("it").empty, true);
});
T("helm dismisses a signal, plans a draft, and reads out panels and missions", () => {
  assert.deepEqual(pd("dismiss the surveyor log signal"), {intent: "ack", query: "surveyor log", confirm: true});
  assert.deepEqual(pd("acknowledge that"), {intent: "ack", query: "", confirm: true});
  assert.deepEqual(pd("plan offline mode for wayfarer mobile"), {intent: "plan", objective: "offline mode", project: "wayfarer-mobile", panel: false, confirm: true});
  assert.deepEqual(pd("plan offline mode for wayfarer mobile and get the panel to look at it"), {intent: "plan", objective: "offline mode", project: "wayfarer-mobile", panel: true, confirm: true});
  assert.equal(pd("plan a better onboarding").project, null);
  assert.deepEqual(pd("what did the panel say about onboarding"), {intent: "panelsay", query: "onboarding", project: null});
  assert.deepEqual(pd("what are my open missions"), {intent: "missions"});
  assert.equal(pd("start work on issue 3 on harvest-pipeline").intent, "work");          // the older commands still win their own phrases
});
T("a spoken note keeps your own words and casing", () => {
  assert.deepEqual(p("Remember to call Dr. Hansen about the 14th"), {intent: "capture", text: "call Dr. Hansen about the 14th"});
});
T("next up: broken first, then waiting, then quiet", () => {
  const base = {now, attention: [], runs: [], agents: [], prs: []};
  assert.equal(nextUp({...base, projects: []}).act, "attach", "no projects yet: the one next step is to add one");
  assert.notEqual(nextUp({...base, projects: ["wayfarer-api"]}).act, "attach", "with a project the step is something else");
  assert.notEqual(nextUp(base).act, "attach", "an old caller that passes no project list is not told to add one");
  assert.equal(nextUp({...base, attention: [{kind: "warn", source: "Outside", text: "late", view: "outside"}, {kind: "bad", source: "Outside", text: "down", view: "outside"}]}).title.includes("down"), true);
  assert.equal(nextUp({...base, runs: [{at: ago(30), project: "wayfarer-mobile", duty: "shipwright", verdict: "ERROR", detail: "#2 run failed"}]}).title, "shipwright failed on wayfarer-mobile");
  assert.equal(nextUp({...base, runs: [{at: ago(10), project: "a", duty: "x", verdict: "PR"}, {at: ago(30), project: "a", duty: "x", verdict: "ERROR"}]}).title.startsWith("Nothing needs you"), true);
  assert.equal(nextUp({...base, prs: [{number: 22, project: "x", title: "t", url: "u", by_quarterdeck: true, draft: false, checks: {fail: 0, pending: 1}}]}).title.startsWith("Nothing needs you"), true);
  assert.equal(nextUp({...base, prs: [{number: 22, project: "wayfarer-mobile", title: "t", url: "u", by_quarterdeck: true, draft: false, checks: {fail: 0}}]}).url, "u");
  assert.equal(nextUp({...base, prs: [{number: 9, project: "brand-site", title: "bump", url: "k", by_quarterdeck: false, draft: false, checks: {fail: 0}}]}).title.startsWith("Nothing needs you"), true);
  assert.match(nextUp({...base, agents: [{status: "running", project: "harvest-pipeline", duty: "surveyor"}]}).why, /harvest-pipeline surveyor/);
  assert.equal(nextUp(base).go, "board");
});
T("the away digest skips routine runs and counts what matters", () => {
  const runs = [{at: ago(5), project: "a", duty: "s", verdict: "PR", detail: "#3 → https://github.com/o/r/pull/22"},
                {at: ago(20), project: "a", duty: "s", verdict: "DRY-RUN", detail: "0 finding(s)"},
                {at: ago(40), project: "a", duty: "s", verdict: "ERROR", detail: "x"},
                {at: ago(600), project: "a", duty: "old", verdict: "PR"}];
  const d = awayDigest(runs, ago(120), now);
  assert.deepEqual([d.total, d.failed, d.prs], [2, 1, 1]);
  assert.match(d.lines[0], /PR #22/);
  assert.equal(awayDigest(runs, null, now).fresh, true);
});
T("running lines say how long each job has been going", () => {
  assert.equal(runningLines([{status: "running", project: "wayfarer-mobile", duty: "shipwright", what: "issue #13 — i18n", since: ago(14)}], now)[0],
               "wayfarer-mobile: shipwright on #13 i18n, 14 minutes in");
});

T("agenda and reminders read out in order, with all-day and overdue handled", () => {
  const at = (d, h, m) => new Date(2026, 9, 3 + d, h, m).toISOString();
  const n = new Date(2026, 9, 3, 8, 0).getTime();
  const ev = [{title: "Standup", sub: "x", at: at(0, 9, 30)}, {title: "Sam birthday", sub: "Sat 3 Oct, all day", at: at(0, 0, 0)}, {title: "Flight", sub: "x", at: at(1, 8, 30)}];
  assert.deepEqual(agendaFor(ev, n).map(e => e.time), ["all day", "09:30"]);
  assert.equal(agendaText(ev, n), "Today: all day Sam birthday; 09:30 Standup. Tomorrow: 08:30 Flight.");
  const shuffled = [{title: "Late", sub: "x", at: at(0, 16, 22)}, {title: "Early", sub: "x", at: at(0, 9, 5)}];
  assert.deepEqual(agendaFor(shuffled, n).map(e => e.title), ["Early", "Late"]);
  assert.equal(agendaText([], n), "Nothing on your calendar today or tomorrow.");
  const rem = [{title: "Pay rent", at: at(-2, 9, 0)}, {title: "Call dentist", at: at(0, 15, 0)}, {title: "Someday", at: ""}];
  assert.equal(remindersText(rem, n), "1 overdue, 1 due today, 1 with no date. First: Pay rent.");
  assert.equal(remindersText([], n), "No open reminders.");
});

T("text is made pleasant to hear, and the wake word is spotted", () => {
  assert.equal(speakable("1 running. wayfarer-mobile: shipwright on #13 i18n, 14 minutes in."), "1 running. wayfarer mobile: shipwright on number 13 i18n, 14 minutes in.");
  assert.equal(speakable("PR #65 → https://github.com/o/r/pull/65 done"), "pull request 65, done");
  assert.equal(speakable("One. Two. Three. Four. Five."), "One. Two. Three.");
  assert.equal(speakable("Spent $3.50 today on v2.1. Two PRs open. Three. Four."), "Spent $3.50 today on v2.1. Two PRs open. Three.");
  assert.deepEqual(stripWake("Hey Helm, what is running?"), {woke: true, rest: "what is running?"});
  assert.deepEqual(stripWake("Elm"), {woke: true, rest: ""});
  assert.deepEqual(stripWake("what is the time"), {woke: false, rest: "what is the time"});
  assert.equal(stripWake("helmet laws").woke, false);
  assert.deepEqual(stripWake("Tell 'em are you there."), {woke: true, rest: "are you there."});
  assert.deepEqual(stripWake("to his helm."), {woke: true, rest: ""});
});

// Demo world: Helm reads the same state object, so it must answer sensibly on made-up data.
// The state is built by bin/demo.py at fixed seconds of the scenario, on a fixed local morning.
const demoAt = secs => JSON.parse(execFileSync("python3", ["-c", `
import sys, json, datetime
sys.path.insert(0, "bin")
import demo
t0 = datetime.datetime(2026, 10, 5, 10, 0).astimezone().timestamp()
w = demo.World(clock=lambda: t0)
w.clock = lambda: t0 + ${secs}
st = w.state()
st["_prs"] = w.open_prs(${secs})
print(json.dumps(st))
`], {encoding: "utf8", cwd: new URL("..", import.meta.url).pathname}));
const DS = {0: demoAt(0), 130: demoAt(130), 200: demoAt(200), 300: demoAt(300)};
const at = secs => Date.parse(DS[secs].now);
const conn = (S, n) => S.connectors.find(c => c.name === n).items;
// What the page feeds nextUp: the unacknowledged inbox as attention (obsAttention), plus the open pull requests.
const attentionOf = S => S.inbox.filter(x => !x.acknowledged).map(x => ({
  source: x.label || (x.project || "Local") + " · " + x.duty, text: x.text, view: x.place || "ledger", kind: x.severity}));
const pickNext = S => nextUp({attention: attentionOf(S), runs: S.runs, agents: S.agents, prs: S._prs, now: Date.parse(S.now)});

T("demo: 'what is running' names the agents and how long they have been going", () => {
  assert.equal(runningLines(DS[0].agents, at(0)).length, 1);        // the opening scene already has an agent at work
  assert.match(runningLines(DS[0].agents, at(0))[0], /^wayfarer-mobile: shipwright on #14/);
  const l = runningLines(DS[130].agents, at(130));
  assert.equal(l.length, 1);
  assert.match(l[0], /^wayfarer-api: shipwright on #131/);
  assert.match(l[0], /\d+ minutes? in$/);
  assert.equal(runningLines(DS[200].agents, at(200)).length, 2);
});
T("demo: 'what is next' follows the story: the failed run, then a pull request to review", () => {
  assert.equal(pickNext(DS[200]).title, "shipwright failed on wayfarer-api");
  assert.match(pickNext(DS[200]).why, /2 failing/);
  assert.equal(pickNext(DS[300]).title, "Review PR #132 on wayfarer-api");
});
T("demo: 'brief me' counts what the crew finished", () => {
  const d0 = awayDigest(DS[0].runs, null, at(0)), d3 = awayDigest(DS[300].runs, null, at(300));
  assert.ok(d0.total > 5 && d0.prs >= 3 && d0.failed >= 1, JSON.stringify(d0));
  assert.ok(d3.total > d0.total && d3.prs >= d0.prs + 3 && d3.failed >= 2, JSON.stringify(d3));
  assert.ok(d3.lines.length > 0 && d3.lines.every(x => x.startsWith("wayfarer") || x.startsWith("harvest") || x.startsWith("saltpan")));
});
T("demo: 'what is on today' and reminders read from the made-up calendar", () => {
  const n = at(0), a = agendaText(conn(DS[0], "calendar"), n);
  assert.match(a, /^Today: .*Sprint planning/);
  assert.match(a, /Design review: onboarding flow/);
  assert.match(a, /Tomorrow: .*1:1 with Priya/);
  assert.equal(remindersText(conn(DS[0], "reminders"), n), "1 overdue, 2 due today, 1 with no date. First: Renew the domain.");
});
T("demo: commands that write still ask for a click, and a made-up project name is understood", () => {
  const dctx = {views: ctx.views, projects: DS[0].projects.map(p => p.name)};
  assert.deepEqual(parseCommand("open wayfarer mobile", dctx), {intent: "project", project: "wayfarer-mobile"});
  assert.deepEqual(parseCommand("start work on issue 14 on wayfarer mobile", dctx), {intent: "work", action: "start", issue: 14, project: "wayfarer-mobile", confirm: true});
});
T("review: saying yes, merge or delete never becomes an action; every write asks for a click; a plan cannot smuggle a flag", () => {
  const wr = new Set(["run", "halt", "ack", "plan", "work"]);
  for (const t of ["yes", "yes do it", "yeah go ahead", "confirm", "do it", "ok", "sure", "merge pull request 5", "merge it", "merge the pull request on wayfarer mobile",
                   "delete the sentry fix job", "delete the job", "remove the sentry job", "delete the ledger", "drop the database"]) {
    const c = pd(t);
    assert.ok(!wr.has(c.intent), t + " -> " + JSON.stringify(c));
    assert.ok(!/merge|delete|remove/.test(c.intent), t);
  }
  for (const t of ["run the surveyor on harvest-pipeline", "stop the shipwright on wayfarer mobile", "dismiss the surveyor signal", "plan offline mode for wayfarer mobile",
                   "start work on issue 13", "review pull request 3 and apply it"])
    assert.equal(pd(t).confirm, true, t);
  assert.equal(cleanIdea("--apply the thing"), "apply the thing");
  assert.equal(cleanIdea("  -- --idea; rm -rf /"), "idea  rm -rf");
  assert.equal(cleanIdea("offline mode"), "offline mode");
  assert.equal(cleanIdea("---"), "");
});
T("your day: an event on two calendars is read once; different times, all-day and untimed items are kept", () => {
  const n = new Date(2026, 9, 5, 8, 0).getTime(), at = (h, m) => new Date(2026, 9, 5, h, m).toISOString();
  const ev = [{title: "Standup", sub: "Mon 09:30 · A", at: at(9, 30)}, {title: " standup ", sub: "Mon 09:30 · B", at: at(9, 30)},
              {title: "Planning", sub: "x", at: at(11, 0)}, {title: "Planning", sub: "x", at: at(12, 0)},
              {title: "Offsite", sub: "Mon, all day · A", at: at(0, 0)}, {title: "Offsite", sub: "Mon 00:00 · B", at: at(0, 0)}, {title: "Offsite", sub: "Mon, all day · B", at: at(0, 0)}];
  assert.deepEqual(dedupeEvents(ev).map(e => e.title.trim().toLowerCase()), ["standup", "planning", "planning", "offsite", "offsite"]);
  assert.equal(agendaText(ev, n), "Today: all day Offsite; 00:00 Offsite; 09:30 Standup; 11:00 Planning; 12:00 Planning.");
  assert.equal(ev.length, 7);                                      // the input is not changed
  assert.deepEqual(dedupeEvents([{title: "A", sub: "", at: ""}, {title: "A", sub: "", at: ""}]).length, 2);
  assert.deepEqual(dedupeEvents(undefined), []);
});
T("notes: ordinals, search, filters and what Helm reads out", () => {
  const notes = [{id: "a", at: "3", text: "Call the dentist", project: "", done: false}, {id: "b", at: "2", text: "Plan offline mode", project: "harvest-pipeline", done: false},
                 {id: "c", at: "1", text: "Renew the domain", project: "harvest-pipeline", done: true}, null, {id: "x", text: 5}];
  assert.deepEqual(["second", "2nd", "2", "two", "Tenth", "12"].map(ordinal), [2, 2, 2, 2, 10, 12]);
  assert.deepEqual(["", "zero", "0", "banana", null].map(ordinal), [null, null, null, null, null]);
  assert.deepEqual(filterNotes(notes).map(n => n.id), ["a", "b"]);
  assert.deepEqual(filterNotes(notes, {state: "done"}).map(n => n.id), ["c"]);
  assert.deepEqual(filterNotes(notes, {state: "all"}).map(n => n.id), ["a", "b", "c"]);
  assert.deepEqual(filterNotes(notes, {state: "all", project: "harvest-pipeline"}).map(n => n.id), ["b", "c"]);
  assert.deepEqual(filterNotes(notes, {state: "all", project: "-"}).map(n => n.id), ["a"]);
  assert.deepEqual(filterNotes(notes, {state: "all", q: "HARVEST-PIPELINE offline"}).map(n => n.id), ["b"]);
  assert.deepEqual(filterNotes(undefined), []);
  assert.equal(nthOpen(notes, 2).id, "b");
  assert.equal(nthOpen(notes, 3), null);
  assert.equal(notesText(notes), "2 open notes: 1, Call the dentist; 2, Plan offline mode.");
  assert.equal(notesText([]), "No open notes.");
  assert.equal(notesText(Array.from({length: 7}, (_, i) => ({id: "" + i, text: "n" + i, done: false}))).endsWith("5, n4; and 2 more."), true);
});
T("notes: Helm lists, marks done and promotes; the last two ask for a click; nothing deletes or merges", () => {
  const c = {views: [], projects: ["wayfarer-mobile", "wayfarer-web"], duties: ["shipwright"]}, q = t => parseCommand(t, c);
  for (const t of ["list my notes", "what are my open notes", "my notes", "read me my notes", "show me my brain dump"]) assert.deepEqual(q(t), {intent: "notes"}, t);
  assert.deepEqual(q("turn the second note into a plan for wayfarer mobile"), {intent: "promote", n: 2, kind: "plan", project: "wayfarer-mobile", confirm: true});
  assert.deepEqual(q("Turn note 3 into a mission for wayfarer web"), {intent: "promote", n: 3, kind: "mission", project: "wayfarer-web", confirm: true});
  assert.deepEqual(q("promote the 2nd note to a plan"), {intent: "promote", n: 2, kind: "plan", project: null, confirm: true});
  assert.deepEqual(q("mark the dentist note done"), {intent: "notedone", n: null, query: "dentist", confirm: true});
  assert.deepEqual(q("mark note 2 done"), {intent: "notedone", n: 2, query: "", confirm: true});
  assert.deepEqual(q("finish the dentist note"), {intent: "notedone", n: null, query: "dentist", confirm: true});
  assert.deepEqual(q("remember to call the dentist"), {intent: "capture", text: "call the dentist"});
  for (const t of ["delete the second note", "merge the second note", "turn the second note into a merge", "delete my notes"]) assert.ok(!["promote", "notedone", "notes"].includes(q(t).intent), t);
});
const SNOW = Date.parse("2026-10-05T12:00:00Z"), sago = m => new Date(SNOW - m * 60000).toISOString(), sin = m => new Date(SNOW + m * 60000).toISOString();
const snap = (S = {}, prs = null) => ({S: {runs: [], agents: [], connectors: [], integrations: {}, ...S}, prs});
const kinds = (a, b) => detect(a, b, SNOW).map(e => e.kind);
T("suggest: a pull request whose checks just passed, and a run that just failed, each with one way to look", () => {
  const pr = (pending, fail, pass) => ({project: "a", number: 7, title: "Fix it", url: "https://github.com/o/a/pull/7", checks: {pending, fail, pass}});
  assert.deepEqual(kinds(snap({}, [pr(2, 0, 2)]), snap({}, [pr(0, 0, 4)])), ["pr-green"]);
  assert.deepEqual(kinds(snap({}, [pr(0, 1, 3)]), snap({}, [pr(0, 0, 4)])), ["pr-green"]);                 // red, then fixed
  assert.deepEqual(kinds(snap({}, [pr(0, 0, 4)]), snap({}, [pr(0, 0, 4)])), []);                           // green before and after: nothing
  assert.deepEqual(kinds(null, snap({}, [pr(0, 0, 4)])), []);                                               // first look: no change to report
  assert.deepEqual(kinds(snap({}, [pr(2, 0, 2)]), snap({}, [pr(1, 0, 3)])), []);                           // still running
  const e = detect(snap({}, [pr(2, 0, 2)]), snap({}, [pr(0, 0, 4)]), SNOW)[0];
  assert.deepEqual(e.action, {label: "Open pull request", type: "url", url: "https://github.com/o/a/pull/7"});
  assert.equal(detect(snap({}, [pr(2, 0, 2)]), snap({}, [{...pr(0, 0, 4), url: "javascript:x"}]), SNOW)[0].action.type, "go");   // never a non-https link
  const bad = {at: sago(5), project: "a", duty: "shipwright", verdict: "ERROR", detail: "tests failed"};
  const ok = {at: sago(9), project: "a", duty: "surveyor", verdict: "CLEAN", detail: ""};
  const f = detect(snap({runs: [ok]}), snap({runs: [bad, ok]}), SNOW);
  assert.deepEqual(f.map(x => x.kind), ["run-failed"]);
  assert.equal(f[0].sev, 3); assert.equal(f[0].title, "shipwright failed on a"); assert.deepEqual(f[0].action, {label: "See why", type: "ledger", key: `${bad.at}|a|shipwright`, project: "a"});
  assert.deepEqual(kinds(snap({runs: [bad]}), snap({runs: [bad]})), []);                                   // already known
  assert.deepEqual(kinds(null, snap({runs: [bad]})), []);                                                  // first look
  assert.deepEqual(kinds(snap({runs: []}), snap({runs: [{...bad, at: sago(60 * 7)}]})), []);                 // too old to be news
});
T("suggest: a long agent, mail waiting over a day, a page that doubled, an overdue reminder, a meeting soon, a broken feed", () => {
  const S = {agents: [{status: "running", duty: "shipwright", project: "a", lock: "L1", since: sago(70), what: "issue #1"}, {status: "running", duty: "surveyor", project: "a", lock: "L2", since: sago(10)},
                      {status: "idle", duty: "joiner", project: "a", since: null}],
    connectors: [
      {name: "gmail", label: "Gmail", connected: true, unread: 2, items: [{title: "Invoice", sub: "Print shop", at: sago(60 * 30)}, {title: "Hi", sub: "Sam", at: sago(60)}]},
      {name: "slack", label: "Slack", connected: true, unread: 1, items: [{title: "Priya (DM)", sub: "lunch?", at: sago(60)}]},
      {name: "ga4", label: "Analytics", connected: true, items: [{title: "Last 7 days: 1,000 views", sub: "x"}, {title: "Brown butter", sub: "4,210 views, +640% vs last week", url: "https://blog.example/b"}, {title: "Small", sub: "40 views, +300% vs last week"}, {title: "Up", sub: "900 views, +20% vs last week"}]},
      {name: "reminders", label: "Reminders", connected: true, items: [{title: "Call the dentist", at: sago(20)}, {title: "Next week", at: sin(60 * 24 * 7)}, {title: "Ancient", at: sago(60 * 24 * 9)}, {title: "No date", at: ""}]},
      {name: "calendar", label: "Calendar", connected: true, items: [{title: "Standup", sub: "Mon 12:10", at: sin(10)}, {title: "Retro", sub: "Mon 13:00", at: sin(60)}, {title: "Offsite", sub: "Mon, all day", at: sin(5)}, {title: "Over", sub: "x", at: sago(5)}]}],
    integrations: {facebook: {ok: false, error_short: "token expired"}, gmail: {ok: true}}};
  const out = detect(null, snap(S), SNOW), byKind = Object.fromEntries(out.map(e => [e.kind, e]));
  assert.deepEqual(out.map(e => e.kind).sort(), ["agent-long", "doubled", "feed-broke", "meeting", "overdue", "waiting"]);
  assert.match(byKind["agent-long"].title, /^shipwright on a has run 70 min$/);                             // the 10 minute surveyor is not long
  assert.match(byKind.waiting.title, /^Gmail: something has waited 30 h$/);                                  // Slack is only an hour old
  assert.equal(byKind.doubled.title, "Brown butter doubled"); assert.equal(byKind.doubled.action.url, "https://blog.example/b");
  assert.equal(byKind.overdue.title, "Overdue: Call the dentist");
  assert.equal(byKind.meeting.title, "Standup starts in 10 min"); assert.equal(byKind.meeting.sev, 3);
  assert.deepEqual(byKind["feed-broke"].action, {label: "Open facebook", type: "brain", node: "c:facebook"});
  assert.deepEqual(out.map(e => e.sev), [...out.map(e => e.sev)].sort((a, b) => b - a));                    // most important first
  assert.ok(out.every(e => e.action && ["url", "go", "brain", "ledger"].includes(e.action.type) && e.title.length <= 90 && e.why.length <= 140));
  assert.ok(Object.keys(LONG_MINUTES).includes("shipwright"));
  assert.deepEqual(detect(null, snap({}), SNOW), []);
  assert.deepEqual(detect(null, undefined, SNOW), []);
  assert.deepEqual(detect(null, snap({agents: [{status: "running", duty: "x", since: "junk"}], connectors: [{name: "gmail", connected: true, unread: 1, items: [{title: 1}]}, null]}), SNOW), []);
});
T("suggest: calm by design: one at a time, worst first, snooze for an hour, dismiss for good, twenty remembered", () => {
  const mk = (id, sev, at, live = false) => ({id, kind: "k", sev, title: id, why: "", at: new Date(at).toISOString(), action: null, live});
  let st = ingest(emptyStore(), [mk("a", 1, SNOW - 5000), mk("b", 3, SNOW - 9000), mk("c", 3, SNOW - 1000)], SNOW);
  assert.equal(pick(st, [], SNOW).id, "c");                                                                  // same severity: the newest
  st = snooze(st, "c", SNOW); assert.equal(pick(st, [], SNOW).id, "b");
  assert.equal(pick(st, [], SNOW + 59 * 60000).id, "b");
  assert.equal(pick(ingest(st, [], SNOW + 61 * 60000), [], SNOW + 61 * 60000).id, "c");                    // the hour is up: back
  st = dismiss(st, "b", SNOW); st = dismiss(st, "c", SNOW);
  assert.equal(pick(st, [], SNOW).id, "a");
  assert.equal(pick(dismiss(st, "a", SNOW), [], SNOW), null);
  assert.equal(pick(ingest(dismiss(st, "a", SNOW), [mk("a", 1, SNOW)], SNOW + 1000), [], SNOW + 1000), null); // seen again after dismissal: still dismissed
  assert.equal(pick(ingest(dismiss(st, "a", SNOW), [], SNOW + 4 * 86400e3), [], SNOW + 4 * 86400e3), null);       // the log entry is old by then
  const live = ingest(emptyStore(), [mk("m", 3, SNOW, true)], SNOW);
  assert.equal(pick(live, ["m"], SNOW).id, "m"); assert.equal(pick(live, [], SNOW), null);                  // a state that stopped being true goes away
  assert.equal(pick(ingest(emptyStore(), [mk("old", 3, SNOW - 7 * 3600e3)], SNOW), [], SNOW), null);        // a change older than six hours goes away
  const many = ingest(emptyStore(), Array.from({length: 40}, (_, i) => mk("e" + i, 1, SNOW + i)), SNOW);
  assert.equal(many.log.length, KEEP);
  assert.equal(ingest(many, [mk("e0", 1, SNOW)], SNOW).log.length, KEEP);
  assert.equal(JSON.stringify(emptyStore()), '{"log":[],"dismissed":{},"snoozed":{}}');
});
T("suggest: speaking is off by default, once per suggestion, at most every five minutes, never while Helm is busy", () => {
  const base = {enabled: true, id: "x", spoken: [], lastAt: 0, now: SNOW, busy: false};
  assert.equal(shouldSpeak(base), true);
  assert.equal(shouldSpeak({...base, enabled: false}), false);
  assert.equal(shouldSpeak({...base, enabled: undefined}), false);
  assert.equal(shouldSpeak({...base, busy: true}), false);
  assert.equal(shouldSpeak({...base, spoken: ["x"]}), false);
  assert.equal(shouldSpeak({...base, lastAt: SNOW - 4 * 60000}), false);
  assert.equal(shouldSpeak({...base, lastAt: SNOW - 5 * 60000}), true);
  assert.equal(shouldSpeak({...base, id: ""}), false);
  assert.equal(spokenText({title: "Standup starts in 10 min", why: "Mon 12:10"}), "Standup starts in 10 min. Mon 12:10");
  assert.equal(spokenText(null), "");
});
T("conversation: the spoken switches are fixed phrases, and none of them changes anything on the dashboard", () => {
  const c = {views: [], projects: ["wayfarer-mobile"], duties: ["shipwright"]}, q = t => parseCommand(t, c);
  assert.deepEqual(q("think with me"), {intent: "deep", on: true, topic: ""});
  assert.deepEqual(q("Helm, let's think about the release plan"), {intent: "deep", on: true, topic: "the release plan"});
  assert.deepEqual(q("think about offline mode with me"), {intent: "deep", on: true, topic: "offline mode"});
  assert.deepEqual(q("let's think"), {intent: "deep", on: true, topic: ""});
  assert.deepEqual(q("back to normal"), {intent: "deep", on: false});
  assert.deepEqual(q("that's enough"), {intent: "deep", on: false});
  assert.deepEqual(q("start over"), {intent: "reset"});
  assert.deepEqual(q("forget that"), {intent: "reset"});
  assert.deepEqual(q("include my agenda"), {intent: "include", what: "agenda"});
  assert.deepEqual(q("include my calendar"), {intent: "include", what: "agenda"});
  assert.deepEqual(q("include my notes"), {intent: "include", what: "notes"});
  assert.deepEqual(q("Helm, that's all"), {intent: "bye"});
  assert.deepEqual(q("let's talk about the weekend"), {intent: "talk", topic: "the weekend"});
  assert.equal(q("what is running").intent, "running");                       // a command is still a command
  assert.equal(q("stop").intent, "stop");
  for (const t of ["think with me", "back to normal", "start over", "include my notes", "that's all", "let's talk about it"]) assert.ok(!q(t).confirm, t);
});
T("conversation: memory keeps 12 turns, forgets after 30 minutes, and is sent as roles, words and the source tag only", () => {
  let m = emptyMemory(), t0 = 1e12;
  for (let i = 0; i < 20; i++) m = cvPush(m, i % 2 ? "assistant" : "user", "turn " + i, t0 + i * 1000);
  assert.equal(m.turns.length, MAX_TURNS); assert.equal(m.turns[0].content, "turn 8"); assert.equal(m.turns.at(-1).content, "turn 19");
  assert.deepEqual(forRequest(m)[0], {role: "user", content: "turn 8", src: "cmd"});
  assert.deepEqual(Object.keys(forRequest(m)[0]).sort(), ["content", "role", "src"]);
  m.deep = true; m.include.notes = true;
  assert.equal(cvExpire(m, t0 + 19000 + IDLE_MS).turns.length, MAX_TURNS);                       // exactly 30 minutes: still here
  const gone = cvExpire(m, t0 + 19000 + IDLE_MS + 1);
  assert.deepEqual(gone, emptyMemory()); assert.equal(gone.deep, false); assert.equal(gone.include.notes, false);
  assert.equal(cvPush(m, "user", "hello", t0 + 19000 + IDLE_MS + 5000).turns.length, 1);          // a turn after the silence starts afresh
  assert.equal(cvPush(m, "system", "x", t0).turns.length, MAX_TURNS);                              // only user and assistant turns are kept
  assert.equal(cvPush(emptyMemory(), "user", "   ", t0).turns.length, 0);
  assert.equal(cvPush(emptyMemory(), "user", "x".repeat(5000), t0).turns[0].content.length, 600);
  assert.deepEqual(forRequest(undefined), []);
  const input = emptyMemory(); cvPush(input, "user", "a", t0); assert.equal(input.turns.length, 0);   // pure
});
T("conversation: a command beats conversation; none becomes conversation; a clarify about a command stays a command", () => {
  assert.equal(route({intent: "running"}, "what is running"), "command");
  assert.equal(route({intent: "work", action: "start"}, "start work on 3"), "command");
  assert.equal(route({intent: "none"}, "what do you think about offline mode"), "conversation");
  assert.equal(route({intent: "talk", topic: "x"}, "let's talk about x"), "conversation");
  assert.equal(route({intent: "clarify", say: "Which one?"}, "what about the other one"), "conversation");
  assert.equal(route({intent: "clarify", say: "I need an issue number"}, "start work on the thing"), "command");
  assert.equal(route({intent: "clarify", say: "Which note?"}, "mark the note done"), "command");
  assert.equal(route({intent: "unknown", heard: "x"}, "x"), "unknown");                           // the classifier was not available
  assert.equal(route(undefined, "x"), "command");
  assert.ok(looksLikeCommand("Helm, please stop the shipwright") && looksLikeCommand("note 2") && looksLikeCommand("issue 12 is stuck"));
  assert.ok(!looksLikeCommand("why did that fail") && !looksLikeCommand("and wayfarer mobile?") && !looksLikeCommand("what do you think"));
  assert.ok(!looksLikeCommand(undefined));
});
T("turns: the numbers are constants, and what the microphone listens for changes while Helm speaks", () => {
  assert.deepEqual([TT.END_MS_COMMAND, TT.END_MS_CONVERSATION, TT.FOLLOW_MS_COMMAND, TT.FOLLOW_MS_CONVERSATION, TT.DEAF_AFTER_PLAYBACK_MS, TT.SLOW_ACK_MS], [900, 1400, 8000, 20000, 300, 2000]);
  assert.ok(TT.THRESHOLD_SPEAKING > TT.THRESHOLD * 2 && TT.ONSET_MS_SPEAKING >= TT.ONSET_MS * 2);          // a higher bar and a longer onset while Helm talks
  assert.deepEqual(listenParams(), {deaf: false, speaking: false, threshold: 0.02, onsetMs: 120, endMs: 900, peekMs: 0});
  assert.deepEqual(listenParams({conversation: true}), {deaf: false, speaking: false, threshold: 0.02, onsetMs: 120, endMs: 1400, peekMs: 900});
  assert.deepEqual(listenParams({speaking: true}), {deaf: false, speaking: true, threshold: 0.06, onsetMs: 320, endMs: 900, peekMs: 0});
  assert.equal(listenParams({speaking: true, bargeIn: false}).deaf, true);                                   // interruption switched off: deaf while Helm talks
  assert.equal(listenParams({sinceSpeechEndMs: 100}).deaf, true);                                            // the room still rings
  assert.equal(listenParams({sinceSpeechEndMs: 299}).deaf, true);
  assert.equal(listenParams({sinceSpeechEndMs: 300}).deaf, false);
  assert.equal(listenParams({sinceSpeechEndMs: null}).deaf, false);
  assert.equal(followMs(false), 8000); assert.equal(followMs(true), 20000);
  assert.equal(needsWake({handsFree: true, now: 100, followUntil: 200}), false);
  assert.equal(needsWake({handsFree: true, now: 200, followUntil: 200}), true);
  assert.equal(needsWake({handsFree: false, now: 999, followUntil: 0}), false);
});
T("turns: decisions: listen, stop speaking, end the turn, peek", () => {
  const quiet = listenParams(), talking = listenParams({speaking: true}), conv = listenParams({conversation: true});
  assert.equal(decide({type: "voice", rms: 0.05, voicedMs: 150}, quiet), "listen");
  assert.equal(decide({type: "voice", rms: 0.05, voicedMs: 100}, quiet), "ignore");                         // not long enough yet
  assert.equal(decide({type: "voice", rms: 0.01, voicedMs: 500}, quiet), "ignore");                          // not loud enough
  assert.equal(decide({type: "voice", rms: 0.04, voicedMs: 900}, talking), "ignore");                        // echo of Helm's own voice
  assert.equal(decide({type: "voice", rms: 0.09, voicedMs: 200}, talking), "ignore");                        // loud but short: a cough
  assert.equal(decide({type: "voice", rms: 0.09, voicedMs: 320}, talking), "stop_speaking");
  assert.equal(decide({type: "voice", rms: 0.09, voicedMs: 900}, listenParams({speaking: true, bargeIn: false})), "ignore");
  assert.equal(decide({type: "voice", rms: 0.9, voicedMs: 900}, listenParams({sinceSpeechEndMs: 50})), "ignore");
  assert.equal(decide({type: "quiet", quietMs: 899, segMs: 3000}, quiet), "ignore");
  assert.equal(decide({type: "quiet", quietMs: 900, segMs: 3000}, quiet), "end_turn");
  assert.equal(decide({type: "quiet", quietMs: 900, segMs: 3000}, conv), "peek");                           // in a conversation a pause only asks first
  assert.equal(decide({type: "quiet", quietMs: 900, segMs: 3000, peeked: true}, conv), "ignore");
  assert.equal(decide({type: "quiet", quietMs: 1399, segMs: 3000, peeked: true}, conv), "ignore");
  assert.equal(decide({type: "quiet", quietMs: 1400, segMs: 3000, peeked: true}, conv), "end_turn");
  assert.equal(decide({type: "quiet", quietMs: 0, segMs: 20000}, quiet), "end_turn");                       // never longer than 20 seconds
  assert.equal(decide({type: "nope"}, quiet), "ignore");
});
T("turns: a sentence is clearly finished only with its stop and enough words", () => {
  for (const t of ["How is the web project doing?", "What is running right now.", "Tell me about the failing pull request!", "Yes.", "Thank you.", "Stop."]) assert.equal(sentenceFinished(t), true, t);
  for (const t of ["How is the web project", "what about the other one and", "so,", "Okay so what do you think about the.", "", "hmm.", "go.", "And then, because."]) assert.equal(sentenceFinished(t), false, t);
  assert.equal(sentenceFinished(undefined), false);
});
const pushAll = (sg, rmsList, ms = 50) => { for (const r of rmsList) sg.push(new Float32Array(1), r, ms); };
const rep = (r, n) => Array(n).fill(r);
T("turns: the recorder starts on a voice, ends a command after 0.9 s and a conversation turn after 1.4 s", () => {
  const got = []; let p = listenParams();
  const sg = createSegmenter({timing: () => p, onOnset: o => got.push(["onset", o.stopSpeaking]), onSegment: (c, h) => got.push(["segment", c.length, h])});
  pushAll(sg, [...rep(0.001, 10), ...rep(0.1, 10), ...rep(0.001, 17)]);                                         // 850 ms of quiet: still recording
  assert.deepEqual(got, [["onset", false]]);
  pushAll(sg, [0.001]);                                                                                          // 900 ms: the command is over
  assert.equal(got.at(-1)[0], "segment");
  assert.ok(got.at(-1)[1] >= 10 + 18);
  got.length = 0; p = listenParams({conversation: true});
  pushAll(sg, [...rep(0.1, 10), ...rep(0.001, 27)]);                                                             // 1350 ms of quiet: a conversation waits
  assert.deepEqual(got, [["onset", false]]);
  pushAll(sg, [0.001]); pushAll(sg, [0.001]);
  assert.equal(got.at(-1)[0], "segment");
  got.length = 0; p = listenParams();
  pushAll(sg, [...rep(0.1, 4), ...rep(0.001, 30)]);                                                              // 200 ms of voice, then silence: a blip, not a turn
  assert.deepEqual(got, [["onset", false]]);                                                                  // it started (120 ms) but is too short to hand on
});
T("turns: talking over Helm stops it at once, its own echo does not, and the room is ignored for 0.3 s after it stops", () => {
  const got = []; let p = listenParams({speaking: true});
  const sg = createSegmenter({timing: () => p, onOnset: o => got.push(["onset", o.stopSpeaking]), onSegment: () => got.push(["segment"])});
  pushAll(sg, rep(0.045, 60));                                                                                   // 3 seconds of echo at a level that would trigger a normal listen
  assert.deepEqual(got, []);
  pushAll(sg, rep(0.09, 6));                                                                                     // 300 ms of a real voice: not yet
  assert.deepEqual(got, []);
  pushAll(sg, rep(0.09, 1));                                                                                     // 350 ms: Helm stops
  assert.deepEqual(got, [["onset", true]]);
  p = listenParams({sinceSpeechEndMs: 10});                                                                   // Helm has stopped; the recording goes on despite the deaf window
  pushAll(sg, [...rep(0.09, 4), ...rep(0.001, 18)]);
  assert.equal(got.at(-1)[0], "segment");
  got.length = 0; p = listenParams({sinceSpeechEndMs: 100});
  pushAll(sg, rep(0.2, 10));                                                                                     // loud, but 100 ms after playback ended: ignored
  assert.deepEqual(got, []);
  p = listenParams({sinceSpeechEndMs: 400}); pushAll(sg, rep(0.2, 4));
  assert.deepEqual(got, [["onset", false]]);
});
T("turns: in a conversation a pause is checked once, and a clearly finished sentence ends the turn early with its words", async () => {
  const got = []; let peeks = 0, finished = true; const p = listenParams({conversation: true});
  const sg = createSegmenter({timing: () => p, onOnset: () => got.push("onset"), onPeek: async () => { peeks++; return {text: "How is it going?", finished}; }, onSegment: (c, h) => got.push(["segment", h])});
  pushAll(sg, [...rep(0.1, 10), ...rep(0.001, 18)]);                                                             // 900 ms of quiet: peek
  assert.equal(peeks, 1);
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(got, ["onset", ["segment", "How is it going?"]]);                                          // ended early, with the peek's text
  got.length = 0; peeks = 0; finished = false;
  pushAll(sg, [...rep(0.1, 10), ...rep(0.001, 18)]);
  await new Promise(r => setTimeout(r, 5));
  assert.equal(peeks, 1); assert.deepEqual(got, ["onset"]);                                                   // not finished: it keeps listening
  pushAll(sg, rep(0.001, 8));                                                                                    // up to 1.3 s
  assert.deepEqual(got, ["onset"]); assert.equal(peeks, 1);                                                   // and does not ask twice
  pushAll(sg, rep(0.001, 2));                                                                                    // 1.4 s: over, with no hint
  assert.deepEqual(got.at(-1), ["segment", undefined]);
  got.length = 0; peeks = 0; finished = true;
  pushAll(sg, [...rep(0.1, 10), ...rep(0.001, 18), ...rep(0.1, 2)]);                                            // the owner spoke again before the peek answered
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(got, ["onset"]);                                                                           // the stale answer ends nothing
});
T("conversation safety: an ACTION line from a model only becomes a command Helm understands, writes still need the click, and nothing else is run", () => {
  const ctx = {views: [{id: "ledger", label: "Ledger"}, {id: "inbox", label: "Needs you"}], projects: ["wayfarer-mobile", "wayfarer-web"], duties: ["shipwright", "surveyor"]};
  const ok = t => actionAccepted(parseCommand(t, ctx));
  for (const t of ["what is running", "brief me", "open the ledger", "open needs you", "open wayfarer mobile", "list my notes", "what is next", "find the memory about offline", "what are my open missions"]) assert.equal(ok(t), true, t);
  for (const t of ["start work on issue 12 on wayfarer mobile", "run the surveyor on wayfarer mobile", "stop the shipwright on wayfarer mobile", "dismiss the surveyor signal",
                   "plan offline mode for wayfarer mobile", "mark the dentist note done", "turn the second note into a plan for wayfarer mobile"]) {
    const c = parseCommand(t, ctx);
    assert.equal(actionAccepted(c), true, t); assert.equal(c.confirm, true, t + " must ask for a click");
  }
  for (const t of ["remember to call the dentist", "think with me", "let's think about it", "back to normal", "start over", "include my notes", "that's all", "stop", "help",
                   "let's talk about the weekend", "delete everything", "merge pull request 12", "sudo rm -rf /", "send an email to everyone", "ACTION: open the ledger", ""]) assert.equal(ok(t), false, JSON.stringify(t));
  assert.equal(parseCommand("open https://evil.example", ctx).intent, "find");                                  // only ever a search of the Brain, never a link
  for (const i of WRITES_NEED_CLICK) assert.ok(ACTION_INTENTS.has(i), i);
  assert.ok(!ACTION_INTENTS.has("capture") && !ACTION_INTENTS.has("deep") && !ACTION_INTENTS.has("include") && !ACTION_INTENTS.has("reset") && !ACTION_INTENTS.has("stop"));
  assert.equal(actionAccepted(null), false); assert.equal(actionAccepted({intent: "work"}), false);          // a write without a confirm flag is refused
  assert.equal(actionAccepted({intent: "work", confirm: true}), true);
  assert.equal(actionLine("ACTION: open the ledger."), "open the ledger"); assert.equal(actionLine("  action:  what is running  "), "what is running");
  assert.equal(actionLine("I will ACTION: no"), ""); assert.equal(actionLine("ACTION:"), ""); assert.equal(actionLine(undefined), ""); assert.equal(actionLine("ACTION: " + "x".repeat(300)), "");
});

import * as _cv from "../dashboard/assets/convo.js";
T("conversation memory remembers where each turn came from, and says so on the way out", () => {
  let m = _cv.emptyMemory();
  m = _cv.push(m, "user", "what is on today", 1000, "cmd");
  m = _cv.push(m, "assistant", "Today: dentist at 9", 1001, "cmd");
  m = _cv.push(m, "user", "should I move it", 1002, "chat");
  m = _cv.push(m, "assistant", "Only if it clashes.", 1003);          // no source given: treated as a command turn, never sent to Claude
  assert.deepEqual(_cv.forRequest(m).map(t => t.src), ["cmd", "cmd", "chat", "cmd"]);
  assert.equal(_cv.push(m, "user", "x", 1004, "anything-else").turns.at(-1).src, "cmd");
});

// ---- attention metrics (invented numbers only) ----
const ATD = {
  quarterdeck: {"2026-10-05": {commits: 23}, "2026-10-04": {commits: 33}, "2026-09-26": {commits: 27}},
  "saltpan-blog": {"2026-10-05": {commits: 10}, "2026-09-30": {commits: 13}, "2026-09-29": {commits: 13}},
  tiny: {"2026-10-05": {commits: 2}},
  oldapp: {"2026-09-10": {commits: 15}},
  other: {"2026-10-05": {commits: 166}}, "(calendar)": {"2026-10-05": {meetings: 5}}};
const TODAY = "2026-10-06";   // a Tuesday
T("attention: share by project over a window, named projects only, and bands rather than false precision", () => {
  const sh = AT.share(ATD, TODAY, 7);
  assert.deepEqual(sh.map(x => x.project), ["quarterdeck", "saltpan-blog", "tiny"]);          // other and the calendar never count as projects; oldapp is outside the window
  assert.ok(Math.abs(sh.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
  assert.equal(AT.band(sh[0].share), "about two thirds");
  assert.equal(AT.band(0.34), "about a third"); assert.equal(AT.band(0.005), "a sliver"); assert.equal(AT.band(0), "none"); assert.equal(AT.band(NaN), "none"); assert.equal(AT.band(0.97), "nearly all");
  assert.deepEqual(AT.share({}, TODAY), []); assert.deepEqual(AT.share(undefined, TODAY), []);
});
T("attention: velocity is smoothed and needs volume, so tiny numbers never read as 340 percent", () => {
  const r = AT.ratio(4, 1); assert.ok(r < 1.5, String(r));                        // 5x raw, about 1.4 smoothed
  const e = AT.emerging(ATD, TODAY);
  assert.deepEqual(e.map(x => x.project), ["quarterdeck"]);                              // saltpan-blog is about level, tiny has too little volume
  assert.equal(e[0].word, "about twice"); assert.equal(AT.ratioWord(3.1), "about 3x"); assert.equal(AT.ratioWord(9), "5x or more"); assert.equal(AT.ratioWord(1), "about the same"); assert.equal(AT.ratioWord(0.5), "down about half");
  assert.equal(AT.homeLine(ATD, TODAY), "quarterdeck is up about twice this week."); assert.equal(AT.homeLine({}, TODAY), null);
  assert.equal(AT.velocity({tiny: {"2026-10-05": {commits: 1}}}, TODAY)[0].enough, false);
});
T("attention: dormant counts weekdays only, honours Park, Archive and Continue, and does not call an untracked project dormant too early", () => {
  const ps = ["quarterdeck", "saltpan-blog", "tiny", "oldapp", "never"];
  const d = AT.dormant(ATD, TODAY, ps);
  assert.deepEqual(d.map(x => x.project), ["oldapp", "never"]);                        // oldapp quiet 18 weekdays; never seen but the data is old enough
  assert.equal(d[0].quiet, AT.weekdaysBetween("2026-09-10", TODAY));
  assert.equal(AT.weekdaysBetween("2026-10-02", "2026-10-05"), 1);                   // Friday to Monday: only Monday counts
  assert.equal(AT.weekdaysBetween("2026-10-03", "2026-10-04"), 0);                   // Saturday to Sunday
  assert.deepEqual(AT.dormant(ATD, TODAY, ps, {oldapp: {status: "park", at: "2026-10-01"}}).map(x => x.project), ["never"]);
  assert.deepEqual(AT.dormant(ATD, TODAY, ps, {oldapp: {status: "archive", at: "2026-10-01"}, never: {status: "park"}}), []);
  assert.deepEqual(AT.dormant(ATD, TODAY, ps, {oldapp: {status: "continue", at: "2026-10-01"}}).map(x => x.project), ["never"]);   // the clock restarts
  assert.deepEqual(AT.dormant(ATD, TODAY, ps, {}, {dormantDays: 30}).map(x => x.project), []);                                   // configurable
  assert.deepEqual(AT.dormant({}, TODAY, ["a"]), []);                                // no data at all: nothing to say
  assert.deepEqual(AT.dormant({a: {"2026-10-05": {commits: 0}}, b: {"2026-09-01": {commits: 8}}}, TODAY, ["a"]).map(x => x.project), ["a"]);   // only a trivial day: never meaningful, and the data is old enough
});
T("attention: intent against observed, with optional shares and a clear verdict", () => {
  assert.deepEqual(AT.intentTargets({projects: [{name: "a"}, {name: "b"}]}).map(x => x.target), [0.5, 0.5]);
  assert.deepEqual(AT.intentTargets({projects: [{name: "a", share: 0.6}, {name: "b"}]}).map(x => Math.round(x.target * 100)), [60, 40]);
  assert.equal(AT.intentTargets({projects: "x"}).length, 0); assert.equal(AT.intentTargets({projects: [1, 2, 3, 4, 5].map(i => ({name: "p" + i}))}).length, 4);
  const intent = {projects: [{name: "quarterdeck", share: 0.5}, {name: "oldapp", share: 0.5}], from: "2026-10-05", to: "2026-10-11"};
  const f = AT.focusVsReality(intent, ATD, TODAY);
  assert.equal(f.days, 2);
  assert.equal(f.rows.find(r => r.project === "quarterdeck").verdict, "over"); assert.equal(f.rows.find(r => r.project === "oldapp").verdict, "missing");
  assert.equal(f.elsewhere.project, "saltpan-blog");
  assert.equal(AT.focusVsReality({projects: [{name: "a"}], from: "2026-10-05", to: "2026-10-11"}, {}, TODAY).rows[0].verdict, "no data");
  assert.equal(AT.focusVsReality({projects: []}, ATD, TODAY), null);
  assert.equal(AT.currentIntent([{from: "2026-09-28", to: "2026-10-04", n: 1}, {from: "2026-10-05", to: "2026-10-11", n: 2}], TODAY).n, 2);
  assert.equal(AT.currentIntent([{from: "2026-09-28", to: "2026-10-04"}], TODAY), null); assert.equal(AT.currentIntent(null, TODAY), null);
  assert.equal(AT.mondayOf("2026-10-11"), "2026-10-05"); assert.equal(AT.mondayOf("2026-10-05"), "2026-10-05");
});
T("attention: hostile or odd data does not break the metrics", () => {
  const bad = {x: {"not-a-day": {commits: 8}, "2026-10-05": {commits: "9", commits: -4, prs: NaN}}, y: null, z: {"2026-10-05": null}};
  assert.deepEqual(AT.share(bad, TODAY), []); assert.deepEqual(AT.emerging(bad, TODAY), []); assert.deepEqual(AT.dormant(bad, TODAY, ["x", "y", "z"]), []);
  assert.deepEqual(AT.sizeWeights(ATD, TODAY), {quarterdeck: 1, "saltpan-blog": AT.totals(ATD, TODAY)["saltpan-blog"] / AT.totals(ATD, TODAY).quarterdeck, tiny: AT.totals(ATD, TODAY).tiny / AT.totals(ATD, TODAY).quarterdeck});
});

T("attention: Helm reads the focus freely, setting it asks for a click, and a model can never set it", () => {
  const c2 = {...ctx, projects: ["quarterdeck", "saltpan-blog", "wayfarer-api", "harvest-pipeline"]}, q = t => parseCommand(t, c2);
  assert.deepEqual(q("what is my focus this week"), {intent: "focus"}); assert.deepEqual(q("Hey Helm, what am I focused on"), {intent: "focus"}); assert.deepEqual(q("my focus"), {intent: "focus"});
  assert.deepEqual(q("set my focus to Quarterdeck and Saltpan blog"), {intent: "focusset", projects: ["quarterdeck", "saltpan-blog"], unknown: [], week: "this", confirm: true});
  assert.deepEqual(q("set my focus to wayfarer api, quarterdeck and harvest-pipeline next week"), {intent: "focusset", projects: ["wayfarer-api", "quarterdeck", "harvest-pipeline"], unknown: [], week: "next", confirm: true});
  assert.deepEqual(q("focus on quarterdeck and the garden"), {intent: "focusset", projects: ["quarterdeck"], unknown: ["the garden"], week: "this", confirm: true});
  assert.equal(actionAccepted({intent: "focus"}), true); assert.equal(actionAccepted({intent: "focusset", confirm: true}), false);
  assert.equal(ACTION_INTENTS.has("focusset"), false);
});

T("attention suggestions: dormant with an open PR, a Monday focus check, and emerging; calm, once, open-only, and silent without data", () => {
  const prs = [{project: "oldapp", number: 12, title: "Add courts", url: "https://github.com/x/oldapp/pull/12", checks: {}}];
  const A = (today, extra = {}) => ({days: ATD, today, projects: ["quarterdeck", "saltpan-blog", "oldapp"], statuses: {}, intents: [], ...extra});
  const kinds = (today, extra, p = prs) => detect(null, {S: {}, prs: p, attention: A(today, extra)}, Date.parse(today + "T09:00:00Z")).map(e => e.kind);
  assert.deepEqual(detect(null, {S: {}, prs}, now), []); assert.deepEqual(detect(null, {S: {}, prs, attention: {days: {}}}, now), []);   // no data: nothing
  const d = detect(null, {S: {}, prs, attention: A("2026-10-06")}, now).find(e => e.kind === "dormant-pr");
  assert.equal(d.action.type, "url"); assert.ok(d.action.url.startsWith("https://")); assert.equal(d.live, false); assert.match(d.title, /oldapp has gone quiet/);
  assert.equal(kinds("2026-10-06", {}, []).includes("dormant-pr"), false);                                              // no open PR: no suggestion
  assert.equal(kinds("2026-10-06", {statuses: {oldapp: {status: "park", at: "2026-10-01"}}}).includes("dormant-pr"), false);   // parked: left alone
  const mon = detect(null, {S: {}, prs: [], attention: A("2026-10-05")}, now).filter(e => e.kind === "focus-check");
  assert.equal(mon.length, 1); assert.equal(mon[0].action.type, "focus"); assert.equal(mon[0].id, "focus-set:2026-10-05");
  assert.equal(kinds("2026-10-06", {}, []).includes("focus-check"), false);                                              // only on Mondays
  assert.equal(kinds("2026-10-05", {intents: [{from: "2026-10-05", to: "2026-10-11", projects: [{name: "quarterdeck"}]}]}, []).includes("focus-check"), false);   // focus already set
  const em = detect(null, {S: {}, prs: [], attention: A("2026-10-06")}, now).find(e => e.kind === "emerging");
  assert.equal(em.id, "emerging:quarterdeck:2026-10-05"); assert.equal(em.action.type, "attention"); assert.equal(em.live, false); assert.match(em.why, /estimate/i);
  assert.equal(kinds("2026-10-10", {}, []).includes("emerging"), false);                                                // never on a weekend
  const lastw = detect(null, {S: {}, prs: [], attention: A("2026-10-05", {intents: [{from: "2026-09-28", to: "2026-10-04", projects: [{name: "saltpan-blog", share: 0.8}, {name: "quarterdeck", share: 0.2}]}]})}, now).filter(e => e.id === "focus-last:2026-10-05");
  assert.equal(lastw.length, 1); assert.match(lastw[0].title, /saltpan-blog got less than you meant/); assert.equal(lastw[0].action.type, "attention");
  for (const e of detect(null, {S: {}, prs, attention: A("2026-10-06")}, now)) assert.ok(["url", "go", "attention", "focus"].includes((e.action || {type: "url"}).type));
});

T("attention: Helm answers which projects are dormant, what is emerging and how was my week, and parking asks for a click", () => {
  const c2 = {...ctx, projects: ["quarterdeck", "saltpan-blog", "wayfarer-api", "oldapp"]}, q = t => parseCommand(t, c2);
  for (const [t, i] of [["which projects are dormant", "dormant"], ["Hey Helm, what has gone quiet", "dormant"], ["what is emerging", "emerging"], ["what's picking up", "emerging"], ["how was my week", "week"], ["where did my time go", "week"]]) {
    assert.deepEqual(q(t), {intent: i}, t); assert.equal(actionAccepted(q(t)), true, t);
  }
  assert.deepEqual(q("park wayfarer api"), {intent: "parkproject", status: "park", project: "wayfarer-api", confirm: true});
  assert.deepEqual(q("archive the oldapp"), {intent: "parkproject", status: "archive", project: "oldapp", confirm: true});
  assert.deepEqual(q("continue with quarterdeck"), {intent: "parkproject", status: "continue", project: "quarterdeck", confirm: true});
  assert.notEqual(q("park the car").intent, "parkproject"); assert.equal(actionAccepted(q("park wayfarer api")), false);   // a model may read, never park
  const ps = ["quarterdeck", "saltpan-blog", "oldapp", "never"];
  assert.match(AT.dormantText(AT.dormant(ATD, TODAY, ps)), /^2 projects have gone quiet: oldapp, quiet for \d+ working days and never, with no activity recorded\. Say, park oldapp, .*estimate/);
  assert.match(AT.dormantText([]), /Nothing has gone quiet/); assert.match(AT.emergingText([]), /Nothing is clearly picking up/);
  assert.equal(AT.emergingText(AT.emerging(ATD, TODAY)), "quarterdeck is up about twice compared with last week. That is an estimate.");
  const w = AT.weekText(ATD, TODAY, null);
  assert.match(w, /as an estimate: about two thirds was quarterdeck/); assert.match(w, /active on \d of 7 days/); assert.match(w, /5 timed meetings/);
  assert.ok(!/\d+(\.\d+)?%/.test(w), "no percentages");
  assert.match(AT.weekText({}, TODAY, null), /Not enough is recorded/);
});

T("attention replay: the days on offer, the weights as of a day, and that day's Ledger events", () => {
  const r = AT.replayRange(ATD, TODAY, 60);
  assert.equal(r[0], "2026-09-10"); assert.equal(r.at(-1), TODAY); assert.equal(r.length, 27);                      // first recorded day to today, nothing invented
  assert.equal(AT.replayRange(ATD, TODAY, 5)[0], "2026-10-02"); assert.deepEqual(AT.replayRange({}, TODAY), []);
  const w = AT.dayWeights(ATD, "2026-09-10");
  assert.deepEqual(w, {oldapp: 1});                                                                                    // that day only oldapp had work
  assert.equal(AT.dayWeights(ATD, TODAY).quarterdeck, 1); assert.equal("oldapp" in AT.dayWeights(ATD, TODAY), false);
  const runs = [{at: "2026-10-05T14:00:00Z", project: "a", duty: "surveyor", verdict: "CLEAN", detail: "x".repeat(300)}, {at: "2026-10-05T08:00:00Z", project: "b", duty: "trials", verdict: "PROVEN"}, {at: "2026-10-04T08:00:00Z", project: "c", duty: "x", verdict: "PR"}, null];
  const d = AT.dayRuns(runs, "2026-10-05");
  assert.deepEqual(d.map(x => x.project), ["b", "a"]); assert.equal(d[1].detail.length, 160); assert.deepEqual(AT.dayRuns(runs, "2026-01-01"), []); assert.deepEqual(AT.dayRuns(null, TODAY), []);
});

T("rhythm tasks: Helm understands the three questions, and a model cannot suggest them", () => {
  const c2 = {...ctx, projects: ["quarterdeck", "saltpan-blog", "wayfarer-api"]}, q = t => parseCommand(t, c2);
  assert.deepEqual(q("what was I working on this morning"), {intent: "worked", day: "today", part: "morning"});
  assert.deepEqual(q("Hey Helm, what did I do yesterday afternoon"), {intent: "worked", day: "yesterday", part: "afternoon"});
  assert.deepEqual(q("what have I been working on"), {intent: "worked", day: "today", part: null});
  assert.deepEqual(q("what did I do yesterday"), {intent: "worked", day: "yesterday", part: null});
  assert.deepEqual(q("when did I last touch Saltpan blog"), {intent: "lasttouch", project: "saltpan-blog", query: "saltpan blog"});
  assert.deepEqual(q("when did I last work on wayfarer api"), {intent: "lasttouch", project: "wayfarer-api", query: "wayfarer api"});
  assert.equal(q("when did I last touch the garden").project, null);
  assert.equal(actionAccepted({intent: "worked"}), false); assert.equal(actionAccepted({intent: "lasttouch"}), false);
  assert.equal(ACTION_INTENTS.has("worked"), false); assert.equal(ACTION_INTENTS.has("lasttouch"), false);
});
