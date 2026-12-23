import { duration, integer, percent } from "../core/format.mjs";
import { PER_MINUTE, macMinutes } from "../core/pricing.mjs";
import { DOCS, SELECTORS, groupChecks } from "../core/workflows.mjs";
import { withFix } from "./fixes.mjs";

const plural = (n, one, many) => (n === 1 ? one : many);
/** A per-minute price as GitHub lists it: $0.062. */
const perMinute = (usd) => "$" + usd.toFixed(3);
const base = (path) => String(path).split("/").pop();
/** "2022-09-05" as "September 2022". */
const monthYear = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Sharpest first: a check that lies, then an answer that cannot be trusted, then time spent for nothing, then the wait. */
export const ORDER = ["falsegreen", "piped", "prtarget", "untested", "selector", "flaky", "superseded", "failures", "removed", "tail", "tests", "machines", "nontest", "skips", "macos", "unpinned", "play16k", "reruns"];

const guardsOf = (h) => (h.guards ?? []).filter((g) => g !== "read-only");
const isAre = (n) => (n === 1 ? "is" : "are");

/**
 * What the pull_request_target jobs were seen to check first. Such a job gets the repository's secrets whatever its
 * token may do (GitHub's docs, "Securely using pull_request_target"), so a read-only token is said and clears nothing,
 * and a job that checks nothing is never hidden behind one that does.
 */
export function guardLine(hits) {
  const open = hits.filter((h) => !guardsOf(h).length);
  const readOnly = hits.every((h) => (h.guards ?? []).includes("read-only"));
  const reach = readOnly ? "the repository's secrets, though the token can only read" : "the repository's secrets and write access";
  if (open.length) return `${hits.length === 1 ? "This workflow" : open.length === hits.length ? "These workflows" : `${open.length} of these ${hits.length} ${isAre(open.length)} seen to check nothing first, and`} can reach ${reach}.`;
  const seen = [...new Set(hits.flatMap(guardsOf))];
  const list = seen.length > 1 ? `${seen.slice(0, -1).join(", ")} and ${seen.at(-1)}` : seen[0];
  return `${hits.length === 1 ? "It checks" : "Each checks something first:"} ${list}${hits.length === 1 ? " first" : ""}. Make sure that is enough, because the job can reach ${reach}.`;
}

/**
 * The findings a checkup leads with, each from a figure already measured and linked to where it came from. Nothing
 * here is a forecast: a finding says what happened in the window read, and only when it clears a floor that makes it
 * worth a team's attention. `tone` says what kind of cost it is: `run` (time spent running), `held` (time spent
 * waiting or redone), `broken` (a push that failed). They come sharpest first, each with what to do about it (`fix`).
 */
export function findings(summary) {
  const s = summary;
  const out = [];
  const totalPath = Object.values(s.path).reduce((a, b) => a + b, 0);
  const checks = groupChecks(s.workflows);
  const where = (h) => `${h.path}, line ${h.line}`;

  if (checks.falseGreen.length) {
    const h = checks.falseGreen[0];
    const n = checks.falseGreen.length;
    const jobsToo = checks.falseGreen.some((x) => x.kind === "continue-job");
    const how = h.kind === "swallowed" ? "`|| true` swallows the test command's failure" : h.kind === "continue-job" ? "`continue-on-error: true` on a job that runs tests" : "`continue-on-error: true` on a test step";
    out.push({
      key: "falsegreen",
      tone: "broken",
      label: "False green",
      title: `${n} test ${jobsToo ? (n === 1 ? "job" : "steps or jobs") : n === 1 ? "step" : "steps"} ${n === 1 ? "reports" : "report"} success even when the tests fail`,
      detail: `${how} (${where(h)}). GitHub's docs: "${h.kind === "continue-job" ? DOCS.continueJob.quote : DOCS.continueStep.quote}"`,
      url: h.url,
      link: "Open that line",
    });
  }
  if (checks.piped.length) {
    const h = checks.piped[0];
    const n = checks.piped.length;
    out.push({
      key: "piped",
      tone: "broken",
      label: "Lost in a pipe",
      title: `${n} test ${n === 1 ? "step passes" : "steps pass"} even when the tests fail, because of a pipe`,
      detail: `The step takes the result of the command after the \`|\`, not the tests' (${where(h)}). GitHub's docs: "${DOCS.pipe.quote}" This step does not set it.`,
      url: h.url,
      link: "Open that line",
    });
  }
  if (checks.prTarget.length) {
    // The place that checks the least leads.
    const h = [...checks.prTarget].sort((x, y) => guardsOf(x).length - guardsOf(y).length)[0];
    out.push({
      key: "prtarget",
      tone: "broken",
      label: "Untrusted code",
      title: "A pull_request_target workflow checks out the pull request's own code",
      detail: `${where(h)}. GitHub's docs: "${DOCS.prTarget.quote}" ${guardLine(checks.prTarget)}`,
      url: h.url,
      link: "Open that line",
    });
  }

  if (checks.unpinned.length) {
    const actions = [...new Set(checks.unpinned.map((h) => h.action))];
    out.push({
      key: "unpinned",
      tone: "held",
      label: "Supply chain",
      title: `${actions.length} third-party ${actions.length === 1 ? "action is" : "actions are"} pinned to a tag, not a commit`,
      detail: `${actions.slice(0, 3).join(", ")}${actions.length > 3 ? ` and ${actions.length - 3} more` : ""}, in ${checks.unpinned.length} ${checks.unpinned.length === 1 ? "place" : "places"}. GitHub's docs: "${DOCS.pinning.quote}"`,
      url: "#workflows",
      link: "See every pin",
    });
  }
  // The tests themselves: read from pull requests' changed files and the checkout, they stand without a measured push.
  const suite = s.suite ?? {};
  const untested = suite.untested;
  if (untested?.skipped.length) {
    const seen = untested.skipped.filter((p) => p.confirmed);
    const first = seen[0] ?? untested.skipped[0];
    const n = seen.length || untested.skipped.length;
    out.push({
      key: "untested",
      tone: seen.length ? "broken" : "held",
      label: "Untested changes",
      title: seen.length
        ? `${n} of the last ${untested.read} pull requests changed code and their CI ran no test`
        : `${n} of the last ${untested.read} pull requests changed code that no test workflow's paths filter matches`,
      detail: `Every workflow that runs tests here has a paths filter (${untested.workflows.map((w) => base(w.path)).join(", ")}), and these changes matched none${
        seen.length ? "; the runs read for them had no test step" : " (today's filters, applied to each pull request's files)"
      }. GitHub's docs: "${DOCS.paths.quote}" First: #${first.number}, which changed ${first.files.join(", ")}.`,
      url: first.url,
      link: "Open that pull request",
    });
  }
  for (const x of suite.selectors ?? []) {
    const sel = SELECTORS[x.tool];
    const n = x.exposed?.length ?? 0;
    if (suite.prs?.checked && n === 0) continue;
    out.push({
      key: "selector",
      tone: n ? "broken" : "held",
      label: "Test selection",
      title: n ? `${n} of the last ${x.read} pull requests changed files ${sel.name} does not follow, by its own docs` : `Tests here are picked by ${sel.name}`,
      detail: `${sel.name} runs in ${x.hit.path}, line ${x.hit.line}. Its docs: "${sel.quote}"${n ? ` First: #${x.exposed[0].number}, which changed ${x.exposed[0].files.join(", ")}.` : ""}`,
      url: n ? x.exposed[0].url : x.hit.url,
      link: n ? "Open that pull request" : "Open that line",
    });
  }
  const removed = suite.removed;
  if (removed?.checked && removed.total > 0) {
    const top = removed.prs[0];
    out.push({
      key: "removed",
      tone: "held",
      label: "Removed tests",
      title: `${removed.atLeast ? "At least " : ""}${removed.total} ${plural(removed.total, "test was", "tests were")} removed by ${removed.prs.length} merged pull ${plural(removed.prs.length, "request", "requests")}`,
      detail: `Test definitions removed minus added, per pull request, over the last ${removed.merged} merged: a test moved or renamed counts nothing. Most removals are meant; each is worth a second look. The most: #${top.number}, ${top.net} ${plural(top.net, "test", "tests")}.`,
      url: top.url,
      link: "Open that pull request",
    });
  }
  const skips = suite.skips;
  if (skips?.checked && skips.total > 0) {
    out.push({
      key: "skips",
      tone: "held",
      label: "Switched off",
      title: `${skips.total} ${plural(skips.total, "test is", "tests are")} switched off with a skip marker${skips.oldest ? `, the oldest since ${monthYear(skips.oldest.since)}` : ""}`,
      detail: `In ${skips.files} test ${plural(skips.files, "file", "files")}: ${Object.entries(skips.byKind).map(([k, n]) => `${n} ${k}`).join(", ")}. Counted in this checkout; a conditional skip (skipif, skipIf) is not counted.`,
      url: skips.oldest?.url ?? "#suite",
      link: skips.oldest?.url ? "Open the oldest" : "See them all",
    });
  }
  if (suite.android) {
    out.push({
      key: "play16k",
      tone: "held",
      label: "Google Play",
      title: "Android native code here: Google Play's 16 KB page rule starts February 1, 2027",
      detail: `Found: ${suite.android.signals.map((x) => `${x.kind} (${x.path})`).join(", ")}. Android's docs: "${suite.android.quote}" Whether a build already supports 16 KB pages takes a build to tell.`,
      url: suite.android.url,
      link: "Read Android's page",
    });
  }

  const ordered = () => out.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)).map((f) => withFix(f, s));
  // What the workflow files allow is read at one commit and stands without a single measured push.
  if (s.wait.n === 0) return ordered();

  // Where even the slow pushes answer within five minutes, the shape of the wait is no problem to fix.
  const slow = s.wait.p90 >= 300;
  if (s.wait.p90Push && slow) {
    out.push({
      key: "tail",
      tone: "run",
      label: "Wait",
      title: `The slowest 10% of pushes waited ${duration(s.wait.p90)} or more for CI`,
      detail: `Half waited ${duration(s.wait.median)} or less, over ${s.wait.n} ${s.wait.basis}.`,
      url: s.wait.p90Push.url,
      link: "Open that run",
    });
  }
  if (s.testShare !== null && s.testShare >= 0.15 && slow) {
    out.push({
      key: "tests",
      tone: "run",
      label: "Tests",
      title: `${percent(s.testShare)} of the wait was test steps`,
      detail: `${duration(s.path.tests)} of test steps on the slowest paths, summed. How much of it each pull request needed cannot be read from history; a shadow run measures it.`,
      url: "#steps",
      link: "See the steps counted",
    });
  }
  const lanes = s.machineWait.byLane ?? [];
  const lane = lanes[0];
  if (lane && lane.p90 !== null && lane.p90 >= 60) {
    out.push({
      key: "machines",
      tone: "held",
      label: "Machines",
      title:
        lanes.length > 1
          ? `The slowest 10% of ${lane.lane} jobs sat queued ${duration(lane.p90)} or more before starting`
          : `The slowest 10% of jobs sat queued ${duration(lane.p90)} or more before starting`,
      detail: `Half of all jobs started within ${duration(s.machineWait.median)}. Queued time comes from runner supply and concurrency limits, before any step runs.`,
      url: "#runners",
      link: "See every runner lane",
    });
  }
  const failedTests = s.wait.failedTestPushes ?? 0;
  if (s.wait.n >= 5 && failedTests / s.wait.n >= 0.1) {
    const other = s.wait.failedPushes - failedTests;
    out.push({
      key: "failures",
      tone: "broken",
      label: "Failures",
      title: `${failedTests} of ${s.wait.n} pushes failed in a test job (${percent(failedTests / s.wait.n)})`,
      detail: `${s.wait.medianRed ? `Half of them learned it ${duration(s.wait.medianRed)} or more after the push. ` : ""}Each one meant a fix and another full wait. Counted on each push's first attempt.${other > 0 ? ` ${other} more failed another check.` : ""}`,
      url: "#pushes",
      link: "See the pushes",
    });
  }
  const flaky = s.flaky ?? { jobs: [] };
  if (flaky.jobs.length) {
    const first = flaky.jobs[0];
    out.push({
      key: "flaky",
      tone: "broken",
      label: "Flaky",
      title: `${flaky.jobs.length} test ${flaky.jobs.length === 1 ? "job" : "jobs"} failed, then passed on the same commit`,
      detail: `Same code, different answer, in ${flaky.pullRequests} pull ${flaky.pullRequests === 1 ? "request" : "requests"}. The re-runs took ${integer(flaky.minutes)} runner minutes${flaky.medianDelay ? `, and green came a median ${duration(flaky.medianDelay)} after the red` : ""}. First seen: ${first.job}.`,
      url: first.failedUrl,
      link: "Open the failed attempt",
    });
  }
  const sup = s.superseded;
  if (sup && sup.runs >= 2 && sup.minutes >= 5) {
    const top = sup.top[0];
    out.push({
      key: "superseded",
      tone: "held",
      label: "Replaced runs",
      title: `${sup.runs} runs kept going after a newer push replaced them, for ${integer(sup.minutes)} runner minutes`,
      detail: `Their answer was about a commit that was already out of date. Most of it: ${sup.workflows
        .slice(0, 2)
        .map((w) => `${w.workflow} (${integer(w.minutes)} minutes)`)
        .join(", ")}.`,
      url: top.url,
      link: "Open the longest one",
    });
  }
  if (s.reruns.runs >= 1 && !flaky.jobs.length) {
    out.push({
      key: "reruns",
      tone: "held",
      label: "Re-runs",
      title: `${s.reruns.runs} ${s.reruns.runs === 1 ? "run was" : "runs were"} re-run, ${integer(s.reruns.minutes)} runner minutes spent again`,
      detail: "Attempts after the first, on the same commit. A run that passes on a second try is often a flaky test or job.",
      url: "#pushes",
      link: "See the pushes",
    });
  }
  const mac = macMinutes(s.minutes);
  if (mac.minutes > 0 && mac.share >= 0.1) {
    const lane = (s.machineWait.byLane ?? []).find((l) => l.lane === "macOS");
    out.push({
      key: "macos",
      tone: "run",
      label: "macOS",
      title: `macOS jobs used ${percent(mac.share)} of all runner minutes`,
      detail: `${integer(mac.minutes)} of ${integer(s.minutes.billed)} billed minutes.${
        s.repo.private
          ? ` At GitHub's list price a macOS minute is ${perMinute(PER_MINUTE.macOS)} and a Linux minute ${perMinute(PER_MINUTE.Linux)}.`
          : ` Free on a public repository; on a private one GitHub lists a macOS minute at ${perMinute(PER_MINUTE.macOS)}, a Linux minute at ${perMinute(PER_MINUTE.Linux)}.`
      }${lane?.p90 ? ` The slowest 10% of macOS jobs sat queued ${duration(lane.p90)} or more.` : ""}`,
      url: "#runners",
      link: "See every runner lane",
    });
  }
  if (totalPath > 0 && s.path.nontest / totalPath >= 0.2 && slow) {
    out.push({
      key: "nontest",
      tone: "run",
      label: "Other jobs",
      title: `${percent(s.path.nontest / totalPath)} of the wait was jobs that ran no tests`,
      detail: "Builds, benchmarks and bots that a pull request waited for on its slowest path.",
      url: "#jobs",
      link: "See the slowest jobs",
    });
  }
  return ordered();
}
