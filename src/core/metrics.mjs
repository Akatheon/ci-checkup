import { KIT } from "../config.mjs";
import { runnerPrice } from "./pricing.mjs";
import { itemAtMedian, itemAtPercentile, median, percentile, sum } from "./stats.mjs";

/**
 * The one definition of every figure this kit prints. The report, the badge, the no-install page, the MCP server and
 * the index all call `summarize`, so a number means the same thing wherever it appears.
 */
export const DEFINITIONS = {
  push: "A push: the pull_request workflow runs GitHub started together (within 2 minutes) for one head commit. Runs started later for the same commit, by a label or a re-open, are not part of its wait.",
  wait:
    "Pull-request wait: from the first of a push's runs being created to the last of its jobs finishing, first attempt only (wall clock). The headline figures count pushes where some job ran a test step; the others (a docs build, a release draft) are counted apart. Pushes with a cancelled or never-started run are left out and counted.",
  path:
    "The slowest path: from the job that finished last, back through each job it waited for, to the start. Its time is split into waiting for the run to start, waiting for a machine, steps before the tests, test steps, steps after the tests, jobs that ran no tests (builds, benchmarks, bots), and the rest (waits between jobs, gaps between steps).",
  machineWait:
    "Waiting for a machine: from a job being created to a runner starting it. The bar counts it on the slowest path only; the per-job figures count every first-attempt job, so most jobs can start in seconds while a few hold the whole push.",
  testShare:
    "Test share: the test steps on each push's slowest path, summed, as a share of all the pushes' wait summed. A step counts as a test when its name matches the test pattern; the report lists every step it counted.",
  runnerMinutes:
    "Runner minutes: each job's run time rounded up to a whole minute, as GitHub bills it, over every job and every attempt in the window.",
  totalWait: "Total wait: the wait of every push counted in the headline, added up. It is time pull requests spent waiting, not time people spent idle.",
  superseded:
    "Runs a newer push replaced: a pull-request run still going when a newer commit of the same branch started the same workflow, and not cancelled. The minutes are its jobs' run time after that moment.",
  reruns: "Re-runs: runs with more than one attempt, and the runner minutes of attempts after the first.",
  flaky:
    "Same commit, different answer: a job that failed on one attempt of a run and passed on a later attempt of that run, so on the same commit and the same code. The delay is how long after the failed attempt the passing one finished.",
  grade:
    "The grade starts at 100 and loses the points listed beside it for what this checkup measured: the wait, flaky and failing jobs, queued time, and what the workflow files allow. A 90 or more is an A, 80 a B, 70 a C, 60 a D, and below that an F. It is not graded under 5 pushes.",
};

/** Step names that count as tests by default. A step also has to not start like setup or upload. */
export const DEFAULT_TEST_STEP =
  /\b(tests?|testing|pytest|py\.test|vitest|jest|mocha|unittest|specs?|e2e|tox|nox|playwright|cypress|rspec|phpunit|ctest|nextest|junit)\b/i;
export const NOT_A_TEST_STEP =
  /^(post\b|set ?up\b|install|uninstall|fetch|find\b|get\b|download test|upload|download|publish|cache|restore|save|checkout|login|archive|store|collect|report|annotate|summar)|^run\s+((echo|printf|mkdir|cp|mv|rm|cat|grep|curl|git|pip3?|(uv|poetry|pdm)\s+(sync|install|add|pip|lock)|(npm|pnpm|yarn|bun)\s+(ci|i|install|add))\s|test\s+[-!"$]|\[)(?!.*(&&|;))/i;
/** Words that say a test tool is being prepared, not run, wherever they sit in the name. */
const PREPARING = /\b(install(s|ing)?|set ?up|cache[sd]?|caching|restore|deps|dependencies|browsers?)\b/i;
/** A word that says tests run, not only which tool is involved. */
const RUNS_TESTS = /\b(tests?|testing|specs?|e2e|pytest|py\.test|unittest|tox|nox|rspec|phpunit|ctest|nextest)\b/i;

/**
 * What a step's name says it does. A step that only calls an action (`Run owner/repo/path@ref`) is named for the
 * action's own last path segment: `vitest-dev/vitest/.github/actions/setup-and-cache@...` is a setup step, though the
 * repository's name contains a test tool.
 */
export function stepLabel(name) {
  const n = String(name ?? "").trim();
  const m = n.match(/^Run\s+([\w.-]+\/[\w./-]+?)@\S+$/) || n.match(/^Run\s+(\.\/[\w./-]+)$/);
  if (!m) return n;
  const segments = m[1].split("/").filter(Boolean);
  return segments[segments.length - 1] ?? n;
}

/** A classifier for step names: the default pattern, or a team's own (`--test-steps`), which replaces it whole. */
export function testStepClassifier(custom) {
  if (custom) {
    const re = custom instanceof RegExp ? custom : new RegExp(custom, "i");
    return (name) => re.test(String(name ?? ""));
  }
  return (name) => {
    const n = stepLabel(name);
    if (!DEFAULT_TEST_STEP.test(n) || NOT_A_TEST_STEP.test(n)) return false;
    // "Playwright install deps" names a test tool and prepares it: not a test step. "Run tests and cache" runs tests,
    // and so does "jest --no-cache": a command's own flags say nothing about preparing.
    const words = n.replace(/(^|\s)--?[\w-]+(=\S*)?/g, " ");
    if (PREPARING.test(words) && !RUNS_TESTS.test(words)) return false;
    return true;
  };
}

const at = (s) => (s ? Date.parse(s) : Number.NaN);
const seconds = (from, to) => (Number.isFinite(from) && Number.isFinite(to) ? Math.max(0, (to - from) / 1000) : 0);
const attemptOf = (job) => job.run_attempt ?? 1;

/** Conclusions that mean a run never gave the push an answer: such pushes have no wait to measure. */
const NO_ANSWER = new Set(["cancelled", "startup_failure", "action_required", "stale"]);

/** Runs created within this long of a push's first run belong to it; later ones (labels, re-opens) do not. */
export const PUSH_WINDOW_MS = 120_000;
/** A job counts as waited for when it finished at most this long after the next job on the path was created. */
const HANDOFF_SLACK_MS = 5_000;

/** Splits one job's own time into the segments of `DEFINITIONS.path`. A job with no test step is `nontest` whole. */
export function splitJob(job, isTest) {
  const steps = [...(job.steps ?? [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  let setup = 0;
  let tests = 0;
  let after = 0;
  let seenTest = false;
  const testSteps = [];
  for (const step of steps) {
    const d = seconds(at(step.started_at), at(step.completed_at));
    if (isTest(step.name)) {
      seenTest = true;
      tests += d;
      testSteps.push(step.name);
    } else if (seenTest) {
      after += d;
    } else {
      setup += d;
    }
  }
  const machine = seconds(at(job.created_at), at(job.started_at));
  if (!seenTest) return { machine, setup: 0, tests: 0, after: 0, nontest: setup, testSteps };
  return { machine, setup, tests, after, nontest: 0, testSteps };
}

/**
 * The chain of jobs that held a push's wait: the job that finished last, then the job it was waiting for (the one
 * that finished last before it was created), and so on back to the start.
 */
export function slowestChain(jobs, start) {
  const done = jobs.filter((j) => Number.isFinite(at(j.completed_at)));
  if (done.length === 0) return [];
  let current = done.reduce((a, b) => (at(b.completed_at) > at(a.completed_at) ? b : a));
  const chain = [current];
  const seen = new Set([current.id]);
  while (at(current.created_at) - start > HANDOFF_SLACK_MS) {
    const created = at(current.created_at);
    // A job waits only for jobs of its own run (`needs`); a job in another workflow finishing then is a coincidence.
    const before = done.filter(
      (j) => !seen.has(j.id) && j.run_id === current.run_id && at(j.completed_at) <= created + HANDOFF_SLACK_MS && at(j.completed_at) > start,
    );
    if (before.length === 0) break;
    current = before.reduce((a, b) => (at(b.completed_at) > at(a.completed_at) ? b : a));
    seen.add(current.id);
    chain.unshift(current);
  }
  return chain;
}

/** The slowest path of a push, split into segments that add up to its wait. */
export function splitPath(chain, start, wait, isTest) {
  const path = { before: 0, machine: 0, setup: 0, tests: 0, after: 0, nontest: 0, other: 0, testSteps: [] };
  if (chain.length === 0) return path;
  path.before = seconds(start, at(chain[0].created_at));
  for (const job of chain) {
    const part = splitJob(job, isTest);
    path.machine += part.machine;
    path.setup += part.setup;
    path.tests += part.tests;
    path.after += part.after;
    path.nontest += part.nontest;
    path.testSteps.push(...part.testSteps);
  }
  const known = path.before + path.machine + path.setup + path.tests + path.after + path.nontest;
  path.other = Math.max(0, wait - known);
  return path;
}

/**
 * Groups runs (each with `jobs`: every attempt) into pushes: runs for one head commit created within
 * `PUSH_WINDOW_MS` of the first. Later runs for the same commit start a group of their own, marked `later`.
 */
export function groupPushes(runs) {
  const byCommit = new Map();
  for (const run of runs) {
    if (!byCommit.has(run.head_sha)) byCommit.set(run.head_sha, []);
    byCommit.get(run.head_sha).push(run);
  }
  const pushes = [];
  for (const [sha, list] of byCommit) {
    list.sort((a, b) => at(a.created_at) - at(b.created_at));
    let group = null;
    for (const run of list) {
      if (!group || at(run.created_at) - group.first > PUSH_WINDOW_MS) {
        group = { sha, runs: [], first: at(run.created_at), later: pushes.some((p) => p.sha === sha) };
        pushes.push(group);
      }
      group.runs.push(run);
    }
  }
  return pushes;
}

/** One push measured: its wait, its slowest path, and the runs it links to. `excluded` says why one was not. */
export function measurePush(push, isTest) {
  if (push.later) return { excluded: "later runs for an already measured commit" };
  const ranTestStep = (run) =>
    (run.jobs ?? []).some((j) => (j.steps ?? []).some((st) => isTest(st.name) && seconds(at(st.started_at), at(st.completed_at)) > 0));
  if (push.runs.some((r) => r.status !== "completed")) return { excluded: "in progress" };
  // A cancelled run that ran tests means the push never got its answer (a newer push superseded it). Other runs
  // with no answer (a bot cancelled, a fork's run awaiting approval) are set aside and the push is measured without them.
  const superseded = push.runs.find((r) => NO_ANSWER.has(r.conclusion) && ranTestStep(r));
  if (superseded) return { excluded: superseded.conclusion === "cancelled" ? "cancelled before tests finished" : superseded.conclusion };
  const runs = push.runs.filter((r) => !NO_ANSWER.has(r.conclusion) && r.conclusion !== "skipped");
  if (runs.length === 0) return { excluded: "no run finished" };
  const jobs = runs.flatMap((r) => (r.jobs ?? []).filter((j) => attemptOf(j) === 1).map((j) => ({ ...j, _run: r })));
  if (!jobs.some((j) => Number.isFinite(at(j.completed_at)))) return { excluded: "no jobs" };
  const start = Math.min(...runs.map((r) => at(r.created_at)).filter(Number.isFinite));
  const chain = slowestChain(jobs, start);
  const last = chain[chain.length - 1];
  const wait = seconds(start, at(last.completed_at));
  const path = splitPath(chain, start, wait, isTest);
  const pr = runs.find((r) => r.pull_requests?.length)?.pull_requests?.[0]?.number ?? null;
  // Results of the first attempt, the one whose wait is measured: any failing job, and a failing job in a run that ran tests.
  const failing = (j) => j.conclusion === "failure" || j.conclusion === "timed_out";
  const failed = jobs.some(failing);
  const testRuns = new Set(runs.filter((r) => ranTestStep(r)).map((r) => r.id));
  const failedTests = jobs.some((j) => failing(j) && testRuns.has(j._run.id));
  // How long the push waited to learn its tests failed: to the end of the first failing job in a run that ran tests.
  const reds = jobs.filter((j) => failing(j) && testRuns.has(j._run.id)).map((j) => at(j.completed_at)).filter(Number.isFinite);
  const ranTests = jobs.some((j) => (j.steps ?? []).some((st) => isTest(st.name) && seconds(at(st.started_at), at(st.completed_at)) > 0));
  return {
    sha: push.sha,
    pr,
    ranTests,
    startedAt: new Date(start).toISOString(),
    wait,
    failed,
    failedTests,
    red: reds.length ? seconds(start, Math.min(...reds)) : null,
    path,
    chain: chain.map((j) => ({ name: j.name, workflow: j._run.name, url: j.html_url })),
    lastJob: { name: last.name, url: last.html_url, workflow: last._run.name },
    runUrls: runs.map((r) => r.html_url),
    url: last._run.html_url,
  };
}

/**
 * Same commit, different answer: a job that failed on one attempt of a run and passed on a later attempt of the same
 * run, so on the same commit. Each is linked to both attempts. `delay` is, per run, how long after the failed
 * attempt's last job the passing attempt's last job finished: the extra time that pull request waited for green.
 */
export function sameCommitFlakes(runs, isTest = testStepClassifier()) {
  const jobs = [];
  const delays = [];
  let minutes = 0;
  const pullRequests = new Set();
  let flakyRuns = 0;
  const shas = new Set();
  const failing = (j) => j.conclusion === "failure" || j.conclusion === "timed_out";
  for (const run of runs) {
    const list = run.jobs ?? [];
    if (new Set(list.map(attemptOf)).size < 2) continue;
    const byName = new Map();
    for (const job of list) {
      if (!byName.has(job.name)) byName.set(job.name, []);
      byName.get(job.name).push(job);
    }
    let failedAttempt = null;
    let passedAttempt = null;
    for (const [name, attempts] of byName) {
      // Only jobs that run tests: a re-run label gate or deploy job is not a flaky test.
      if (!attempts.some((j) => (j.steps ?? []).some((st) => isTest(st.name)))) continue;
      attempts.sort((a, b) => attemptOf(a) - attemptOf(b));
      const f = attempts.findIndex(failing);
      if (f < 0) continue;
      const passed = attempts.slice(f + 1).find((j) => j.conclusion === "success");
      if (!passed) continue;
      jobs.push({
        workflow: run.name,
        job: name,
        sha: run.head_sha,
        pr: run.pull_requests?.[0]?.number ?? null,
        failedUrl: attempts[f].html_url,
        passedUrl: passed.html_url,
        attempt: attemptOf(passed),
      });
      failedAttempt = Math.min(failedAttempt ?? Infinity, attemptOf(attempts[f]));
      passedAttempt = Math.max(passedAttempt ?? 0, attemptOf(passed));
    }
    if (failedAttempt === null) continue;
    flakyRuns += 1;
    shas.add(run.head_sha);
    pullRequests.add(run.pull_requests?.[0]?.number ?? run.head_sha);
    const lastOf = (n) => Math.max(...list.filter((j) => attemptOf(j) === n && j.completed_at).map((j) => at(j.completed_at)));
    const d = seconds(lastOf(failedAttempt), lastOf(passedAttempt));
    if (d > 0) delays.push(d);
    minutes += sum(list.filter((j) => attemptOf(j) > 1).map(billedMinutes));
  }
  return { jobs, runs: flakyRuns, shas: [...shas], pullRequests: pullRequests.size, minutes, medianDelay: median(delays) };
}

/**
 * Pull-request runs that kept going after a newer push replaced them: the same workflow on the same branch started
 * again for a newer commit while this run was still working, and nothing cancelled it. Its answer was about code nobody
 * would merge. `minutes` counts only its jobs' run time after the newer run was created.
 */
export function supersededRuns(runs) {
  const groups = new Map();
  for (const run of runs) {
    if (!run.head_branch || !Number.isFinite(at(run.created_at))) continue;
    const key = [run.workflow_id ?? run.name, run.head_repository?.id ?? run.head_repository?.full_name ?? "", run.head_branch].join("\n");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  const hits = [];
  for (const list of groups.values()) {
    list.sort((a, b) => at(a.created_at) - at(b.created_at));
    list.forEach((run, i) => {
      if (run.conclusion === "cancelled") return;
      const next = list.slice(i + 1).find((r) => r.head_sha !== run.head_sha);
      if (!next) return;
      const from = at(next.created_at);
      const over = sum((run.jobs ?? []).filter((j) => attemptOf(j) === 1).map((j) => seconds(Math.max(at(j.started_at), from), at(j.completed_at))));
      if (over > 0) hits.push({ workflow: run.name, path: run.path ? String(run.path).split("@")[0] : null, sha: run.head_sha, newer: next.head_sha, pr: run.pull_requests?.[0]?.number ?? null, url: run.html_url, seconds: over });
    });
  }
  hits.sort((a, b) => b.seconds - a.seconds);
  const byWorkflow = new Map();
  for (const h of hits) {
    const w = byWorkflow.get(h.workflow) ?? { workflow: h.workflow, path: h.path, runs: 0, minutes: 0 };
    w.runs += 1;
    w.minutes += h.seconds / 60;
    byWorkflow.set(h.workflow, w);
  }
  return { runs: hits.length, minutes: sum(hits.map((h) => h.seconds)) / 60, workflows: [...byWorkflow.values()].sort((a, b) => b.minutes - a.minutes), top: hits.slice(0, 10) };
}

/** Billed minutes of one job: its run time rounded up to a whole minute. */
export function billedMinutes(job) {
  const d = seconds(at(job.started_at), at(job.completed_at));
  return d > 0 ? Math.ceil(d / 60) : 0;
}

/**
 * Every figure for a set of pull-request runs.
 * `runs`: workflow runs from GitHub's API, each with `jobs` (every attempt, `filter=all`).
 * `repo`: `{ full_name, private, html_url }`.
 */
export function summarize({ repo, runs, since, until, testSteps, maxRuns }) {
  const isTest = testStepClassifier(testSteps);
  const measured = [];
  const excluded = {};
  for (const push of groupPushes(runs)) {
    const m = measurePush(push, isTest);
    if (m.excluded) excluded[m.excluded] = (excluded[m.excluded] ?? 0) + 1;
    else measured.push(m);
  }
  measured.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

  // The headline counts pushes that ran tests; when none did (the pattern matched nothing), every push counts.
  const tested = measured.filter((p) => p.ranTests);
  const basis = tested.length > 0 ? tested : measured;
  const others = tested.length > 0 ? measured.filter((p) => !p.ranTests) : [];
  const waits = basis.map((p) => p.wait);
  const totalWait = sum(waits);
  const seg = (key) => sum(basis.map((p) => p.path[key]));
  const path = {
    before: seg("before"),
    machine: seg("machine"),
    setup: seg("setup"),
    tests: seg("tests"),
    after: seg("after"),
    nontest: seg("nontest"),
    other: seg("other"),
  };
  const testShare = totalWait > 0 ? path.tests / totalWait : null;

  const countedSteps = new Map();
  for (const p of basis) for (const name of p.path.testSteps) countedSteps.set(name, (countedSteps.get(name) ?? 0) + 1);

  // Every job and attempt, once each, for minutes, machine waits and the slowest jobs.
  const allJobs = new Map();
  for (const run of runs) for (const job of run.jobs ?? []) allJobs.set(job.id, { job, run });
  const firstAttempt = [...allJobs.values()].filter(({ job }) => attemptOf(job) === 1 && job.started_at && job.completed_at);

  const byName = new Map();
  for (const { job, run } of firstAttempt) {
    const key = `${run.name} / ${job.name}`;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push({ d: seconds(at(job.started_at), at(job.completed_at)), url: job.html_url });
  }
  const jobs = [...byName.entries()]
    .map(([name, list]) => ({ name, n: list.length, median: median(list.map((x) => x.d)), p90: percentile(list.map((x) => x.d), 90), url: list[0].url }))
    .sort((a, b) => b.median - a.median);

  const machineWaits = firstAttempt.map(({ job }) => seconds(at(job.created_at), at(job.started_at)));
  const laneOf = (job) => {
    const price = runnerPrice(job.labels);
    return price.selfHosted ? "Self-hosted" : (price.os ?? "Other runners");
  };
  const lanes = new Map();
  for (const { job } of firstAttempt) {
    const lane = laneOf(job);
    if (!lanes.has(lane)) lanes.set(lane, []);
    lanes.get(lane).push(seconds(at(job.created_at), at(job.started_at)));
  }
  const machineByLane = [...lanes.entries()]
    .map(([lane, list]) => ({ lane, n: list.length, median: median(list), p90: percentile(list, 90) }))
    .sort((a, b) => b.p90 - a.p90);

  let billed = 0;
  let selfHosted = 0;
  const byOs = {};
  const unpriced = {};
  let dollars = 0;
  let testStepSeconds = 0;
  let jobSeconds = 0;
  for (const { job } of allJobs.values()) {
    const minutes = billedMinutes(job);
    const price = runnerPrice(job.labels);
    jobSeconds += seconds(at(job.started_at), at(job.completed_at));
    for (const step of job.steps ?? []) if (isTest(step.name)) testStepSeconds += seconds(at(step.started_at), at(step.completed_at));
    if (price.selfHosted) {
      selfHosted += minutes;
      continue;
    }
    billed += minutes;
    if (price.unknown) {
      unpriced[price.unknown] = (unpriced[price.unknown] ?? 0) + minutes;
      continue;
    }
    byOs[price.os] = (byOs[price.os] ?? 0) + minutes;
    dollars += minutes * price.perMinute;
  }

  const rerunRuns = runs.filter((r) => (r.run_attempt ?? 1) > 1);
  const rerunMinutes = sum([...allJobs.values()].filter(({ job }) => attemptOf(job) > 1).map(({ job }) => billedMinutes(job)));

  const medianPush = itemAtMedian(basis, (p) => p.wait);
  const p90Push = itemAtPercentile(basis, (p) => p.wait, 90);

  return {
    repo: { name: repo.full_name, private: Boolean(repo.private), url: repo.html_url },
    window: { since, until, runsRead: runs.length, maxRuns: maxRuns ?? null },
    pushes: measured,
    excluded,
    wait: {
      n: basis.length,
      basis: tested.length > 0 ? "pushes that ran tests" : "pushes, none with a step counted as a test",
      others: { n: others.length, median: median(others.map((p) => p.wait)) },
      median: median(waits),
      p90: percentile(waits, 90),
      total: totalWait,
      medianRed: median(basis.filter((p) => p.failedTests && p.red !== null).map((p) => p.red)),
      medianPush: medianPush ? { sha: medianPush.sha, url: medianPush.url, wait: medianPush.wait } : null,
      p90Push: p90Push ? { sha: p90Push.sha, url: p90Push.url, wait: p90Push.wait } : null,
      failedPushes: basis.filter((p) => p.failed).length,
      failedTestPushes: basis.filter((p) => p.failedTests).length,
    },
    path,
    testShare,
    testStepsCounted: [...countedSteps.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    testPattern: testSteps ? String(testSteps) : "default",
    jobs,
    machineWait: { median: median(machineWaits), p90: percentile(machineWaits, 90), n: machineWaits.length, byLane: machineByLane },
    minutes: {
      billed,
      byOs,
      unpriced,
      selfHosted,
      // GitHub's standard hosted runners cost nothing in public repositories: a dollar figure there would be invented.
      dollars: repo.private ? dollars : null,
      testStepShare: jobSeconds > 0 ? testStepSeconds / jobSeconds : null,
    },
    reruns: { runs: rerunRuns.length, minutes: rerunMinutes },
    superseded: supersededRuns(runs),
    flaky: (() => {
      const f = sameCommitFlakes(runs, isTest);
      // In pushes, to compare with the pushes measured: how many of them had a flaky test job.
      const shas = new Set(f.shas);
      return { ...f, pushes: basis.filter((p) => shas.has(p.sha)).length };
    })(),
    definitions: DEFINITIONS,
  };
}

/** The line every report, page and tool in this kit ends on. It reports the past and predicts nothing. */
export function closingLine(summary) {
  if (summary.testShare === null || summary.wait.n === 0) {
    return `No finished pull-request pushes in this window, so there is nothing to measure yet. A ${KIT.shadowDays}-day shadow run measures what your own pull requests need.`;
  }
  const pct = Math.round(summary.testShare * 100);
  // Where the tests are not what holds pull requests, the line says so: the fixes come first there, not a test tool.
  if (summary.testShare < 0.15) {
    return `Test steps were ${pct}% of pull-request wait over ${summary.wait.n} pushes (measured): what holds these pull requests is everything around the tests, so start with the fixes.`;
  }
  return `Test steps were ${pct}% of pull-request wait over ${summary.wait.n} pushes (measured). How much of that a pull request needs cannot be read from history; a ${KIT.shadowDays}-day shadow run measures it on your own pull requests.`;
}
