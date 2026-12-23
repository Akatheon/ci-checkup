import { duration, percent } from "./format.mjs";
import { groupChecks } from "./workflows.mjs";

/**
 * The pipeline's grade, from what the checkup measured and nothing else. It starts at 100 and loses points for each
 * thing found, each deduction printed with the figure behind it, so anyone can check the arithmetic. It predicts
 * nothing: a grade says what the window read looked like.
 */
export const MIN_PUSHES = 5;

const MIN = 60;
const LETTERS = [
  [90, "A"],
  [80, "B"],
  [70, "C"],
  [60, "D"],
  [0, "F"],
];

const letterFor = (score) => LETTERS.find(([floor]) => score >= floor)[1];

/**
 * The shortest way to the next letter up, by the rubric's own arithmetic: the fewest deductions that, cleared, reach it,
 * the largest first. Not a forecast of anything but this score. Null at an A.
 */
export function nextGrade(score, deductions) {
  const up = LETTERS.filter(([floor]) => floor > score).at(-1);
  if (!up) return null;
  const clear = [];
  let reached = score;
  for (const d of [...deductions].sort((a, b) => b.points - a.points)) {
    if (reached >= up[0]) break;
    clear.push(d);
    reached += d.points;
  }
  return { letter: letterFor(reached), score: reached, clear };
}

export function gradeCheckup(summary) {
  const s = summary;
  if (!s || s.wait.n < MIN_PUSHES) {
    return { graded: false, reason: `Not graded: fewer than ${MIN_PUSHES} pushes measured.` };
  }
  // When no measured push ran a step recognised as a test, the grade would read the pipeline without its tests: the test
  // failures and the flaky test jobs would all read zero. (A slowest path through a job with no tests, while other jobs
  // ran them, is a measurement and is graded.) --test-steps names the steps the default pattern missed.
  if (s.wait.basis && s.wait.basis !== "pushes that ran tests") {
    return { graded: false, reason: "Not graded: no step in these pushes was recognised as a test step. Name yours with --test-steps \"<regex>\" and run it again." };
  }
  const deductions = [];
  const aside = [];
  const take = (area, points, why) => {
    if (points > 0) deductions.push({ area, points, why });
  };

  const m = s.wait.median ?? 0;
  take("Wait", m > 20 * MIN ? 20 : m > 15 * MIN ? 15 : m > 10 * MIN ? 10 : m > 5 * MIN ? 5 : 0, `Median pull-request wait ${duration(m)} (over ${m > 20 * MIN ? 20 : m > 15 * MIN ? 15 : m > 10 * MIN ? 10 : 5} minutes)`);
  const p = s.wait.p90 ?? 0;
  take("Wait", p > 30 * MIN ? 10 : p > 15 * MIN ? 5 : 0, `The slowest 10% waited ${duration(p)} or more (over ${p > 30 * MIN ? 30 : 15} minutes)`);

  const flaky = s.flaky ?? { jobs: [], runs: 0 };
  if (flaky.jobs.length > 0) {
    // Pushes over pushes: the measured pushes that had a flaky test job, out of the pushes measured.
    const pushes = flaky.pushes ?? 0;
    const share = pushes / s.wait.n;
    const where = pushes > 0 ? `in ${pushes} of ${s.wait.n} pushes measured` : `in ${flaky.runs} ${flaky.runs === 1 ? "run" : "runs"} read`;
    take("Flaky", share >= 0.1 ? 15 : share >= 0.05 ? 10 : 5, `${flaky.jobs.length} test ${flaky.jobs.length === 1 ? "job" : "jobs"} failed, then passed on the same commit (${where})`);
  }

  const failed = (s.wait.failedTestPushes ?? 0) / s.wait.n;
  take("Failures", failed >= 0.35 ? 10 : failed >= 0.2 ? 5 : 0, `${percent(failed)} of pushes failed a test job on the first attempt (${failed >= 0.35 ? "35" : "20"}% or more)`);

  const lane = s.machineWait?.byLane?.[0];
  if (lane && lane.p90 !== null) {
    take("Machines", lane.p90 >= 10 * MIN ? 10 : lane.p90 >= 2 * MIN ? 5 : 0, `The slowest 10% of ${lane.lane} jobs sat queued ${duration(lane.p90)} or more (${lane.p90 >= 10 * MIN ? "10" : "2"} minutes or more)`);
  }

  const w = s.workflows;
  if (w?.checked) {
    const g = groupChecks(w);
    if (g.falseGreen.length) take("Workflows", 15, `${g.falseGreen.length} test ${g.falseGreen.length === 1 ? "step or job reports" : "steps or jobs report"} success even when the tests fail`);
    if (g.prTarget.length) take("Workflows", 15, `A pull_request_target workflow checks out the pull request's code`);
    // Newer checks are reported and not graded until the rubric says so: a result lost in a pipe, and pins inside the
    // repository's own actions.
    const actions = new Set(g.unpinned.filter((h) => !h.inAction).map((h) => h.action)).size;
    if (g.piped.length) aside.push(`${g.piped.length} test ${g.piped.length === 1 ? "step" : "steps"} whose failure a pipe hides ${g.piped.length === 1 ? "is" : "are"} listed above and cost no points here.`);
    const inside = new Set(g.unpinned.filter((h) => h.inAction).map((h) => h.action)).size;
    if (inside) aside.push(`${inside} ${inside === 1 ? "action" : "actions"} pinned to a tag inside the repository's own actions ${inside === 1 ? "is" : "are"} listed above and cost no points here.`);
    if (actions) take("Workflows", actions >= 10 ? 10 : 5, `${actions} third-party ${actions === 1 ? "action is" : "actions are"} pinned to a tag, not a commit`);
  }

  const score = Math.max(0, 100 - deductions.reduce((a, d) => a + d.points, 0));
  const letter = letterFor(score);
  return {
    graded: true,
    letter,
    score,
    deductions,
    next: nextGrade(score, deductions),
    workflowsChecked: Boolean(w?.checked),
    note:
      [
        !w?.checked
          ? "The workflow files were not read, so their checks are not in this grade."
          : w.total > w.files
            ? `The workflow checks read the first ${w.files} of ${w.total} workflow files.`
            : w.unread?.length
              ? `${w.unread.length} workflow or action ${w.unread.length === 1 ? "file could not be read and is" : "files could not be read and are"} not in this grade.`
              : null,
        ...aside,
      ]
        .filter(Boolean)
        .join(" ") || null,
  };
}
