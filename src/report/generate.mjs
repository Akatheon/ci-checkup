import { createClient, parseRepo, resolveToken } from "../core/github.mjs";
import { compareWithPublic } from "../core/benchmark.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { PLAY_16KB, androidSignals, localCheckout, remoteFiles, skipMarkers, trackedFiles } from "../core/local.mjs";
import { summarize } from "../core/metrics.mjs";
import { DEFAULT_MAX_PRS, readPullRequestFiles, removedTests, selectorExposure, untestedByFilters } from "../core/prs.mjs";
import { DEFAULT_DAYS, DEFAULT_MAX_RUNS, readPullRequestRuns } from "../core/runs.mjs";
import { groupChecks, readWorkflowChecks } from "../core/workflows.mjs";

/**
 * What one checkup reads with no GitHub login, so a first try on a public repository gives an answer: GitHub allows 60
 * requests an hour then, and this stays under it.
 */
export const NO_LOGIN = { runs: 28, prs: 10, workflowFiles: 12 };

/**
 * Reads a repository's recent pull-request runs and measures them. Shared by the command line, the MCP server and the
 * index, so each reads and measures the same way. `checks` also reads the workflow files at the default branch, the
 * changed files of the newest `prs` pull requests, and (inside a clone of the repository) its test files; a check that
 * cannot be read is marked not checked and never fails the checkup. The three are read at the same time.
 * `onPhase(name, done, total)` is called as each of `runs`, `prs` and `files` arrives.
 */
export async function measureRepository(
  repoInput,
  { days = DEFAULT_DAYS, maxRuns = DEFAULT_MAX_RUNS, testSteps, client, onProgress, onPhase, now = new Date(), checks = false, prs = DEFAULT_MAX_PRS, cwd = process.cwd(), anonymous } = {},
) {
  const fullName = parseRepo(repoInput);
  if (!fullName) throw new Error(`Not a GitHub repository: ${repoInput}. Give owner/repo or its github.com address.`);
  let gh = client ?? createClient({ token: await resolveToken() });
  let repo;
  let tokenRefused = false;
  try {
    repo = await gh.get(`/repos/${fullName}`);
  } catch (error) {
    if (error.status !== 401) throw error;
    // An expired or revoked token: a public repository can still be read without one. If that fails too, the refusal is
    // what there is to fix.
    gh = anonymous ?? createClient();
    try {
      repo = await gh.get(`/repos/${fullName}`);
    } catch {
      throw error;
    }
    tokenRefused = true;
  }
  const noLogin = gh.authenticated === false;
  if (noLogin) {
    maxRuns = Math.min(maxRuns, NO_LOGIN.runs);
    prs = Math.min(prs, NO_LOGIN.prs);
  }
  const full = repo.full_name;
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const phase = (name) => (done, total) => onPhase?.(name, done, total);

  const [data, workflows, pulls] = await Promise.all([
    readPullRequestRuns(gh, full, { days, maxRuns, now, repo, onProgress: (done, total) => (onProgress?.(done, total), onPhase?.("runs", done, total)) }),
    checks ? readWorkflowChecks(gh, full, repo.default_branch ?? "main", { onProgress: phase("files"), ...(noLogin ? { maxFiles: NO_LOGIN.workflowFiles, maxActions: 0 } : {}) }) : null,
    checks ? readPullRequestFiles(gh, full, { since, max: prs, onProgress: phase("prs") }) : null,
  ]);

  const summary = summarize({ repo: data.repo, runs: data.runs, since: data.since, until: data.until, testSteps, maxRuns });
  summary.noLogin = noLogin;
  summary.tokenRefused = tokenRefused;
  if (checks) {
    summary.workflows = workflows;
    summary.suite = await readSuite(gh, full, { read: pulls, cwd, workflows, pushes: summary.pushes });
  }
  summary.grade = gradeCheckup(summary);
  summary.compare = compareWithPublic(summary);
  return { summary, requests: gh.stats() };
}

/** The tests themselves: what pull requests removed or left untested, what is switched off, and the Android pointer. */
export async function readSuite(gh, fullName, { read, cwd, workflows, pushes = [] }) {
  const checks = groupChecks(workflows);
  const root = localCheckout(fullName, cwd);
  const tools = [...new Set(checks.selectors.map((h) => h.tool))];
  const paths = root ? trackedFiles(root) : workflows?.sha ? (await remoteFiles(gh, fullName, workflows.sha))?.paths : null;
  const signals = androidSignals(paths);
  return {
    prs: read.checked ? { checked: true, read: read.read, max: read.max } : { checked: false, reason: read.reason },
    removed: removedTests(read),
    // Every workflow file has to be read to say no workflow tested a pull request.
    untested: workflows?.checked && workflows.total <= workflows.files && !workflows.unread?.length ? untestedByFilters(read, checks.testers, pushes) : null,
    selectors: tools.map((tool) => ({ ...selectorExposure(read, tool), hit: checks.selectors.find((h) => h.tool === tool) })).filter((x) => x.tool),
    skips: root ? skipMarkers(root, fullName) : { checked: false, reason: "ci-checkup ran outside a clone of this repository" },
    android: signals.length ? { signals, ...PLAY_16KB } : null,
  };
}
