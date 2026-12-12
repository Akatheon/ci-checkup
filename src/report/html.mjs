import { KIT, nextStep } from "../config.mjs";
import { day, dollars, duration, escapeHtml as e, integer, percent, short } from "../core/format.mjs";
import { closingLine } from "../core/metrics.mjs";
import { LIST_PRICE_CHECKED, LIST_PRICE_SOURCE } from "../core/pricing.mjs";
import { findings } from "./findings.mjs";

/** The slowest path's segments, in the order they happen. Test steps carry the one accent; the rest are greys. */
export const SEGMENTS = [
  { key: "before", label: "Waiting for the run to start", color: "#334155" },
  { key: "machine", label: "Waiting for a machine", color: "#f59e0b" },
  { key: "setup", label: "Steps before the tests", color: "#64748b" },
  { key: "tests", label: "Test steps", color: "#38bdf8" },
  { key: "after", label: "Steps after the tests", color: "#94a3b8" },
  { key: "nontest", label: "Jobs that ran no tests", color: "#cbd5e1" },
  { key: "other", label: "Waits between jobs and steps", color: "#1e293b" },
];

/** How many pushes the report shows before "show all". */
const PUSHES_SHOWN = 10;

const link = (url, text, cls = "") => (url ? `<a${cls ? ` class="${cls}"` : ""} href="${e(url)}">${text}</a>` : cls ? `<div class="${cls}">${text}</div>` : text);

/** The Akatheon seal, drawn inline so the report loads nothing from the network. */
const SEAL = `<svg class="seal" viewBox="0 0 48 48" width="30" height="30" aria-hidden="true"><defs><linearGradient id="aurora" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse"><stop stop-color="#c4b5ff"/><stop offset=".5" stop-color="#7cc4ff"/><stop offset="1" stop-color="#4ef0c8"/></linearGradient></defs><circle cx="24" cy="24" r="22.25" fill="none" stroke="url(#aurora)" stroke-width="1.6"/>${Array.from(
  { length: 24 },
  (_, i) => `<line x1="24" y1="3.6" x2="24" y2="6.4" stroke="url(#aurora)" stroke-width="1.3" stroke-linecap="round" transform="rotate(${i * 15} 24 24)"/>`,
).join("")}<circle cx="24" cy="24" r="15.5" fill="url(#aurora)" fill-opacity=".14" stroke="url(#aurora)" stroke-width="1.6"/><path d="M18.4 27.9C22.8 25.6 28.6 24.6 34.6 20.9 31.4 25.9 26.4 28.2 20.8 28.9 19.8 29 19 28.7 18.4 27.9Z" fill="url(#aurora)"/><path d="M14.6 31.4C18.6 27.2 21.8 21.4 24 13.8 24.8 19 23.6 24.6 20.2 29.6 18.8 31.6 16.6 32.2 14.6 31.4Z" fill="#f8fafc"/><path d="M24 13.8C25.8 19.8 28.4 25.8 32.8 30.6 30.2 31.4 27.6 30.4 26.2 28 24.6 25.2 24 19.8 24 13.8Z" fill="#f8fafc"/></svg>`;

function pathBar(summary) {
  const total = Object.values(summary.path).reduce((a, b) => a + b, 0);
  if (total <= 0) return "";
  const parts = SEGMENTS.map((s) => ({ ...s, value: summary.path[s.key], share: summary.path[s.key] / total })).filter((s) => s.value > 0);
  const bar = parts
    .map((s) => `<span class="seg seg-${s.key}" style="flex:${s.share.toFixed(4)};background:${s.color}" title="${e(s.label)}: ${percent(s.share)}"></span>`)
    .join("");
  const legend = parts
    .map((s) => `<li class="${s.key === "tests" ? "is-tests" : ""}"><i style="background:${s.color}"></i><span>${e(s.label)}</span><b>${percent(s.share)}</b></li>`)
    .join("");
  return `<div class="bar" role="img" aria-label="Where pull-request wait went on the slowest path">${bar}</div><ul class="legend">${legend}</ul>`;
}

function runnersTable(summary) {
  const m = summary.minutes;
  const lanes = summary.machineWait.byLane ?? [];
  const priced = summary.repo.private;
  const unpricedMinutes = Object.values(m.unpriced).reduce((a, b) => a + b, 0);
  // A lane GitHub billed nothing for and that never waited says nothing: leave it out.
  const shown = lanes.filter((l) => !(l.lane === "Other runners" && unpricedMinutes === 0 && !l.p90));
  const rows = shown.map((l) => {
    const minutes = l.lane === "Self-hosted" ? m.selfHosted : l.lane === "Other runners" ? unpricedMinutes : (m.byOs[l.lane] ?? null);
    return `<tr><td>${e(l.lane)}${l.lane === "Other runners" ? " <small>(no list price used)</small>" : ""}</td><td class="n jobs">${integer(l.n)}</td><td class="n">${duration(l.median)}</td><td class="n${l.p90 >= 60 ? " warn" : ""}">${duration(l.p90)}</td><td class="n mins">${minutes === null ? "" : integer(minutes)}</td></tr>`;
  });
  return `<div class="scroll"><table class="lanes"><thead><tr><th>Runner lane</th><th class="n jobs">Jobs</th><th class="n">Half started within</th><th class="n">Slowest 10% waited</th><th class="n mins">Minutes</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
  <p class="note">${integer(m.billed)} billed runner minutes in all, every job and attempt.${priced ? ` ${dollars(m.dollars)} at GitHub's list price for standard hosted runners (${e(LIST_PRICE_CHECKED)}, <a href="${LIST_PRICE_SOURCE}">source</a>); your contract may differ.` : " Standard hosted runners cost nothing in public repositories, so no dollar figure is shown."}</p>`;
}

function pushRow(p) {
  return `<tr><td class="nowrap">${day(p.startedAt)}</td><td>${link(p.url, `<code>${e(short(p.sha))}</code>`)}${p.pr ? ` <small>#${p.pr}</small>` : ""}</td><td class="n">${duration(p.wait)}</td><td class="n tsteps">${duration(p.path.tests)}</td><td class="path">${p.chain.map((j) => link(j.url, e(j.name))).join(' <span class="arrow">&rsaquo;</span> ')}</td><td><span class="result ${p.failed ? "failed" : "passed"}">${p.failed ? "failed" : "passed"}</span>${p.ranTests ? "" : " <small>(no tests)</small>"}</td></tr>`;
}

const PUSH_HEAD = `<thead><tr><th>Day</th><th>Commit</th><th class="n">Wait</th><th class="n tsteps">Test steps</th><th class="path">Slowest path</th><th>Result</th></tr></thead>`;

/** Where the report's button goes: the site's start page, tagged so the site can count checkups that led there. */
export function offerUrl(isPrivate) {
  const url = new URL(KIT.start);
  url.searchParams.set("utm_source", "ci-checkup");
  url.searchParams.set("utm_medium", "report");
  url.searchParams.set("utm_campaign", "checkup");
  url.searchParams.set("utm_content", isPrivate ? "private" : "public");
  return url.href;
}

export function renderHtml(summary, { generatedAt = new Date().toISOString() } = {}) {
  const s = summary;
  const priv = s.repo.private;
  const enough = s.wait.n >= 5;
  const excluded = Object.entries(s.excluded)
    .map(([why, n]) => `${n} ${e(why)}`)
    .join(", ");
  const found = findings(s).slice(0, 4);
  const topJobs = s.jobs
    .slice(0, 6)
    .map((j) => `<tr><td>${link(j.url, e(j.name))}</td><td class="n">${duration(j.median)}</td><td class="n">${duration(j.p90)}</td><td class="n runs">${j.n}</td></tr>`)
    .join("");
  const steps = s.testStepsCounted.length
    ? s.testStepsCounted
        .slice(0, 12)
        .map((t) => `<li><code>${e(t.name)}</code><small>${t.n}</small></li>`)
        .join("")
    : `<li class="none">No step on the slowest path matched the test pattern. Re-run with <code>--test-steps</code> and your step's name.</li>`;
  const slowest = [...s.pushes].sort((a, b) => b.wait - a.wait).slice(0, PUSHES_SHOWN);
  const all = s.pushes.map(pushRow).join("");

  const minutesKpi = priv
    ? `<b>${dollars(s.minutes.dollars)}</b><span>at GitHub list price, ${integer(s.minutes.billed)} runner minutes</span>`
    : `<b>${integer(s.minutes.billed)}</b><span>runner minutes, every job and attempt</span>`;

  const findingsHtml = found.length
    ? `<section class="findings" aria-labelledby="found-h"><h2 id="found-h">What the checkup found</h2><ol>${found
        .map(
          (f) =>
            `<li class="finding tone-${f.tone}"><span class="tag">${e(f.label)}</span><div><p class="f-title">${e(f.title)}</p><p class="f-detail">${e(f.detail)} ${link(f.url, e(f.link), "f-link")}</p></div></li>`,
        )
        .join("")}</ol></section>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>CI checkup: ${e(s.repo.name)}</title>
<style>
:root{color-scheme:light;--obsidian:#04060a;--slate2:#111a2b;--hair:rgba(255,255,255,.09);--ink:#f8fafc;--ink2:#cbd5e1;--mute:#94a3b8;--cyan:#38bdf8;--amber:#f59e0b;--crimson:#f43f5e;
--paper:#f6f7f9;--card:#fff;--text:#0b1324;--text2:#334155;--soft:#5b6779;--line:#e2e7ee;--cyan-ink:#0369a1;--amber-ink:#b45309;--crimson-ink:#be123c;--emerald-ink:#047857;
--sans:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--text);font:15px/1.55 var(--sans)}
a{color:var(--cyan-ink);text-underline-offset:3px;text-decoration-thickness:1px}
a:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;border-radius:4px}
.wrap{max-width:1240px;margin:0 auto;padding:0 32px}
.top{background:var(--obsidian);color:var(--ink);background-image:radial-gradient(900px 420px at 8% -10%,rgba(56,189,248,.16),transparent 60%),radial-gradient(700px 360px at 100% 0%,rgba(196,181,255,.10),transparent 60%)}
.top a{color:var(--ink)}
.brand{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:22px 0 0}
.brand .mark{display:flex;align-items:center;gap:11px;font-weight:600;letter-spacing:-.01em;font-size:15px;text-decoration:none}
.brand .mark small{display:block;color:var(--mute);font-weight:400;font-size:12.5px;letter-spacing:0}
.brand .ro{color:var(--mute);font-size:12.5px;text-align:right}
.hero{padding:44px 0 26px;max-width:980px}
.hero h1{margin:0;font-size:clamp(28px,3.6vw,46px);line-height:1.12;letter-spacing:-.025em;font-weight:650}
.hero h1 .num{font-variant-numeric:tabular-nums;color:var(--cyan);white-space:nowrap}
.hero h1 .repo{color:var(--ink2);text-decoration:none;border-bottom:1px solid rgba(255,255,255,.22)}
.hero p{margin:14px 0 0;color:var(--ink2);font-size:17px;max-width:780px}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--hair);border:1px solid var(--hair);border-radius:14px;overflow:hidden;margin:6px 0 0}
.kpi{background:rgba(11,16,27,.92);padding:16px 18px 15px;display:block;text-decoration:none}
a.kpi:hover{background:var(--slate2)}
.kpi b{display:block;font:600 30px/1.1 var(--mono);letter-spacing:-.03em;color:var(--ink);font-variant-numeric:tabular-nums}
.kpi.is-tests b{color:var(--cyan)}
.kpi span{display:block;color:var(--mute);font-size:13px;margin-top:6px}
.wait{padding:26px 0 34px}
.wait h2{font-size:13px;font-weight:600;color:var(--ink2);margin:0 0 10px;letter-spacing:0}
.bar{display:flex;height:30px;border-radius:8px;overflow:hidden;gap:2px;background:var(--obsidian)}
.seg{min-width:2px}
.seg-tests{box-shadow:0 0 22px rgba(56,189,248,.55)}
.legend{list-style:none;margin:12px 0 0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px 22px;font-size:13px;color:var(--ink2)}
.legend li{display:flex;align-items:center;gap:8px;min-width:0}
.legend i{width:11px;height:11px;border-radius:3px;flex:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}
.legend b{margin-left:auto;font:600 13px var(--mono);color:var(--ink)}
.legend .is-tests,.legend .is-tests b{color:var(--cyan)}
.fine{margin:16px 0 0;color:var(--mute);font-size:12.5px}
main.wrap{padding-top:34px;padding-bottom:10px}
h2{font-size:17px;letter-spacing:-.01em;margin:0 0 12px}
.findings ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.finding{display:flex;gap:14px;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--soft);border-radius:12px;padding:14px 16px}
.finding .tag{flex:none;font:600 11.5px/1 var(--mono);padding:5px 7px;border-radius:6px;background:#eef2f7;color:var(--text2);height:fit-content;margin-top:2px}
.tone-run{border-left-color:var(--cyan)}.tone-run .tag{background:#e0f2fe;color:var(--cyan-ink)}
.tone-held{border-left-color:var(--amber)}.tone-held .tag{background:#fef3c7;color:var(--amber-ink)}
.tone-broken{border-left-color:var(--crimson)}.tone-broken .tag{background:#ffe4e6;color:var(--crimson-ink)}
.f-title{margin:0;font-weight:600;font-size:16px;line-height:1.35}
.f-detail{margin:5px 0 0;color:var(--soft);font-size:14px}
.f-link{white-space:nowrap}
.grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;margin-top:26px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.card h2{font-size:15px;margin-bottom:8px}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{text-align:left;color:var(--soft);font-weight:500;font-size:12.5px;padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
tbody tr:last-child td{border-bottom:0}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.n{font-family:var(--mono);font-size:13px}
td.warn{color:var(--amber-ink);font-weight:600}
.lanes td:first-child{white-space:nowrap}
.nowrap{white-space:nowrap}
small{color:var(--soft)}
code{font:12.5px var(--mono)}
.note{font-size:13px;color:var(--soft);margin:10px 0 0}
.steps{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.steps li{display:flex;align-items:center;gap:7px;background:#f1f5f9;border:1px solid var(--line);border-radius:8px;padding:4px 8px;font-size:13px;max-width:100%}
.steps li code{overflow-wrap:anywhere}
.steps li small{font:12px var(--mono)}
.steps li.none{background:none;border:0;padding:0}
.offer{margin:30px 0 0;background:var(--obsidian);color:var(--ink);border-radius:18px;padding:30px 32px;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:28px;align-items:center;background-image:radial-gradient(600px 300px at 0% 0%,rgba(56,189,248,.14),transparent 60%)}
.offer h2{font-size:clamp(22px,2.4vw,30px);line-height:1.15;letter-spacing:-.02em;margin:0;font-weight:650}
.offer .measured{color:var(--ink2);margin:12px 0 0;font-size:15px}
.offer .what{color:var(--mute);margin:10px 0 0;font-size:14px}
.cta{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
.btn{display:inline-flex;align-items:center;background:var(--cyan);color:var(--obsidian);font-weight:650;text-decoration:none;padding:13px 20px;border-radius:11px;font-size:15.5px}
.btn:hover{background:#7dd3fc}
.btn:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.cta small{color:var(--mute);font-size:13px}
.cta a.more{color:var(--ink2);font-size:13.5px}
.pushes{margin-top:30px}
.pushes .card{padding:14px 12px 10px}
.pushes h2{margin:0 6px 2px}
.pushes .sub{color:var(--soft);font-size:13.5px;margin:0 6px 10px}
td.path{font-size:13px}
.arrow{color:var(--soft)}
.result{font:600 12px var(--mono);padding:2px 7px;border-radius:999px;white-space:nowrap}
td code{white-space:nowrap}
.result.passed{background:#d1fae5;color:var(--emerald-ink)}
.result.failed{background:#ffe4e6;color:var(--crimson-ink)}
details{margin:10px 6px 0}
summary{cursor:pointer;color:var(--cyan-ink);font-weight:600;font-size:14px;padding:6px 0}
summary:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;border-radius:4px}
.scroll{overflow-x:auto}
footer{padding:26px 0 40px;color:var(--soft);font-size:12.5px}
.defs{columns:2 340px;column-gap:28px}
.defs p{margin:0 0 7px;break-inside:avoid}
.made{margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
@media (max-width:900px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.legend{grid-template-columns:repeat(2,minmax(0,1fr))}.findings ol,.grid,.offer{grid-template-columns:minmax(0,1fr)}}
@media (max-width:560px){.wrap{padding-left:18px;padding-right:18px}.brand .ro{display:none}.hero{padding:30px 0 20px}.hero p{font-size:15.5px}.kpi b{font-size:24px}.legend{grid-template-columns:minmax(0,1fr)}.offer{padding:24px 20px}th.path,td.path,.tsteps,.runs,.jobs th.n.runs,.lanes .jobs,.lanes .mins{display:none}table{font-size:13px}td,th{padding:6px 5px}.finding{flex-direction:column;gap:8px}}
@media print{body{background:#fff}.top,.offer{-webkit-print-color-adjust:exact;print-color-adjust:exact}.wrap{max-width:none;padding:0 18px}details{display:none}a{color:inherit}}
</style>
</head>
<body>
<header class="top">
 <div class="wrap">
  <div class="brand">
   <a class="mark" href="${e(KIT.site)}">${SEAL}<span>CI checkup<small>by Akatheon Turbo</small></span></a>
   <div class="ro">Read-only, measured from GitHub's own run records<br>${day(s.window.since)} to ${day(s.window.until)}</div>
  </div>
  <div class="hero">
   <h1>Pull requests on ${link(s.repo.url, e(s.repo.name), "repo")} waited a median <span class="num">${duration(s.wait.median)}</span> for CI.</h1>
   <p>The slowest 10% waited ${duration(s.wait.p90)} or more${s.testShare !== null ? `, and ${percent(s.testShare)} of the wait was test steps` : ""}. Measured over ${s.wait.n} ${e(s.wait.basis)}, from ${s.window.runsRead} pull-request runs${s.window.maxRuns && s.window.runsRead >= s.window.maxRuns ? ` (the newest ${s.window.maxRuns})` : ""}.${enough ? "" : " Fewer than 5 pushes: read the figures as examples, not a median you can rely on."}</p>
  </div>
  <section class="kpis" aria-label="Headline figures">
   ${link(s.wait.medianPush?.url, `<b>${duration(s.wait.median)}</b><span>median pull-request wait</span>`, "kpi")}
   ${link(s.wait.p90Push?.url, `<b>${duration(s.wait.p90)}</b><span>slowest 10% waited at least</span>`, "kpi")}
   <a class="kpi is-tests" href="#steps"><b>${percent(s.testShare)}</b><span>of the wait was test steps</span></a>
   <div class="kpi">${minutesKpi}</div>
  </section>
  <section class="wait">
   <h2>Where the wait went: the slowest path of every push, added up</h2>
   ${pathBar(s)}
   ${s.wait.others.n || excluded ? `<p class="fine">${s.wait.others.n ? `Also measured: ${s.wait.others.n} ${s.wait.others.n === 1 ? "push" : "pushes"} that ran no tests, median ${duration(s.wait.others.median)}. ` : ""}${excluded ? `Left out: ${excluded}.` : ""}</p>` : ""}
  </section>
 </div>
</header>

<main class="wrap">
 ${findingsHtml}

 <div class="grid">
  <section class="card" id="jobs">
   <h2>Slowest jobs</h2>
   <div class="scroll"><table class="jobs"><thead><tr><th>Workflow / job</th><th class="n">Median</th><th class="n">Slowest 10%</th><th class="n runs">Runs</th></tr></thead><tbody>${topJobs}</tbody></table></div>
   <p class="note">Re-runs: ${s.reruns.runs} ${s.reruns.runs === 1 ? "run" : "runs"}, ${integer(s.reruns.minutes)} runner minutes in attempts after the first. Failed on the first attempt: ${s.wait.failedTestPushes ?? 0} of ${s.wait.n} pushes in a test job, ${s.wait.failedPushes} in any check.</p>
  </section>
  <section class="card" id="runners">
   <h2>Runner lanes: waiting for a machine</h2>
   ${runnersTable(s)}
  </section>
 </div>

 <section class="card" id="steps" style="margin-top:14px">
  <h2>Steps counted as tests</h2>
  <ul class="steps">${steps}</ul>
  <p class="note">Test steps were ${percent(s.minutes.testStepShare)} of all job time, every job counted. Pattern: ${e(s.testPattern)}. Not right? Re-run with <code>--test-steps "&lt;regex&gt;"</code>.</p>
 </section>

 <section class="offer" aria-labelledby="offer-h">
  <div>
   <h2 id="offer-h">Skip the tests a change cannot reach. Keep the proof.</h2>
   <p class="measured">${e(closingLine(s))}</p>
   <p class="what">${e(nextStep(priv, { withLink: false }))}</p>
  </div>
  <div class="cta">
   <a class="btn" href="${e(offerUrl(priv))}">${priv ? `Start the free ${KIT.shadowDays}-day shadow audit` : "Add Turbo in shadow mode, free"}</a>
   <small>A one-line change to your test job. One signed receipt per CI job.</small>
   <a class="more" href="${e(KIT.site)}">How Akatheon Turbo works</a>
  </div>
 </section>

 <section class="pushes" id="pushes">
  <div class="card">
   <h2>The ${Math.min(PUSHES_SHOWN, s.pushes.length)} slowest pushes</h2>
   <p class="sub">Each linked to its run.${s.pushes.length > PUSHES_SHOWN ? " Every push measured is one click below." : ""}</p>
   <div class="scroll"><table>${PUSH_HEAD}<tbody>${slowest.map(pushRow).join("")}</tbody></table></div>
   ${s.pushes.length > PUSHES_SHOWN ? `<details><summary>Show all ${s.pushes.length} pushes, newest first</summary><div class="scroll"><table>${PUSH_HEAD}<tbody>${all}</tbody></table></div></details>` : ""}
  </div>
 </section>
</main>

<footer>
 <div class="wrap">
 <div class="defs">
  ${Object.values(s.definitions)
    .map((d) => `<p>${e(d)}</p>`)
    .join("")}
 </div>
 <p class="made">Made with ${e(KIT.package)} ${e(KIT.version)} on ${day(generatedAt)}. This file stays on your machine unless you share it. Run your own: <code>npx ci-checkup</code></p>
 </div>
</footer>
</body>
</html>
`;
}
