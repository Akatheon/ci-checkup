import { KIT, OFFER, nextStep } from "../config.mjs";
import { day, dollars, duration, escapeHtml as e, integer, percent, short } from "../core/format.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { closingLine } from "../core/metrics.mjs";
import { DOCS, LOCKFILE, SELECTORS, groupChecks } from "../core/workflows.mjs";
import { LIST_PRICE_CHECKED, LIST_PRICE_SOURCE } from "../core/pricing.mjs";
import { ARROW, C, baseCss, brandBar, logo } from "./brand.mjs";
import { renderCard } from "./card.mjs";
import { GLYPHS, pathFigure } from "./figure.mjs";
import { findings } from "./findings.mjs";

/**
 * The slowest path's segments, in the order they happen, in the site's inks: ember for time spent waiting (held), ink
 * for the steps, the test steps darkest, and a hatch for the jobs that ran no tests, so no two read alike in grey.
 */
export const SEGMENTS = [
  { key: "before", label: "Waiting for the run to start", color: "#dcae94" },
  { key: "machine", label: "Waiting for a machine", color: "#a4441a" },
  { key: "setup", label: "Steps before the tests", color: "#8e8a9f" },
  { key: "tests", label: "Test steps", color: "#13122a" },
  { key: "after", label: "Steps after the tests", color: "#bdb9c8" },
  { key: "nontest", label: "Jobs that ran no tests", color: "repeating-linear-gradient(135deg,rgb(19 18 42/.34) 0 1.5px,transparent 1.5px 6px),#e9e2d3" },
  { key: "other", label: "Waits between jobs and steps", color: "#d3ccbc" },
];

/** How many pushes the report shows before "show all". */
const PUSHES_SHOWN = 10;

/** A duration ("11m 49s") never breaks between its parts. */
const nb = (html) => html.replace(/(\d+[hm]) (\d+[ms])/g, "$1&nbsp;$2");

const link = (url, text, cls = "") => (url ? `<a${cls ? ` class="${cls}"` : ""} href="${e(url)}">${text}</a>` : cls ? `<div class="${cls}">${text}</div>` : text);

/** Escaped text with `code` spans set as code. */
const md = (text) => e(text).replace(/`([^`]+)`/g, "<code>$1</code>");

const GRADE_TONE = { A: C.verified, B: C.verified, C: C.brass, D: C.ember, F: C.ember };

/** The grade as an engraved seal: the letter, its score, and the ring of the report's gauges. */
function gradeSeal(grade) {
  const tone = grade.graded ? GRADE_TONE[grade.letter] : C.faint;
  const ticks = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    const r2 = i % 4 === 0 ? 80 : 84;
    return `<path d="M${(100 + Math.cos(a) * 90).toFixed(1)} ${(100 + Math.sin(a) * 90).toFixed(1)}L${(100 + Math.cos(a) * r2).toFixed(1)} ${(100 + Math.sin(a) * r2).toFixed(1)}" stroke="${C.ink}" stroke-opacity=".4" stroke-width="1"/>`;
  }).join("");
  return `<a class="seal" href="#grade" aria-label="${grade.graded ? `Pipeline grade ${grade.letter}, ${grade.score} out of 100` : "Not graded"}"><svg viewBox="0 0 200 200" width="200" height="200" fill="none" aria-hidden="true"><circle cx="100" cy="100" r="98" fill="${C.sheet}" stroke="${C.ink}" stroke-opacity=".7" stroke-width="1.6"/>${ticks}<circle cx="100" cy="100" r="72" stroke="${tone}" stroke-width="2"/><text x="100" y="138" text-anchor="middle" font-size="112" font-weight="360" fill="${tone}" style="font-family:var(--serif)">${grade.graded ? grade.letter : "?"}</text></svg><span class="seal-label">${grade.graded ? `Pipeline grade &middot; ${grade.score}/100` : "Not graded"}</span></a>`;
}

const CHECK_LABEL = {
  "continue-step": "Passes when tests fail",
  "continue-job": "Run passes when job fails",
  swallowed: "Test failure swallowed",
  "pr-target-checkout": "Checks out pull request code",
  unpinned: "Pinned to a tag",
};

function checkRow(h) {
  const file = h.path.split("/").pop();
  // The line as written, less a trailing comment, so a long URL in a comment does not push the table wide.
  const text = h.text.replace(/\s+#.*$/, "");
  return `<tr class="hit"><td class="kind"><span class="chip ${h.kind === "unpinned" ? "held" : "bad"}">${CHECK_LABEL[h.kind]}</span></td><td class="where">${link(h.url, `${e(file)}<small>:${h.line}</small>`)}</td><td class="said"><code>${e(text)}</code></td></tr>`;
}

/** "Dec 1 to Dec 12, 2026", or with both years when the window crosses one. */
function windowLabel(since, until) {
  if (!since || !until) return "";
  const a = new Date(since);
  const b = new Date(until);
  const md = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return a.getUTCFullYear() === b.getUTCFullYear() ? `${md(a)} to ${md(b)}, ${b.getUTCFullYear()}` : `${md(a)}, ${a.getUTCFullYear()} to ${md(b)}, ${b.getUTCFullYear()}`;
}

function pathBar(summary) {
  const total = Object.values(summary.path).reduce((a, b) => a + b, 0);
  if (total <= 0) return "";
  const parts = SEGMENTS.map((s) => ({ ...s, value: summary.path[s.key], share: summary.path[s.key] / total })).filter((s) => s.value > 0);
  const bar = parts.map((s) => `<span class="seg seg-${s.key}" style="flex:${s.share.toFixed(4)};background:${s.color}" title="${e(s.label)}: ${percent(s.share)}"></span>`).join("");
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
    return `<tr><td class="lane">${e(l.lane)}${l.lane === "Other runners" ? " <small>(no list price used)</small>" : ""}</td><td class="n jobs">${integer(l.n)}</td><td class="n">${duration(l.median)}</td><td class="n${l.p90 >= 60 ? " held" : ""}">${duration(l.p90)}</td><td class="n mins">${minutes === null ? "" : integer(minutes)}</td></tr>`;
  });
  return `<div class="scroll"><table class="lanes"><thead><tr><th>Lane</th><th class="n jobs">Jobs</th><th class="n">Half within</th><th class="n">Slowest 10%</th><th class="n mins">Minutes</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
  <p class="note">${integer(m.billed)} billed runner minutes in all, every job and attempt.${priced ? ` ${dollars(m.dollars)} at GitHub's list price for standard hosted runners (${e(LIST_PRICE_CHECKED)}, <a href="${LIST_PRICE_SOURCE}">source</a>); your contract may differ.` : " Standard hosted runners cost nothing in public repositories, so no dollar figure is shown."}</p>`;
}

function pushRow(p) {
  return `<tr><td class="nowrap">${day(p.startedAt)}</td><td>${link(p.url, `<code>${e(short(p.sha))}</code>`)}${p.pr ? ` <small>#${p.pr}</small>` : ""}</td><td class="n">${duration(p.wait)}</td><td class="n tsteps">${duration(p.path.tests)}</td><td class="path">${p.chain.map((j) => link(j.url, e(j.name))).join(' <span class="arrow">&rsaquo;</span> ')}</td><td><span class="chip ${p.failed ? "bad" : "ok"}">${p.failed ? "failed" : "passed"}</span>${p.ranTests ? "" : " <small>(no tests)</small>"}</td></tr>`;
}

const PUSH_HEAD = `<thead><tr><th>Day</th><th>Commit</th><th class="n">Wait</th><th class="n tsteps">Test steps</th><th class="path">Slowest path</th><th>Result</th></tr></thead>`;

/** Where the report's button goes: the site's start page, tagged so the site can count checkups that led there. */
/** "2022-09-05" as "Sep 2022". */
const monYear = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const prLink = (p) => `<a href="${e(p.url)}">#${p.number}</a>`;

/** The tests themselves: what merged pull requests removed, what is switched off, and what no test run covered. */
function suiteSection(s) {
  const t = s.suite;
  if (!t) return "";
  const read = t.prs?.checked ? `The changed files of the newest ${t.prs.read} pull ${t.prs.read === 1 ? "request" : "requests"} updated in the window${t.removed?.checked ? ` (${t.removed.merged} merged)` : ""}` : `Pull requests not read: ${e(t.prs?.reason ?? "not asked for")}`;
  const local = t.skips?.checked ? ", and this checkout's test files." : ".";

  const rm = t.removed;
  const removedPanel = `<div class="panel"><h3>Removed by merged pull requests</h3>${
    !rm?.checked
      ? `<p class="note" style="margin:0">Not read.</p>`
      : rm.prs.length
        ? `<div class="scroll"><table><thead><tr><th>Pull request</th><th class="n">Tests removed</th></tr></thead><tbody>${rm.prs.slice(0, 8).map((p) => `<tr><td>${prLink(p)} ${e(p.title.slice(0, 70))}</td><td class="n">${p.net}</td></tr>`).join("")}</tbody></table></div><p class="note">${rm.atLeast ? "At least " : ""}${rm.total} in all: definitions removed minus added, per pull request, so a test moved or renamed counts nothing.${rm.atLeast ? " A diff too large for GitHub to return can only make this count low." : ""}</p>`
        : `<p class="note" style="margin:0">None: no merged pull request read removed more test definitions than it added.</p>`
  }</div>`;

  const sk = t.skips;
  const skipsPanel = `<div class="panel" id="skips"><h3>Switched off with a skip marker</h3>${
    !sk?.checked
      ? `<p class="note" style="margin:0">Not counted: ${e(sk?.reason ?? "no checkout")}. Run <code class="nw">npx ci-checkup</code> inside a clone to count them.</p>`
      : sk.total
        ? `<div class="scroll"><table><thead><tr><th>File and line</th><th>Marker</th><th class="n">Since</th></tr></thead><tbody>${sk.items
            .slice(0, 8)
            .map((i) => `<tr><td>${i.url ? `<a href="${e(i.url)}">${e(i.file.split("/").pop())}:${i.line}</a>` : `${e(i.file.split("/").pop())}:${i.line}`}</td><td><code>${e(i.kind)}</code></td><td class="n nw">${i.since ? monYear(i.since) : ""}</td></tr>`)
            .join("")}</tbody></table></div><p class="note">${sk.total} in ${sk.files} test ${sk.files === 1 ? "file" : "files"}. A conditional skip (<code>skipif</code>, <code>skipIf</code>) is not counted.${sk.shallow ? " This clone is shallow, so no line is dated." : ""}</p>`
        : `<p class="note" style="margin:0">None found in this checkout's test files.</p>`
  }</div>`;

  const un = t.untested;
  const untestedPanel = un?.skipped.length
    ? `<div class="panel warn"><h3>Code changes no test workflow&rsquo;s filter matches</h3><p class="note" style="margin-top:0">Every workflow that runs tests here has a paths filter (${un.workflows.map((w) => `<a href="${e(w.url)}"><code>${e(w.path.split("/").pop())}</code></a>`).join(", ")}). These ${un.skipped.length} of ${un.read} pull requests changed more than documentation and matched none, by today&rsquo;s filters. Marked <b>no test ran</b>: their runs were read and none had a test step.</p><ul class="prs">${un.skipped
        .slice(0, 8)
        .map((p) => `<li>${prLink(p)} ${p.confirmed ? `<b class="tag">no test ran</b> ` : ""}<span>${e(p.files.join(", "))}</span></li>`)
        .join("")}</ul><p class="quote">GitHub, on path filters: &ldquo;${e(DOCS.paths.quote)}&rdquo; <a href="${DOCS.paths.url}">Source</a></p></div>`
    : "";

  const selectorPanels = (t.selectors ?? [])
    .map((x) => {
      const sel = SELECTORS[x.tool];
      const n = x.exposed?.length ?? 0;
      return `<div class="panel${n ? " warn" : ""}"><h3>Tests picked by ${e(sel.name)}</h3><p class="note" style="margin-top:0">It runs at <a href="${e(x.hit.url)}"><code>${e(x.hit.path.split("/").pop())}:${x.hit.line}</code></a>. ${
        !t.prs?.checked ? "" : n ? `${n} of the last ${x.read} pull requests changed ${e(sel.blind)}, which its docs say it does not follow:` : `None of the last ${x.read} pull requests changed ${e(sel.blind)}.`
      }</p>${n ? `<ul class="prs">${x.exposed.slice(0, 8).map((p) => `<li>${prLink(p)} <span>${e(p.files.join(", "))}</span></li>`).join("")}</ul>` : ""}<p class="quote">${e(sel.name)}&rsquo;s docs: &ldquo;${e(sel.quote)}&rdquo; <a href="${e(sel.url)}">Source</a></p></div>`;
    })
    .join("");

  const android = t.android
    ? `<div class="panel"><h3>Google Play&rsquo;s 16 KB page rule</h3><p class="note" style="margin-top:0">Android native code here: ${t.android.signals.map((x) => `${e(x.kind)} (<code>${e(x.path)}</code>)`).join(", ")}. Whether a build already supports 16 KB pages takes a build to tell.</p><p class="quote">Android&rsquo;s docs: &ldquo;${e(t.android.quote)}&rdquo; <a href="${e(t.android.url)}">Source</a></p></div>`
    : "";

  return `<section class="block" id="suite" aria-labelledby="suite-h"><h2 id="suite-h">What happened to the tests</h2><p class="lede">${read}${local}</p>${untestedPanel}${selectorPanels}<div class="pair">${removedPanel}${skipsPanel}</div>${android}<p class="fine">Test definitions are counted by language: <code>def test_</code>, <code>it(</code> and <code>test(</code>, <code>@Test</code>, <code>func Test</code>, <code>#[test]</code> and their kin, in test files only.</p></section>`;
}

/**
 * The text a share link fills in, and the links to post it. Only measured figures, and the repository's name only when it
 * is public: a private repository's card is shared by the person who downloads it, never named in a prefilled post.
 */
export function shareText(summary, grade) {
  const who = summary.repo.private ? "Our CI" : `${summary.repo.name}'s CI`;
  const mark = grade.graded ? `gets a ${grade.letter} (${grade.score}/100)` : "got its checkup";
  const wait = summary.wait.n > 0 ? `: pull requests wait a median ${duration(summary.wait.median)} for checks` : "";
  return `${who} ${mark} from ci-checkup${wait}. Grade yours: npx ci-checkup`;
}

function shareLinks(summary, grade) {
  const text = shareText(summary, grade);
  const repoUrl = `https://github.com/${KIT.repository}`;
  const x = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(repoUrl)}`;
  const linkedin = `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(`${text} ${repoUrl}`)}`;
  return `<p class="links"><a class="btn btn-primary" href="${e(x)}">Post on X</a><a class="btn btn-glass" href="${e(linkedin)}">Post on LinkedIn</a></p>`;
}

export function offerUrl(isPrivate, medium = "report") {
  const url = new URL(KIT.start);
  url.searchParams.set("utm_source", "ci-checkup");
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", "checkup");
  url.searchParams.set("utm_content", isPrivate ? "private" : "public");
  return url.href;
}

const CSS = `
.wrap{max-width:1600px;margin:0 auto;padding:0 80px}
.page{position:relative}
.top-grid{position:absolute;inset:0 0 auto;height:640px;opacity:.6;pointer-events:none;-webkit-mask-image:linear-gradient(to bottom,#000,transparent);mask-image:linear-gradient(to bottom,#000,transparent)}
.layout{position:relative;display:grid;grid-template-columns:220px minmax(0,1fr);column-gap:64px;padding-top:56px;padding-bottom:96px}
.toc{position:sticky;top:28px;align-self:start}
.toc .label{margin:0 0 16px;font:500 11px/1.3 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--faint)}
.toc ol{list-style:none;margin:0;padding:0;border-left:1px solid var(--line)}
.toc li+li{margin-top:12px}
.toc a{display:block;margin-left:-1px;padding-left:16px;border-left:1px solid transparent;font-size:13px;line-height:1.35;color:var(--mute);text-decoration:none}
.toc a:hover{border-color:var(--ink);color:var(--ink)}
.toc .run{margin-top:36px;padding-top:18px;border-top:1px solid var(--line);font:400 12px/1.5 var(--mono);color:var(--faint)}
.toc .run code{display:block;margin-top:6px;color:var(--ink);font-size:12.5px}
article{min-width:0;max-width:1280px}
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:56px;align-items:start}
.head>*{grid-column:1}
.head .seal{grid-column:2;grid-row:1/span 4;display:flex;flex-direction:column;align-items:center;gap:10px;margin-top:8px;text-decoration:none}
.head .seal svg{display:block;width:clamp(150px,13vw,200px);height:auto}
.seal-label{font:500 11px/1.3 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--mute)}
.head .seal:hover .seal-label{color:var(--ink)}
.head h1{margin-top:22px;font-size:clamp(34px,4.2vw,62px);line-height:1.06}
.head h1.long{font-size:clamp(28px,3.2vw,48px)}
.head h1 .repo{overflow-wrap:anywhere;color:var(--ink);text-decoration:underline;text-decoration-color:var(--rule);text-decoration-thickness:2px;text-underline-offset:.12em}
.head h1 .repo:hover{text-decoration-color:var(--ink)}
.head h1 .lit-ember{white-space:nowrap;font-variant-numeric:lining-nums}
.sub{margin:24px 0 0;max-width:62ch;font-size:clamp(17px,1.5vw,21px);line-height:1.6;color:var(--mute)}
.byline{display:flex;flex-wrap:wrap;gap:4px 12px;margin:30px 0 0;padding:15px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font:400 13px/1.4 var(--mono);color:var(--ink2)}
.byline .dot{color:var(--faint)}
.byline span:first-child{overflow-wrap:anywhere}
.fig{margin:40px 0 0;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:var(--sheet);box-shadow:0 1px 0 rgb(255 255 255/.7) inset,0 24px 48px -40px var(--shadow)}
.fig svg{display:block;width:100%;height:auto}
.fig-tall{display:none}
.fig-flow{stroke-dasharray:5 46;stroke-linecap:round;animation:fig-flow 2.4s linear infinite}
@keyframes fig-flow{to{stroke-dashoffset:-51}}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:40px 0 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.stat{display:block;padding:22px 24px 22px 0;color:var(--ink);text-decoration:none}
.stat+.stat{padding-left:24px;border-left:1px solid var(--line)}
a.stat:hover b{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.12em}
.stat b{display:block;font:300 clamp(38px,3.5vw,56px)/.95 var(--serif);letter-spacing:-.04em;font-variant-numeric:lining-nums tabular-nums;color:var(--ink)}
.stat b.held{color:var(--ember)}
.stat span{display:block;margin-top:12px;font-size:14px;line-height:1.4;color:var(--mute)}
.block{margin-top:60px}
.block>h2{font-size:clamp(28px,2.6vw,36px);line-height:1.12}
.block>.lede{margin:10px 0 0;font-size:17px;color:var(--mute);max-width:70ch}
.block>h2+*:not(.lede){margin-top:22px}
.block>.lede+*{margin-top:22px}
.bar{display:flex;gap:2px;height:30px;border-radius:6px;overflow:hidden;background:var(--paper)}
.seg{min-width:3px}
.legend{list-style:none;margin:16px 0 0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 28px;font-size:14px;color:var(--ink2)}
.legend li{display:flex;align-items:center;gap:9px;min-width:0}
.legend i{width:12px;height:12px;border-radius:3px;flex:none;box-shadow:inset 0 0 0 1px rgb(19 18 42/.12)}
.legend b{margin-left:auto;font:500 13.5px var(--mono);color:var(--ink)}
.legend .is-tests span,.legend .is-tests b{color:var(--ink);font-weight:600}
.fine{margin:16px 0 0;font-size:13.5px;color:var(--faint)}
.finds{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:48px;border-bottom:1px solid var(--line)}
.find{display:grid;grid-template-columns:56px minmax(0,1fr);gap:20px;padding:22px 0;border-top:1px solid var(--line)}
.find .glyph{display:block}
.find .kind{margin:0;font:500 11px/1.3 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--signal)}
.tone-held .kind{color:var(--ember)}
.tone-broken .kind{color:var(--crimson)}
.find h3{margin:8px 0 0;font-size:clamp(20px,1.6vw,24px);line-height:1.25}
.find p.detail{margin:8px 0 0;font-size:15.5px;line-height:1.6;color:var(--mute)}
.find a{white-space:nowrap}
.pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}
.panel{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:22px 24px;box-shadow:0 1px 0 rgb(255 255 255/.7) inset,0 18px 40px -32px var(--shadow)}
.panel h3{font-size:22px;margin:0 0 14px}
.panel .steps{margin-top:4px}
table{width:100%;border-collapse:collapse;font-size:14.5px}
th{text-align:left;padding:8px 10px;border-bottom:1px solid var(--rule);font:500 10.5px/1.3 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--faint)}
td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere;color:var(--ink2)}
th:first-child,td:first-child{padding-left:0}
th:last-child,td:last-child{padding-right:0}
tbody tr:last-child td{border-bottom:0}
td.n,th.n{text-align:right;white-space:nowrap}
td.n{font:400 13.5px/1.5 var(--mono);font-variant-numeric:tabular-nums;color:var(--ink)}
td.held{color:var(--ember);font-weight:500}
td a{color:var(--ink);text-decoration-color:var(--rule)}
td a:hover{text-decoration-color:var(--ink)}
td.lane,.nowrap{white-space:nowrap}
small{color:var(--faint);font-size:.9em}
code{font:400 .9em var(--mono)}
td code{white-space:nowrap}
.note{margin:14px 0 0;font-size:13.5px;color:var(--faint)}
.note a{color:var(--verified)}
.note code,.lede code{white-space:nowrap}
.steps{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.steps li{display:inline-flex;align-items:center;gap:8px;max-width:100%;border:1px solid var(--rule);border-radius:16px;padding:5px 12px;background:var(--sheet)}
.steps li code{overflow-wrap:anywhere;color:var(--ink);font-size:13px}
.steps li small{font:400 12px var(--mono);color:var(--faint)}
.steps li.none{border:0;background:none;padding:0;font-size:15px;color:var(--mute)}
.offer{position:relative;margin-top:64px;overflow:hidden;border:1px solid var(--line);border-radius:16px;background:var(--sheet);padding:44px 48px;box-shadow:0 1px 0 rgb(255 255 255/.7) inset,0 18px 40px -32px var(--shadow)}
.offer::before{content:"";position:absolute;inset:0 0 auto;height:4px;background:var(--verified)}
.offer .grid-bg{position:absolute;inset:0;opacity:.7;pointer-events:none}
.offer .in{position:relative}
.offer h2{margin-top:18px;font-size:clamp(30px,3.2vw,46px);line-height:1.06}
.offer .measured{margin:18px 0 0;max-width:68ch;font-size:18px;line-height:1.65;color:var(--mute)}
.offer .measured strong{color:var(--ink);font-weight:600}
.offer .cta{display:flex;flex-wrap:wrap;gap:12px;margin-top:30px}
.offer .terms{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
.deds td.area{white-space:nowrap}
.deds td.pts{font:500 14px var(--mono);color:var(--ember);white-space:nowrap;text-align:right}
.deds tr.total td{border-top:1px solid var(--rule);font-weight:600;color:var(--ink)}
.chip.held{border-color:rgb(164 68 26/.35);color:var(--ember)}
tr.hit td.kind,tr.hit td.where,td.nw,code.nw{white-space:nowrap}
tr.hit td.said code{white-space:normal;overflow-wrap:anywhere;word-break:break-word}
.quote{margin:14px 0 0;padding-left:14px;border-left:2px solid var(--rule);font-size:14px;color:var(--mute)}
.quote a{color:var(--verified)}
.share{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:36px;align-items:center}
.share h2{margin-top:0}
.panel.warn{border-color:rgb(164 68 26/.32)}
.panel + .panel,.panel + .pair,.pair + .panel{margin-top:16px}
ul.prs{margin:6px 0 12px;padding:0;list-style:none;font-size:14.5px}
ul.prs li{padding:5px 0;border-bottom:1px solid var(--rule)}
ul.prs .tag{font:600 11px var(--mono);color:var(--ember);margin-right:4px}
ul.prs li span{color:var(--mute);font:400 12.5px var(--mono);overflow-wrap:anywhere}
.share .links{display:flex;flex-wrap:wrap;gap:10px;margin:4px 0 14px}
.share .btn{height:40px;padding:0 18px;font-size:14px}
.share .card{border:1px solid var(--line);border-radius:14px;overflow:hidden;box-shadow:0 18px 40px -32px var(--shadow)}
.share .card svg{display:block;width:100%;height:auto}
.share p{margin:0 0 12px;font-size:15.5px;color:var(--mute)}
.share code{overflow-wrap:anywhere}
.offer .lines{list-style:none;margin:22px 0 0;padding:0;display:grid;gap:10px;max-width:72ch}
.offer .lines li{position:relative;padding-left:22px;font-size:16px;line-height:1.55;color:var(--ink2)}
.offer .lines li::before{content:"";position:absolute;left:0;top:.55em;width:8px;height:8px;border-radius:50%;background:var(--verified)}
.offer .lines a{color:var(--verified)}
.pushes .sub2{margin:8px 0 0;font-size:15px;color:var(--mute)}
td.path{font-size:13.5px}
.arrow{color:var(--faint)}
details{margin-top:14px}
summary{cursor:pointer;width:fit-content;font:500 14px var(--sans);color:var(--verified);padding:6px 0}
summary:hover{color:var(--ink)}
.scroll{overflow-x:auto}
footer{background:var(--band);border-top:1px solid var(--line)}
footer .wrap{padding-top:44px;padding-bottom:44px}
.defs{columns:2 360px;column-gap:40px;font-size:13.5px;line-height:1.6;color:var(--mute)}
.defs p{margin:0 0 9px;break-inside:avoid}
.strip{display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap;margin-top:28px;padding-top:24px;border-top:1px solid var(--rule)}
.strip p{margin:0;font:400 12.5px/1.5 var(--mono);color:var(--faint)}
.strip a{color:var(--ink2);text-decoration:none;font:400 12.5px var(--mono);letter-spacing:.06em}
.strip .links{display:flex;gap:22px;flex-wrap:wrap}
.strip a:hover{color:var(--ink)}
@media (max-width:1279px){.layout{grid-template-columns:minmax(0,1fr)}.toc{display:none}}
@media (max-width:1023px){.wrap{padding:0 40px}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stat:nth-child(3){padding-left:0;border-left:0}.stat:nth-child(n+3){border-top:1px solid var(--line)}.legend{grid-template-columns:repeat(2,minmax(0,1fr))}.finds,.pair,.share{grid-template-columns:minmax(0,1fr)}}
@media (max-width:767px){.head{grid-template-columns:minmax(0,1fr)}.head .seal{grid-column:1;grid-row:auto;flex-direction:row;justify-content:flex-start;gap:16px;margin:22px 0 0;order:3}.head .seal svg{width:96px}}
@media (max-width:639px){table.hits thead{display:none}table.hits tr.hit{display:block;padding:12px 0;border-bottom:1px solid var(--rule)}table.hits tr.hit td{display:block;border:0;padding:3px 0;white-space:normal}}
@media (max-width:639px){.wrap{padding:0 20px}.bar-top .ro{display:none}.layout{padding-top:36px;padding-bottom:64px}.fig-wide{display:none}.fig-tall{display:block}.fig{margin-top:28px;border-radius:12px}.stat{padding:18px 14px 18px 0}.stat+.stat{padding-left:14px}.stat:nth-child(3){padding-left:0}.stat b{font-size:34px}.legend{grid-template-columns:minmax(0,1fr)}.block{margin-top:44px}.find{grid-template-columns:44px minmax(0,1fr);gap:14px;padding:18px 0}.find .glyph{width:44px;height:44px}.panel{padding:18px 16px}.offer{padding:28px 22px;margin-top:48px}.offer .btn{width:100%;justify-content:center}th.path,td.path,.tsteps,.jobs th.n.runs,td.runs,th.runs,.lanes .jobs,.lanes .mins{display:none}table{font-size:14px}td,th{padding:8px 6px}}
@media (prefers-reduced-motion:reduce){.fig-flow{animation:none;opacity:0}}
@media print{body{background:#fff}.bar-top,.offer,.bar,.legend i{-webkit-print-color-adjust:exact;print-color-adjust:exact}.toc,details,.top-grid{display:none}.layout{grid-template-columns:minmax(0,1fr);padding:24px 0}.wrap{max-width:none;padding:0 18px}a{color:inherit}}
`;

export function renderHtml(summary, { generatedAt = new Date().toISOString(), cardFile = null } = {}) {
  const s = summary;
  const grade = s.grade ?? gradeCheckup(s);
  const checks = groupChecks(s.workflows);
  const w = s.workflows;
  const priv = s.repo.private;
  const enough = s.wait.n >= 5;
  const excluded = Object.entries(s.excluded)
    .map(([why, n]) => `${n} ${e(why)}`)
    .join(", ");
  const found = findings(s).slice(0, 6);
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
  const hasPath = Object.values(s.path).some((v) => v > 0);
  // The drawing names the test steps as a station; with none counted it would draw a station that was never seen.
  const drawPath = hasPath && s.testStepsCounted.length > 0;

  const minutesStat = priv
    ? `<b>${dollars(s.minutes.dollars)}</b><span>at GitHub list price, ${integer(s.minutes.billed)} runner minutes</span>`
    : `<b>${integer(s.minutes.billed)}</b><span>runner minutes, every job and attempt</span>`;

  const findingsHtml = found.length
    ? `<section class="block" id="found" aria-labelledby="found-h"><h2 id="found-h">What the checkup found</h2><ol class="finds">${found
        .map(
          (f) =>
            `<li class="find tone-${f.tone}">${GLYPHS[f.key] ?? ""}<div><p class="kind">${e(f.label)}</p><h3>${nb(e(f.title))}</h3><p class="detail">${nb(md(f.detail))} ${link(f.url, e(f.link))}</p></div></li>`,
        )
        .join("")}</ol></section>`
    : "";

  const gradeHtml = grade.graded
    ? `<section class="block" id="grade" aria-labelledby="grade-h"><h2 id="grade-h">How the grade is computed</h2><p class="lede">It starts at 100 and loses the points beside each thing this checkup measured. 90 or more is an A, 80 a B, 70 a C, 60 a D.</p><div class="panel"><div class="scroll"><table class="deds"><tbody>${
        grade.deductions.length
          ? grade.deductions.map((d) => `<tr><td class="area">${e(d.area)}</td><td>${nb(e(d.why))}</td><td class="pts">&minus;${d.points}</td></tr>`).join("")
          : `<tr><td colspan="3">Nothing measured here cost a point.</td></tr>`
      }<tr class="total"><td>Score</td><td>${grade.letter}</td><td class="pts" style="color:var(--ink)">${grade.score}/100</td></tr></tbody></table></div>${grade.note ? `<p class="note">${e(grade.note)}</p>` : ""}</div></section>`
    : "";

  const flakyJobs = s.flaky?.jobs ?? [];
  const flakyHtml = flakyJobs.length
    ? `<section class="block" id="flaky" aria-labelledby="flaky-h"><h2 id="flaky-h">Same commit, different answer</h2><p class="lede">Jobs that failed on one attempt and passed on a later attempt of the same run: the same code, a different result. Each is linked to both attempts.</p><div class="panel"><div class="scroll"><table><thead><tr><th>Workflow / job</th><th>Commit</th><th>Failed</th><th>Passed</th></tr></thead><tbody>${flakyJobs
        .slice(0, 12)
        .map((j) => `<tr><td>${e(j.workflow)} / ${e(j.job)}</td><td class="nw"><code>${e(short(j.sha))}</code>${j.pr ? ` <small>#${j.pr}</small>` : ""}</td><td class="nw">${link(j.failedUrl, "red")}</td><td class="nw">${link(j.passedUrl, `green, attempt ${j.attempt}`)}</td></tr>`)
        .join("")}</tbody></table></div><p class="note">${flakyJobs.length > 12 ? `${flakyJobs.length - 12} more in the JSON output (<code>--json</code>). ` : ""}Re-runs of these runs took ${integer(s.flaky.minutes)} runner minutes.</p></div></section>`
    : "";

  const allChecks = [...checks.falseGreen, ...checks.prTarget, ...checks.unpinned];
  const workflowsHtml = w
    ? `<section class="block" id="workflows" aria-labelledby="workflows-h"><h2 id="workflows-h">What the workflow files allow</h2><p class="lede">${
        w.checked ? `${w.total > w.files ? `The first ${w.files} of ${w.total} workflow files` : `${w.files} workflow ${w.files === 1 ? "file" : "files"}`} read at <code>${e(short(w.sha))}</code> on the default branch, each hit linked to its line.` : `Not checked: ${e(w.reason)}.`
      }</p>${
        w.checked
          ? allChecks.length
            ? `<div class="panel"><div class="scroll"><table class="hits"><thead><tr><th>Check</th><th>File and line</th><th>What it says</th></tr></thead><tbody>${allChecks.slice(0, 15).map(checkRow).join("")}</tbody></table></div>${
                allChecks.length > 15 ? `<details><summary>Show all ${allChecks.length}</summary><div class="scroll"><table class="hits"><tbody>${allChecks.slice(15).map(checkRow).join("")}</tbody></table></div></details>` : ""
              }${checks.falseGreen.length ? `<p class="quote">GitHub, on <code>continue-on-error</code>: &ldquo;${e(DOCS.continueStep.quote)}&rdquo; <a href="${DOCS.continueStep.url}">Source</a></p>` : ""}${
                checks.prTarget.length ? `<p class="quote">GitHub, on <code>pull_request_target</code>: &ldquo;${e(DOCS.prTarget.quote)}&rdquo; <a href="${DOCS.prTarget.url}">Source</a></p>` : ""
              }${checks.unpinned.length ? `<p class="quote">GitHub, on pinning: &ldquo;${e(DOCS.pinning.quote)}&rdquo; <a href="${DOCS.pinning.url}">Source</a></p>` : ""}${
                w.lockfile ? `<p class="note">Pins are recorded in <code>.github/workflows/${LOCKFILE}</code>, so tags are not counted.</p>` : ""
              }</div>`
            : `<div class="panel"><p class="note" style="margin:0">None found in the ${w.files} ${w.files === 1 ? "file" : "files"} read: no test command on a pull-request workflow that reports success when it fails, no <code>pull_request_target</code> workflow checking out pull-request code, and no third-party action pinned to a tag${w.lockfile ? " (pins are recorded in the lockfile)" : ""}.</p></div>`
          : ""
      }${
        w.checked ? `<p class="fine">What these checks read: the steps of workflows that run on pull requests or the merge queue, by their commands. A reusable workflow they call, and a test run inside a custom action, are not read.</p>` : ""
      }</section>`
    : "";

  const shareHtml = `<section class="block" id="share" aria-labelledby="share-h"><div class="share"><div class="card">${renderCard(s, { grade })}</div><div class="say"><h2 id="share-h">Share this checkup</h2><p>One card with the grade and the measured wait, sized for a post or a pull-request comment.${
    cardFile ? ` Saved next to this report: <code>${e(cardFile)}</code>` : ""
  }</p>${shareLinks(s, grade)}<p class="fine">${priv ? "The card names a private repository: it is yours to share or not." : "Anyone can run their own with <code class=\"nw\">npx ci-checkup</code>."}</p></div></div></section>`;

  const statsHtml = `<section class="stats" aria-label="Headline figures">
    ${link(s.wait.medianPush?.url, `<b class="held">${duration(s.wait.median)}</b><span>median pull-request wait</span>`, "stat")}
    ${link(s.wait.p90Push?.url, `<b>${duration(s.wait.p90)}</b><span>the slowest 10% waited at least</span>`, "stat")}
    <a class="stat" href="#steps"><b>${percent(s.testShare)}</b><span>of the wait was test steps</span></a>
    <div class="stat">${minutesStat}</div>
   </section>`;

  const toc = [
    ["share", "Share this checkup"],
    hasPath ? ["wait", "Where the wait went"] : null,
    found.length ? ["found", "What the checkup found"] : null,
    grade.graded ? ["grade", "How the grade is computed"] : null,
    flakyJobs.length ? ["flaky", "Same commit, different answer"] : null,
    w ? ["workflows", "What the workflow files allow"] : null,
    s.suite ? ["suite", "What happened to the tests"] : null,
    ["jobs", "Slowest jobs"],
    ["runners", "Runner lanes and test steps"],
    ["turbo", "Akatheon Turbo"],
    ["pushes", "The slowest pushes"],
  ]
    .filter(Boolean)
    .map(([id, label]) => `<li><a href="#${id}">${label}</a></li>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>CI checkup: ${e(s.repo.name)}</title>
<style>
${baseCss()}
${CSS}
</style>
</head>
<body>
${brandBar({ site: e(KIT.site), tag: "CI checkup", right: "Read-only, measured from GitHub's own run records" })}
<div class="page">
 <div class="grid-bg top-grid" aria-hidden="true"></div>
 <div class="wrap layout">
  <aside class="toc" aria-label="In this report">
   <p class="label">In this report</p>
   <ol>${toc}</ol>
   <p class="run">Run your own<code>npx ci-checkup</code></p>
  </aside>

  <article>
   <header class="head">
    <p class="kicker"><span class="bolt"></span>CI checkup by Akatheon Turbo</p>
    ${
      s.wait.n > 0
        ? `<h1${s.repo.name.length > 32 ? ' class="long"' : ""}>Pull requests on ${link(s.repo.url, e(s.repo.name), "repo")} waited a median <span class="lit-ember">${duration(s.wait.median)}</span> for CI.</h1>`
        : `<h1${s.repo.name.length > 32 ? ' class="long"' : ""}>No pull request on ${link(s.repo.url, e(s.repo.name), "repo")} finished in the window <span class="lit-ember">read</span>.</h1>`
    }
    ${s.wait.n === 0 ? `<p class="sub">${s.window.runsRead} pull-request ${s.window.runsRead === 1 ? "run was" : "runs were"} read and none finished, so there is no wait to measure yet.${w?.checked ? " What the workflow files allow is below." : ""}</p>` : ""}
    ${s.wait.n > 0 ? `<p class="sub">The slowest 10% waited ${duration(s.wait.p90)} or more${s.testShare !== null ? `, and ${percent(s.testShare)} of the wait was test steps` : ""}. Measured over ${s.wait.n} ${e(s.wait.basis)}, from ${s.window.runsRead} pull-request runs${s.window.maxRuns && s.window.runsRead >= s.window.maxRuns ? ` (the newest ${s.window.maxRuns})` : ""}.${enough ? "" : " Fewer than 5 pushes: read the figures as examples, not a median you can rely on."}</p>` : ""}
    ${gradeSeal(grade)}
    <p class="byline"><span>${e(s.repo.name)}</span><span class="dot" aria-hidden="true">&middot;</span><span>${windowLabel(s.window.since, s.window.until)}</span><span class="dot" aria-hidden="true">&middot;</span><span>${s.wait.n} ${s.wait.n === 1 ? "push" : "pushes"} measured</span><span class="dot" aria-hidden="true">&middot;</span><span>${priv ? "Private" : "Public"} repository</span></p>
   </header>

   ${drawPath ? `<figure class="fig">${pathFigure(s)}</figure>` : ""}

   ${s.wait.n > 0 ? statsHtml : ""}

   ${shareHtml}

   ${
     hasPath
       ? `<section class="block" id="wait" aria-labelledby="wait-h">
    <h2 id="wait-h">Where the wait went</h2>
    <p class="lede">The slowest path of every push, from the push to its last check, added up.</p>
    ${pathBar(s)}
    ${s.wait.others.n || excluded ? `<p class="fine">${s.wait.others.n ? `Also measured: ${s.wait.others.n} ${s.wait.others.n === 1 ? "push" : "pushes"} that ran no tests, median ${duration(s.wait.others.median)}. ` : ""}${excluded ? `Left out: ${excluded}.` : ""}</p>` : ""}
   </section>`
       : ""
   }

   ${findingsHtml}

   ${gradeHtml}

   ${flakyHtml}

   ${workflowsHtml}

   ${suiteSection(s)}

   <section class="block" id="jobs" aria-labelledby="jobs-h">
    <h2 id="jobs-h">Slowest jobs</h2>
    <p class="lede">The jobs that took longest, by their median over the window, each linked to a run.</p>
    <div class="panel">
     <div class="scroll"><table class="jobs"><thead><tr><th>Workflow / job</th><th class="n">Median</th><th class="n">Slowest 10%</th><th class="n runs">Runs</th></tr></thead><tbody>${topJobs}</tbody></table></div>
     <p class="note">Re-runs: ${s.reruns.runs} ${s.reruns.runs === 1 ? "run" : "runs"}, ${integer(s.reruns.minutes)} runner minutes in attempts after the first. Failed on the first attempt: ${s.wait.failedTestPushes ?? 0} of ${s.wait.n} pushes in a test job, ${s.wait.failedPushes} in any check.</p>
    </div>
   </section>

   <section class="block" id="runners" aria-labelledby="runners-h">
    <h2 id="runners-h">Runner lanes and test steps</h2>
    <div class="pair">
     <div class="panel">
      <h3>Waiting for a machine, by lane</h3>
      ${runnersTable(s)}
     </div>
     <div class="panel" id="steps">
      <h3>Steps counted as tests</h3>
      <ul class="steps">${steps}</ul>
      <p class="note">Test steps were ${percent(s.minutes.testStepShare)} of all job time, every job counted. Pattern: ${e(s.testPattern)}. Not right? Re-run with <code>--test-steps "&lt;regex&gt;"</code>.</p>
     </div>
    </div>
   </section>

   <aside class="offer" id="turbo" aria-labelledby="offer-h">
    <div class="grid-bg" aria-hidden="true"></div>
    <div class="in">
     <p class="kicker"><span class="bolt"></span>Proof on your own commits</p>
     <h2 id="offer-h">Skip the tests a change cannot reach. <span class="lit">Keep the proof.</span></h2>
     <p class="measured"><strong>${e(closingLine(s))}</strong> ${e(nextStep(priv, { withLink: false }))}</p>
     <ul class="lines"><li>${e(priv ? OFFER.private : OFFER.public)}</li><li>${e(OFFER.guarantees)} <a href="${e(OFFER.terms)}">Terms</a></li></ul>
     <div class="cta">
      <a class="btn btn-primary" href="${e(offerUrl(priv))}">${priv ? `Start the free ${KIT.shadowDays}-day shadow audit` : "Add Turbo in shadow mode, free"}${ARROW}</a>
      <a class="btn btn-glass" href="${e(KIT.site)}">How Akatheon Turbo works${ARROW}</a>
     </div>
     <div class="terms"><span class="chip ok">One line in your test job</span><span class="chip ok">One signed receipt per CI job</span><span class="chip">Every test still runs in shadow mode</span></div>
    </div>
   </aside>

   <section class="block pushes" id="pushes" aria-labelledby="pushes-h">
    <h2 id="pushes-h">The ${Math.min(PUSHES_SHOWN, s.pushes.length)} slowest pushes</h2>
    <p class="lede">Each linked to its run.${s.pushes.length > PUSHES_SHOWN ? " Every push measured is one click below." : ""}</p>
    <div class="panel">
     <div class="scroll"><table>${PUSH_HEAD}<tbody>${slowest.map(pushRow).join("")}</tbody></table></div>
     ${s.pushes.length > PUSHES_SHOWN ? `<details><summary>Show all ${s.pushes.length} pushes, newest first</summary><div class="scroll"><table>${PUSH_HEAD}<tbody>${all}</tbody></table></div></details>` : ""}
    </div>
   </section>
  </article>
 </div>
</div>

<footer>
 <div class="wrap">
  <div class="defs">
   ${Object.values(s.definitions)
     .map((d) => `<p>${e(d)}</p>`)
     .join("")}
  </div>
  <div class="strip">
   ${logo({ ink: "#13122a", height: 26, id: "au-foot" })}
   <p>Made with ${e(KIT.package)} ${e(KIT.version)} on ${day(generatedAt)}. This file stays on your machine unless you share it. Run your own: npx ci-checkup</p>
   <span class="links"><a href="${e(KIT.discord)}">Ask in Discord</a><a href="${e(KIT.site)}">turbo.akatheon.com</a></span>
  </div>
 </div>
</footer>
</body>
</html>
`;
}
