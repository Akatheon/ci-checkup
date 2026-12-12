import { duration, integer, percent } from "../core/format.mjs";
import { DOCS, groupChecks } from "../core/workflows.mjs";

/**
 * The findings a checkup leads with, each from a figure already measured and linked to where it came from. Nothing
 * here is a forecast: a finding says what happened in the window read, and only when it clears a floor that makes it
 * worth a team's attention. `tone` says what kind of cost it is: `run` (time spent running), `held` (time spent
 * waiting or redone), `broken` (a push that failed).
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
  if (checks.prTarget.length) {
    const h = checks.prTarget[0];
    out.push({
      key: "prtarget",
      tone: "broken",
      label: "Untrusted code",
      title: "A pull_request_target workflow checks out the pull request's own code",
      detail: `${where(h)}. GitHub's docs: "${DOCS.prTarget.quote}" These workflows can reach the repository's secrets and write access.`,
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
  const ORDER = ["falsegreen", "prtarget", "tail", "flaky", "tests", "failures", "machines", "unpinned", "reruns", "nontest"];
  const ordered = () => out.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  // What the workflow files allow is read at one commit and stands without a single measured push.
  if (s.wait.n === 0) return ordered();

  if (s.wait.p90Push) {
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
  if (s.testShare !== null && s.testShare >= 0.15) {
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
      detail: `Each one meant a fix and another full wait. Counted on each push's first attempt.${other > 0 ? ` ${other} more failed another check.` : ""}`,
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
  if (totalPath > 0 && s.path.nontest / totalPath >= 0.2) {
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
