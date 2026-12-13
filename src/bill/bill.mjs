import { KIT, nextStep } from "../config.mjs";
import { day, dollars, duration, escapeHtml as e, integer, percent } from "../core/format.mjs";
import { billedMinutes, closingLine, summarize, testStepClassifier } from "../core/metrics.mjs";
import { LIST_PRICE_CHECKED, LIST_PRICE_SOURCE, runnerPrice } from "../core/pricing.mjs";
import { sum } from "../core/stats.mjs";
import { ARROW, baseCss, brandBar } from "../report/brand.mjs";
import { offerUrl } from "../report/html.mjs";

/**
 * A one-page CI bill: the window's runner minutes by event, workflow and runner, dollars at GitHub's list price
 * (private repositories), the share of minutes in test steps, re-run minutes, and the hours pull requests waited.
 * Engineer cost appears only when the reader gives an hourly rate. Nothing is projected.
 */
export function billSummary({ repo, runs, since, until, rate = null, testSteps, capped = false }) {
  const isTest = testStepClassifier(testSteps);
  const jobs = new Map();
  for (const run of runs) for (const job of run.jobs ?? []) jobs.set(job.id, { job, run });
  const at = (s) => (s ? Date.parse(s) : Number.NaN);
  const secs = (a, b) => (Number.isFinite(at(a)) && Number.isFinite(at(b)) ? Math.max(0, (at(b) - at(a)) / 1000) : 0);

  const byEvent = {};
  const byWorkflow = {};
  const byOs = {};
  let billed = 0;
  let money = 0;
  let unpriced = 0;
  let testSeconds = 0;
  let jobSeconds = 0;
  let rerunMinutes = 0;
  for (const { job, run } of jobs.values()) {
    const minutes = billedMinutes(job);
    const price = runnerPrice(job.labels);
    jobSeconds += secs(job.started_at, job.completed_at);
    for (const st of job.steps ?? []) if (isTest(st.name)) testSeconds += secs(st.started_at, st.completed_at);
    if ((job.run_attempt ?? 1) > 1) rerunMinutes += minutes;
    if (price.selfHosted) continue;
    billed += minutes;
    byEvent[run.event] = (byEvent[run.event] ?? 0) + minutes;
    byWorkflow[run.name] = (byWorkflow[run.name] ?? 0) + minutes;
    if (price.unknown) {
      unpriced += minutes;
      continue;
    }
    byOs[price.os] = (byOs[price.os] ?? 0) + minutes;
    money += minutes * price.perMinute;
  }

  const pr = summarize({ repo, runs: runs.filter((r) => r.event === "pull_request"), since, until, testSteps });
  const waitHours = sum(pr.pushes.map((p) => p.wait)) / 3600;
  const days = Math.max(1, (Date.parse(until) - Date.parse(since)) / 86_400_000);

  return {
    repo: { name: repo.full_name, private: Boolean(repo.private), url: repo.html_url },
    window: { since, until, days: Math.round(days), runs: runs.length, capped },
    billed,
    dollars: repo.private ? money : null,
    unpriced,
    byEvent,
    byWorkflow: Object.entries(byWorkflow).sort((a, b) => b[1] - a[1]),
    byOs,
    testShare: jobSeconds > 0 ? testSeconds / jobSeconds : null,
    rerunMinutes,
    pr: { pushes: pr.wait.n, median: pr.wait.median, waitHours, engineerCost: rate ? waitHours * rate : null, testShare: pr.testShare },
    rate,
    closing: closingLine(pr),
  };
}

const BILL_CSS = `
.wrap{max-width:1180px;margin:0 auto;padding:0 56px}
main.wrap{padding-top:52px;padding-bottom:72px}
h1{margin-top:20px;font-size:clamp(32px,4vw,54px);line-height:1.06}
.meta{margin:20px 0 0;max-width:72ch;font-size:17px;line-height:1.6;color:var(--mute)}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:36px 0 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.stat{padding:20px 22px 20px 0}
.stat+.stat{padding-left:22px;border-left:1px solid var(--line)}
.stat b{display:block;font:300 clamp(34px,3.2vw,48px)/.95 var(--serif);letter-spacing:-.04em;font-variant-numeric:lining-nums tabular-nums;color:var(--ink)}
.stat span{display:block;margin-top:10px;font-size:14px;line-height:1.4;color:var(--mute)}
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;margin-top:28px;align-items:start}
.panel{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:22px 24px;box-shadow:0 1px 0 rgb(255 255 255/.7) inset,0 18px 40px -32px var(--shadow)}
.wf{grid-column:1/-1}
h2{font-size:22px;font-weight:440;letter-spacing:-.012em;margin:0 0 12px}
table{width:100%;border-collapse:collapse;font-size:14.5px}
th{text-align:left;padding:8px 10px;border-bottom:1px solid var(--rule);font:500 10.5px/1.3 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--faint)}
td{padding:9px 10px;border-bottom:1px solid var(--line);color:var(--ink2);overflow-wrap:anywhere}
th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
tbody tr:last-child td{border-bottom:0}
.n{text-align:right;white-space:nowrap}td.n{font:400 13.5px/1.5 var(--mono);color:var(--ink)}
.close{position:relative;overflow:hidden;margin-top:28px;border:1px solid var(--line);border-radius:16px;background:var(--sheet);padding:26px 28px}
.close::before{content:"";position:absolute;inset:0 0 auto;height:4px;background:var(--verified)}
.close p{margin:10px 0 0;font-size:16px;color:var(--mute)}.close p.kicker{margin:0;font-size:12px;color:var(--verified)}.close .cta{margin-top:18px}.close p strong{color:var(--ink);font-weight:600}
.note{margin:18px 0 0;font-size:13.5px;line-height:1.6;color:var(--faint)}
@media (max-width:760px){.wrap{padding:0 20px}.bar-top .ro{display:none}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stat:nth-child(3){padding-left:0;border-left:0}.stat:nth-child(n+3){border-top:1px solid var(--line)}.cols{grid-template-columns:minmax(0,1fr)}}
@media print{@page{margin:12mm}body{background:#fff;font-size:13px}.bar-top,.close,.btn{-webkit-print-color-adjust:exact;print-color-adjust:exact}.bar-top .in{height:40px}main.wrap{padding:14px 0 0}.wrap{max-width:none;padding:0 4px}h1{font-size:27px;margin-top:8px}.meta{font-size:13px;margin-top:10px}.stats{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:18px}.stat{padding:12px 12px 12px 0}.stat+.stat{padding-left:12px;border-left:1px solid var(--line)}.stat:nth-child(n+3){border-top:0}.stat b{font-size:25px}.stat span{font-size:11.5px}.cols{grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:12px;margin-top:14px}.ev{grid-column:1;grid-row:1}.rn{grid-column:1;grid-row:2}.wf{grid-column:2;grid-row:1/span 2}.panel{padding:12px 14px;box-shadow:none;break-inside:avoid}h2{font-size:16px;margin-bottom:6px}table{font-size:12px}td,th{padding:4px 6px}.close{margin-top:12px;padding:12px 16px;break-inside:avoid}.close .cta{margin-top:10px}.close p{font-size:12.5px}.close p.kicker{font-size:10.5px}.btn{height:34px;font-size:13px}.note{font-size:11px;margin-top:8px}a{color:inherit}html{zoom:.92}.meta{font-size:12px;margin-top:8px}.close{padding:10px 16px}.close .cta{margin-top:8px}.btn{box-shadow:none}}
`;

export function renderBillHtml(b, { generatedAt = new Date().toISOString() } = {}) {
  const rows = (entries) => entries.map(([k, v]) => `<tr><td>${e(k)}</td><td class="n">${integer(v)}</td><td class="n">${percent(b.billed ? v / b.billed : null)}</td></tr>`).join("");
  // The bill prints on one page: the largest few rows, and the rest added up in one row.
  const top = (entries, n, label) => (entries.length <= n ? entries : [...entries.slice(0, n - 1), [`${label} (${entries.length - n + 1})`, entries.slice(n - 1).reduce((t, [, v]) => t + v, 0)]]);
  const money = b.repo.private ? dollars(b.dollars) : "n/a";
  const head = `<thead><tr><th>%s</th><th class="n">Minutes</th><th class="n">Share</th></tr></thead>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>CI bill: ${e(b.repo.name)}</title>
<style>
${baseCss()}
${BILL_CSS}
</style></head><body>
${brandBar({ site: e(KIT.site), tag: "CI bill", right: "Read-only, measured from GitHub's own run records" })}
<main class="wrap">
<p class="kicker"><span class="bolt"></span>CI bill by Akatheon Turbo</p>
<h1>CI bill: ${e(b.repo.name)}</h1>
<p class="meta">${day(b.window.since)} to ${day(b.window.until)} (${b.window.days} ${b.window.days === 1 ? "day" : "days"}), ${integer(b.window.runs)} workflow runs${b.window.capped ? `: the newest ${integer(b.window.runs)}, the most this bill was asked to read, so it covers only these days. Run it with a larger --runs for the whole window` : ""}. Measured from GitHub's own run records; read-only.</p>
<section class="stats">
 <div class="stat"><b>${money}</b><span>${b.repo.private ? "at GitHub list price" : "public repository: GitHub does not bill standard runners here"}</span></div>
 <div class="stat"><b>${integer(b.billed)}</b><span>billed runner minutes</span></div>
 <div class="stat"><b>${percent(b.testShare)}</b><span>of all job time was test steps (every event)</span></div>
 <div class="stat"><b>${b.pr.waitHours.toFixed(1)} h</b><span>pull requests spent waiting for checks (${b.pr.pushes} pushes, median ${duration(b.pr.median)})</span></div>
</section>
<section class="cols">
 <div class="panel ev"><h2>By event</h2><table>${head.replace("%s", "Event")}<tbody>${rows(top(Object.entries(b.byEvent).sort((x, y) => y[1] - x[1]), 6, "Other events"))}</tbody></table></div>
 <div class="panel rn"><h2>By runner</h2><table>${head.replace("%s", "Runner")}<tbody>${rows(Object.entries(b.byOs))}${b.unpriced ? `<tr><td>Larger or unknown runners (not priced)</td><td class="n">${integer(b.unpriced)}</td><td class="n">${percent(b.unpriced / b.billed)}</td></tr>` : ""}</tbody></table></div>
 <div class="panel wf"><h2>By workflow</h2><table>${head.replace("%s", "Workflow")}<tbody>${rows(top(b.byWorkflow, 8, "Other workflows"))}</tbody></table>
<p class="note">Re-runs: ${integer(b.rerunMinutes)} minutes in attempts after the first.${b.rate ? ` Pull-request wait at your rate of ${dollars(b.rate)} an hour: ${dollars(b.pr.engineerCost)}.` : ""}</p></div>
</section>
<section class="close"><p class="kicker"><span class="bolt"></span>Proof on your own commits</p><p><strong>${e(b.closing)}</strong> ${e(nextStep(b.repo.private, { withLink: false }))}</p><p class="cta"><a class="btn btn-primary" href="${e(offerUrl(b.repo.private, "bill"))}">${b.repo.private ? `Start the free ${KIT.shadowDays}-day shadow audit` : "Add Turbo in shadow mode, free"}${ARROW}</a></p></section>
<p class="note">Billed minutes round each job up to a whole minute, as GitHub bills them. Dollars use GitHub's list price for standard hosted runners (${e(LIST_PRICE_CHECKED)}, <a href="${LIST_PRICE_SOURCE}">source</a>); a contract may differ. Self-hosted runners are not billed by GitHub and are not counted. Made with the ${e(KIT.name)} ${e(KIT.version)} on ${day(generatedAt)}; this file stays on your machine unless you share it. Questions: <a href="${e(KIT.discord)}">the Akatheon Turbo Discord</a>.</p>
</main></body></html>
`;
}
