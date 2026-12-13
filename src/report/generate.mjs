import { createClient, parseRepo, resolveToken } from "../core/github.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { PLAY_16KB, androidSignals, localCheckout, remoteFiles, skipMarkers, trackedFiles } from "../core/local.mjs";
import { summarize } from "../core/metrics.mjs";
import { DEFAULT_MAX_PRS, readPullRequestFiles, removedTests, selectorExposure, untestedByFilters } from "../core/prs.mjs";
import { DEFAULT_DAYS, DEFAULT_MAX_RUNS, readPullRequestRuns } from "../core/runs.mjs";
import { groupChecks, readWorkflowChecks } from "../core/workflows.mjs";

/**
 * Reads a repository's recent pull-request runs and measures them. Shared by the command line, the MCP server and the
 * index, so each reads and measures the same way. `checks` also reads the workflow files at the default branch, the
 * changed files of the newest `prs` pull requests, and (inside a clone of the repository) its test files; a check that
 * cannot be read is marked not checked and never fails the checkup.
 */
export async function measureRepository(
  repoInput,
  { days = DEFAULT_DAYS, maxRuns = DEFAULT_MAX_RUNS, testSteps, client, onProgress, now, checks = false, prs = DEFAULT_MAX_PRS, cwd = process.cwd() } = {},
) {
  const fullName = parseRepo(repoInput);
  if (!fullName) throw new Error(`Not a GitHub repository: ${repoInput}. Give owner/repo or its github.com address.`);
  const gh = client ?? createClient({ token: await resolveToken() });
  const data = await readPullRequestRuns(gh, fullName, { days, maxRuns, onProgress, now });
  const summary = summarize({ repo: data.repo, runs: data.runs, since: data.since, until: data.until, testSteps, maxRuns });
  if (checks) {
    const full = data.repo.full_name;
    summary.workflows = await readWorkflowChecks(gh, full, data.repo.default_branch ?? "main");
    summary.suite = await readSuite(gh, full, { since: data.requestedSince ?? data.since, prs, cwd, workflows: summary.workflows, pushes: summary.pushes });
  }
  summary.grade = gradeCheckup(summary);
  return { summary, requests: gh.stats() };
}

/** The tests themselves: what pull requests removed or left untested, what is switched off, and the Android pointer. */
export async function readSuite(gh, fullName, { since, prs, cwd, workflows, pushes = [] }) {
  const read = await readPullRequestFiles(gh, fullName, { since, max: prs });
  const checks = groupChecks(workflows);
  const root = localCheckout(fullName, cwd);
  const tools = [...new Set(checks.selectors.map((h) => h.tool))];
  const paths = root ? trackedFiles(root) : workflows?.sha ? (await remoteFiles(gh, fullName, workflows.sha))?.paths : null;
  const signals = androidSignals(paths);
  return {
    prs: read.checked ? { checked: true, read: read.read, max: read.max } : { checked: false, reason: read.reason },
    removed: removedTests(read),
    // Every workflow file has to be read to say no workflow tested a pull request.
    untested: workflows?.checked && workflows.total <= workflows.files ? untestedByFilters(read, checks.testers, pushes) : null,
    selectors: tools.map((tool) => ({ ...selectorExposure(read, tool), hit: checks.selectors.find((h) => h.tool === tool) })).filter((x) => x.tool),
    skips: root ? skipMarkers(root, fullName) : { checked: false, reason: "ci-checkup ran outside a clone of this repository" },
    android: signals.length ? { signals, ...PLAY_16KB } : null,
  };
}
