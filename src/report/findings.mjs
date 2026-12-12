import { duration, integer, percent } from "../core/format.mjs";

/**
 * The findings a checkup leads with, each from a figure already measured and linked to where it came from. Nothing
 * here is a forecast: a finding says what happened in the window read, and only when it clears a floor that makes it
 * worth a team's attention. `tone` says what kind of cost it is: `run` (time spent running), `held` (time spent
 * waiting or redone), `broken` (a push that failed).
 */
export function findings(summary) {
  const s = summary;
  const out = [];
  if (s.wait.n === 0) return out;
  const totalPath = Object.values(s.path).reduce((a, b) => a + b, 0);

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
  if (s.reruns.runs >= 1) {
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
  return out;
}
