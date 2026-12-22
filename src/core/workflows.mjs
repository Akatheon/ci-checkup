/**
 * Checks of a repository's workflow files, read as text at its default branch. Read-only. Every hit names its file and
 * line, and asserts only what the text literally says (`continue-on-error: true`, `|| true` after a test command, an
 * action pinned to a tag, a `pull_request_target` workflow checking out the pull request's code). Workflow files are
 * data: nothing in them is followed or run.
 */

import { mapLimit } from "./pool.mjs";

/** Commands that run a test suite, wherever they sit in a `run:` line. */
export const TEST_COMMAND =
  /(^|[\s;&|(])(pytest|py\.test|jest|vitest|mocha|ava|karma|rspec|phpunit|ctest|nextest|tox|nox|playwright test|cypress run|python -m (pytest|unittest)|(npm|pnpm|yarn|bun)( run)? test\b|go test|cargo test|dotnet test|mix test|rake test|bundle exec rspec|(\.\/)?gradlew? [^|;&]*\btest\b|mvn [^|;&]*\b(test|verify)\b)/i;

/** A test tool asked to list, collect or describe itself rather than run tests. */
const NOT_A_RUN = /(\bvitest\s+list\b|--listTests\b|--list-tests\b|--collect-only\b|\s--co\b|\s--version\b|\s--help\b|\bjest\b.*\s(-u|--updateSnapshot)\b)/i;
/** A line that runs tests: a test command that is not only listing them. */
export const runsTests = (text) => TEST_COMMAND.test(text) && !NOT_A_RUN.test(text);

/** A step name that says the step runs tests, for steps that only call an action. */
const RUN_NAME = /\b(run|runs|running|execute|executes)\b.*\b(tests?|specs?|e2e|test suite)\b/i;

/** A test command's failure swallowed on the same line: `|| true`, `|| :`, `|| exit 0`. */
const SWALLOWED = /\|\|\s*(true|:|exit\s+0)\b/;

/** Owners whose actions are GitHub's own; the pin check is about third-party code. */
const FIRST_PARTY = new Set(["actions", "github"]);

/** GitHub's own words for each check, quoted from its documentation (read December 12, 2026). */
export const DOCS = {
  continueStep: {
    quote: "Prevents a job from failing when a step fails. Set to true to allow a job to pass when this step fails.",
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax",
  },
  continueJob: {
    quote: "Prevents a workflow run from failing when a job fails. Set to true to allow a workflow run to pass when this job fails.",
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax",
  },
  pinning: {
    quote: "A tag can be moved or deleted if a bad actor gains access to the repository storing the action.",
    url: "https://docs.github.com/en/actions/reference/security/secure-use",
  },
  prTarget: {
    quote: "Workflows that use these triggers must not explicitly check out untrusted code, including from pull request forks.",
    url: "https://docs.github.com/en/actions/reference/security/secure-use",
  },
  paths: {
    quote: "The filter determines if a workflow should run by evaluating the changed files and running them against the `paths-ignore` or `paths` list.",
    pending: "If a workflow is skipped due to path filtering, branch filtering, or a commit message, then checks associated with that workflow will remain in a \"Pending\" state.",
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax",
  },
};

/**
 * Test selectors a workflow can run, each with what its own documentation says it does not follow (read December 13,
 * 2026). The kit never says a selector missed a failure: it counts the pull requests that changed what the tool's docs
 * say it does not track, and quotes the docs.
 */
export const SELECTORS = {
  testmon: {
    name: "pytest-testmon",
    test: (line) => /(^|\s)--testmon(-\w+)?\b|\s-p\s+testmon\b/.test(line),
    quote: "testmon does not track: static files (txt, xml, other project assets)",
    url: "https://testmon.org/local/",
    blind: "static files (data, templates, txt, xml, json, yaml, sql)",
  },
  jest: {
    name: "Jest --onlyChanged",
    test: (line) => /\s(--onlyChanged|--changedSince|--lastCommit)\b/.test(line) || (/\bjest\b/.test(line) && /\s-o(\s|$)/.test(line)),
    quote: "Only works if you're running tests in a git/hg repository at the moment and requires a static dependency graph (ie. no dynamic requires).",
    url: "https://jestjs.io/docs/cli",
    blind: "files a test reads without importing them (data, templates, environment files, sql)",
  },
  vitest: {
    name: "Vitest --changed",
    test: (line) => /\bvitest\b/.test(line) && /\s--changed\b/.test(line),
    quote: "Useful if you are testing calling CLI commands, because Vite cannot construct a module graph",
    url: "https://vitest.dev/config/forcereruntriggers",
    blind: "files a test reads without importing them (data, templates, sql)",
  },
};

const indentOf = (line) => line.match(/^\s*/)[0].length;
const isBlank = (line) => /^\s*(#.*)?$/.test(line);
const keyOf = (line) => line.match(/^\s*(?:-\s+)?([\w-]+)\s*:/)?.[1] ?? null;
const valueOf = (line) => line.replace(/^\s*(?:-\s+)?[\w-]+\s*:\s*/, "").replace(/\s+#.*$/, "").trim().replace(/^['"]|['"]$/g, "");

/** The end (exclusive) of the block that starts at `start` with its first key at column `col`. */
function blockEnd(lines, start, col) {
  for (let i = start + 1; i < lines.length; i += 1) {
    if (isBlank(lines[i])) continue;
    if (indentOf(lines[i]) <= col) return i;
  }
  return lines.length;
}

/**
 * The jobs and steps of one workflow file, by indentation: enough to place a line in its job and step, without a YAML
 * parser. Each step carries its line range, name, `uses`, the lines of its `run` and its own `continue-on-error`.
 */
export function outline(text) {
  const lines = String(text).split(/\r?\n/);
  const jobs = [];
  const jobsAt = lines.findIndex((l) => /^jobs\s*:\s*(#.*)?$/.test(l));
  if (jobsAt < 0) return { lines, jobs };
  const jobsEnd = blockEnd(lines, jobsAt, 0);
  let jobCol = null;
  for (let i = jobsAt + 1; i < jobsEnd; i += 1) {
    const line = lines[i];
    if (isBlank(line)) continue;
    if (jobCol === null) jobCol = indentOf(line);
    if (indentOf(line) !== jobCol || !keyOf(line)) continue;
    const end = blockEnd(lines, i, jobCol);
    const job = { id: keyOf(line), start: i, end, steps: [], continueOnError: null, uses: null };
    // The job's own keys sit one level in; its steps are a list under `steps:`.
    let propCol = null;
    for (let k = i + 1; k < end; k += 1) {
      if (isBlank(lines[k])) continue;
      if (propCol === null) propCol = indentOf(lines[k]);
      if (indentOf(lines[k]) !== propCol) continue;
      const key = keyOf(lines[k]);
      if (key === "continue-on-error" && valueOf(lines[k]) === "true") job.continueOnError = k;
      if (key === "uses") job.uses = { line: k, ref: valueOf(lines[k]) };
      if (key === "steps") job.steps = stepsOf(lines, k, blockEnd(lines, k, propCol));
    }
    jobs.push(job);
    i = end - 1;
  }
  return { lines, jobs };
}

function stepsOf(lines, stepsAt, end) {
  const steps = [];
  let dashCol = null;
  for (let i = stepsAt + 1; i < end; i += 1) {
    const line = lines[i];
    if (isBlank(line)) continue;
    if (!/^\s*-\s/.test(line)) continue;
    if (dashCol === null) dashCol = indentOf(line);
    if (indentOf(line) !== dashCol) continue;
    const stepEnd = blockEnd(lines, i, dashCol);
    const step = { start: i, end: stepEnd, id: null, name: null, uses: null, run: [], continueOnError: null, with: {} };
    const keyCol = dashCol + 2;
    for (let k = i; k < stepEnd; k += 1) {
      const l = lines[k];
      if (isBlank(l)) continue;
      const col = k === i ? keyCol : indentOf(l);
      const key = keyOf(l);
      if (col === keyCol && key === "name") step.name = valueOf(l);
      else if (col === keyCol && key === "id") step.id = valueOf(l);
      else if (col === keyCol && key === "uses") step.uses = { line: k, ref: valueOf(l) };
      else if (col === keyCol && key === "continue-on-error" && valueOf(l) === "true") step.continueOnError = k;
      else if (col === keyCol && key === "run") {
        const inline = valueOf(l);
        if (inline && !/^[|>][-+]?$/.test(inline)) step.run.push({ line: k, text: inline });
        for (let r = k + 1; r < stepEnd && (isBlank(lines[r]) || indentOf(lines[r]) > keyCol); r += 1) {
          if (!isBlank(lines[r])) step.run.push({ line: r, text: lines[r].trim() });
        }
      } else if (col === keyCol + 2 && key) step.with[key] = { line: k, value: valueOf(l) };
    }
    steps.push(step);
    i = stepEnd - 1;
  }
  return steps;
}

/** Whether a workflow file starts on `pull_request_target`, in any of the forms `on:` takes. */
export function triggersOn(text, event) {
  const lines = String(text).split(/\r?\n/);
  const onAt = lines.findIndex((l) => /^(on|"on"|'on'|true)\s*:/.test(l));
  if (onAt < 0) return false;
  const inline = lines[onAt].replace(/^[^:]+:\s*/, "").replace(/\s+#.*$/, "");
  if (inline && new RegExp(`\\b${event}\\b`).test(inline)) return true;
  const end = blockEnd(lines, onAt, 0);
  return lines.slice(onAt + 1, end).some((l) => new RegExp(`^\\s*(-\\s*)?${event}\\s*(:|$)`).test(l.replace(/\s+#.*$/, "")));
}

/**
 * The `paths` and `paths-ignore` lists under the `pull_request` trigger, with the line each list starts on. Both forms
 * GitHub takes are read: a YAML list under the key, or a flow list on the key's own line.
 */
export function pathFilters(text) {
  const lines = String(text).split(/\r?\n/);
  const onAt = lines.findIndex((l) => /^(on|"on"|'on'|true)\s*:/.test(l));
  if (onAt < 0) return null;
  const end = blockEnd(lines, onAt, 0);
  const prAt = lines.findIndex((l, i) => i > onAt && i < end && /^\s+pull_request\s*:\s*(#.*)?$/.test(l));
  if (prAt < 0) return null;
  const prEnd = blockEnd(lines, prAt, indentOf(lines[prAt]));
  const out = { paths: null, pathsIgnore: null, line: null };
  for (let i = prAt + 1; i < prEnd; i += 1) {
    const key = keyOf(lines[i]);
    if (key !== "paths" && key !== "paths-ignore") continue;
    const flow = valueOf(lines[i]);
    const list = [];
    if (flow.startsWith("[")) list.push(...flow.replace(/^\[|\]$/g, "").split(",").map((x) => x.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean));
    else for (let k = i + 1; k < prEnd && (isBlank(lines[k]) || indentOf(lines[k]) > indentOf(lines[i]) || /^\s*-/.test(lines[k])); k += 1) {
      const m = lines[k].match(/^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/);
      if (m) list.push(m[1].trim());
      else if (!isBlank(lines[k])) break;
    }
    out[key === "paths" ? "paths" : "pathsIgnore"] = list;
    out.line ??= i;
  }
  return out.paths || out.pathsIgnore ? out : null;
}

const ENV_LINE = /^\s+([A-Z_][A-Z0-9_]*)\s*:\s*(.+?)\s*$/;
const ENV_REF = /^\$\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;
const unquote = (v) => v.replace(/^['"]|['"]$/g, "");

/** Every literal `NAME: value` in a file's env blocks, each name with all its values. */
function envValues(lines) {
  const env = {};
  for (const line of lines) {
    const m = line.match(ENV_LINE);
    if (m && !m[2].startsWith("${{")) (env[m[1]] ??= []).push(unquote(m[2]));
  }
  return env;
}

/** A step's own env block: a literal value, or another variable's values when it is `${{ env.OTHER }}`. */
function stepEnv(lines, step, env) {
  const local = {};
  for (let i = step.start; i < step.end; i++) {
    const m = lines[i].match(ENV_LINE);
    if (!m) continue;
    const ref = m[2].match(ENV_REF);
    if (ref) local[m[1]] = env[ref[1]] ?? [];
    else if (!m[2].startsWith("${{")) local[m[1]] = [unquote(m[2])];
  }
  return local;
}

/** A command with the variables it names filled in: `${{ env.X }}`, `$X`, `${X}`, `$env:X` and PowerShell's `@x`. */
function expandVars(text, vars) {
  const fill = (m, name) => (vars[name]?.length ? vars[name].join(" ") : m);
  return text
    .replace(/\$\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, fill)
    .replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)|@([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b, c, d) => fill(m, a ?? b ?? c ?? d));
}

/**
 * Every check on one workflow file. `owner` is the repository's own owner: its actions are not third-party.
 * Returns hits `{ kind, path, line (1-based), text }`.
 */
export function checkWorkflow(path, text, { owner } = {}) {
  const { lines, jobs } = outline(text);
  const hits = [];
  const hit = (kind, i, extra = {}) => hits.push({ kind, path, line: i + 1, text: lines[i].trim().slice(0, 160), ...extra });
  const prTarget = triggersOn(text, "pull_request_target");
  // The false-green checks are about what gates a pull request: a workflow on pull_request, pull_request_target or the
  // merge queue. A bot that updates fixtures on a schedule is not a gate.
  const gates = prTarget || triggersOn(text, "pull_request") || triggersOn(text, "merge_group");
  const env = envValues(lines);

  for (const job of jobs) {
    // A name alone is not evidence enough to say a step runs tests: its command has to run them, or, for a step that
    // only calls an action, its name has to say it runs them ("Run E2E tests").
    const stepRunsTests = (s) => s.run.some((r) => runsTests(r.text)) || (s.run.length === 0 && s.uses && RUN_NAME.test(s.name ?? ""));
    const testSteps = job.steps.filter(stepRunsTests);
    if (gates && job.continueOnError !== null && testSteps.length > 0) hit("continue-job", job.continueOnError, { job: job.id });
    for (const step of job.steps) {
      // A later step that reads this step's result (its id, or every step's through toJSON(steps)) may still fail the
      // job: the retry-and-report pattern. Only an unread one is counted.
      const later = lines.slice(step.end, job.end).join("\n");
      const read = /toJSON\(\s*steps\s*\)/.test(later) || (step.id && later.includes(`steps.${step.id}.`));
      if (gates && step.continueOnError !== null && stepRunsTests(step) && !read) hit("continue-step", step.continueOnError, { job: job.id, step: step.name });
      if (gates) for (const r of step.run) if (runsTests(r.text) && SWALLOWED.test(r.text)) hit("swallowed", r.line, { job: job.id, step: step.name });
      // A selector's flag can sit in the test command or in a variable that command uses (`pytest ${PYTEST_ARGUMENTS}`,
      // set in an env block), so each test command is read with the variables it names filled in. Other commands,
      // comments and step names in the same step are not read.
      if (gates) {
        const vars = { ...env, ...stepEnv(lines, step, env) };
        const seen = new Set();
        for (const r of step.run) {
          if (/^#/.test(r.text)) continue;
          const assign = r.text.match(/^\$?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
          if (assign) vars[assign[1]] = [expandVars(assign[2], vars)];
          const command = ` ${expandVars(r.text.replace(/\s+#\s.*$/, ""), vars)}`;
          if (!runsTests(r.text) && !/\b(jest|vitest|pytest)\b/.test(command)) continue;
          for (const [tool, sel] of Object.entries(SELECTORS)) {
            if (!seen.has(tool) && sel.test(command)) {
              seen.add(tool);
              hit("selector", r.line, { job: job.id, step: step.name, tool });
            }
          }
        }
      }
      if (prTarget && step.uses && /^actions\/checkout@/i.test(step.uses.ref)) {
        const ref = step.with.ref;
        if (ref && /github\.event\.pull_request\.head\.|github\.head_ref|refs\/pull\//.test(ref.value)) hit("pr-target-checkout", ref.line, { job: job.id });
      }
    }
  }

  // A workflow that may test pull requests: one that runs tests (or calls a reusable workflow, which may) on
  // pull_request or in the merge queue. Its paths filter, if any, decides which pull requests it tests.
  const onPr = triggersOn(text, "pull_request");
  const onQueue = triggersOn(text, "merge_group");
  const testsHere = jobs.some((j) => j.uses || j.steps.some((st) => st.run.some((r) => runsTests(r.text))));
  if ((onPr || onQueue) && testsHere) {
    const filters = onPr && !onQueue ? pathFilters(text) : null;
    const onAt = lines.findIndex((l) => /^(on|"on"|'on'|true)\s*:/.test(l));
    hit("pr-tests", filters?.line ?? Math.max(0, onAt), { filtered: Boolean(filters), paths: filters?.paths ?? null, pathsIgnore: filters?.pathsIgnore ?? null });
    // Nothing in the file cancels an older run, so a newer push leaves it working to the end.
    if (onPr && !cancelsOlderRuns(text)) hit("no-cancel", Math.max(0, onAt));
  }

  // Pins: every `uses:` in the file, steps and reusable workflows alike.
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(?:-\s+)?uses\s*:\s*['"]?([^@\s'"#]+)@([^\s'"#]+)/);
    if (!m) return;
    const [, target, ref] = m;
    if (target.startsWith("./") || target.startsWith("docker://")) return;
    const actionOwner = target.split("/")[0].toLowerCase();
    if (FIRST_PARTY.has(actionOwner) || actionOwner === String(owner ?? "").toLowerCase()) return;
    if (/^[0-9a-f]{40}$/.test(ref)) return;
    hit("unpinned", i, { action: target, ref });
  });
  return hits;
}

/** Whether a workflow sets `cancel-in-progress` anywhere to something other than `false`. */
export const cancelsOlderRuns = (text) => String(text).split(/\r?\n/).some((l) => /^\s*cancel-in-progress\s*:/.test(l) && valueOf(l) !== "false") || /concurrency\s*:\s*\{[^}]*cancel-in-progress\s*:\s*(?!false)/.test(text);

/** GitHub's workflow dependency lockfile: with it, each action's commit is recorded and tags are no longer trusted. */
export const LOCKFILE = "actions.lock";

const decode = (content) => Buffer.from(String(content ?? ""), "base64").toString("utf8");
const encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");

/**
 * Reads and checks every workflow file at the default branch. Never throws: a token that cannot read contents, or a
 * repository with no workflow folder, gives `{ checked: false, reason }`.
 */
export async function readWorkflowChecks(client, fullName, branch, { maxFiles = 60, onProgress } = {}) {
  try {
    const head = await client.get(`/repos/${fullName}/branches/${encodeURIComponent(branch)}`);
    const sha = head?.commit?.sha ?? branch;
    const list = await client.get(`/repos/${fullName}/contents/.github/workflows`, { ref: sha });
    if (!Array.isArray(list)) return { checked: false, reason: "no workflow folder" };
    const all = list.filter((f) => f.type === "file" && /\.ya?ml$/i.test(f.name));
    const files = all.slice(0, maxFiles);
    const lockfile = list.some((f) => f.type === "file" && f.name === LOCKFILE);
    const owner = fullName.split("/")[0];
    let done = 0;
    const read = await mapLimit(files, 6, async (file) => {
      const body = await client.get(`/repos/${fullName}/contents/${encodePath(file.path)}`, { ref: sha });
      onProgress?.(++done, files.length);
      return checkWorkflow(file.path, decode(body.content), { owner }).map((h) => ({ ...h, url: `https://github.com/${fullName}/blob/${sha}/${encodePath(h.path)}#L${h.line}` }));
    });
    const hits = read.flat();
    return { checked: true, sha, files: files.length, total: all.length, lockfile, hits };
  } catch (error) {
    return { checked: false, reason: error.status === 404 ? "no workflow folder" : "workflow files not readable with this login" };
  }
}

/** The checks grouped as the report shows them. */
export function groupChecks(w) {
  if (!w?.checked) return { falseGreen: [], unpinned: [], prTarget: [], selectors: [], testers: [], noCancel: [] };
  return {
    falseGreen: w.hits.filter((h) => h.kind === "continue-step" || h.kind === "continue-job" || h.kind === "swallowed"),
    unpinned: w.lockfile ? [] : w.hits.filter((h) => h.kind === "unpinned"),
    prTarget: w.hits.filter((h) => h.kind === "pr-target-checkout"),
    selectors: w.hits.filter((h) => h.kind === "selector"),
    testers: w.hits.filter((h) => h.kind === "pr-tests"),
    noCancel: w.hits.filter((h) => h.kind === "no-cancel"),
  };
}
