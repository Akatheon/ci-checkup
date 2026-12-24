/**
 * Checks of a repository's workflow files, read as text at its default branch. Read-only. Every hit names its file and
 * line, and asserts only what the text literally says (`continue-on-error: true`, `|| true` after a test command, an
 * action pinned to a tag, a `pull_request_target` workflow checking out the pull request's code). Workflow files are
 * data: nothing in them is followed or run. A workflow or action of the repository's own that another one calls is read
 * with it, so a test failure hidden one file away is found, and a workflow that calls no tests is not taken for one.
 */

import { posix } from "node:path";
import { mapLimit } from "./pool.mjs";
import { commandsIn, pipedAway, swallowedBy } from "./shell.mjs";
import { isOpenTask, runsTests, testCommands, usesRunner } from "./testcommands.mjs";
import { entryTypes, filtersOf, readAction, readWorkflow, startsOnPush } from "./workflowfile.mjs";

export { outline, pathFilters, triggersOn } from "./workflowfile.mjs";
export { runsTests } from "./testcommands.mjs";

/** A step name that says the step runs tests, for steps that only call an action. */
const RUN_NAME = /\b(run|runs|running|execute|executes)\b.*\b(tests?|specs?|e2e|test suite)\b/i;
/** A step name that mentions tests at all: enough to say it may run them, and nothing more. */
const TEST_NAME = /\b(tests?|testing|e2e|specs?)\b/i;
/** A step name that says it does something else around the tests: "Fetch test timings", "Generate docs". */
const OTHER_NAME = /^(fetch|download|upload|collect|list|cache|publish|comment|detect|analy[sz]e|summari[sz]e|merge|generate|install|prepare|set ?up)\b(?!.*(\b(and|then|runs?|running)\b|&|\+))/i;

/** Actions that fetch, keep, prepare or report, whatever their step is called: "Download changed-run test results". */
const HELPER_ACTION = /^actions\/(?!github-script)|(^|[/_-])(setup|cache|(up|down)load|artifacts?|comment|report(er)?|summary|notify)([/_-]|$)|test-(results?|report)|junit-report|codecov/i;

/** Names of jobs that ship something: "Deploy preview", `publish`, "Build and release". A test of a release is not one. */
const SHIPS_NAME = /(^|\b(and|then)\s+|[&/]\s*)(pre-?)?(deploy|publish|releas)/i;
const CHECKS_NAME = /\b(tests?|check|verif(y|ies|ication)|lint|validat(e|es|ion)|dry[ _-]?run)\b/i;
const SHIPS_COMMAND = /\b(npm|pnpm|yarn|cargo|poetry|uv|flit|hatch|lerna|changeset)\s+(npm\s+)?publish\b|\btwine upload\b|\bgh release (create|upload)\b|\bgem push\b|\b(vercel|netlify|wrangler|firebase|flyctl|cdk|serverless)\s+(pages\s+)?deploy\b/;
const SHIPS_ACTION = /^(pypa\/gh-action-pypi-publish|softprops\/action-gh-release|ncipollo\/release-action|changesets\/action|actions\/deploy-pages|peaceiris\/actions-gh-pages|jamesives\/github-pages-deploy-action|cloudflare\/(pages|wrangler)-action|amondnet\/vercel-action|firebaseextended\/action-hosting-deploy|nwtgck\/actions-netlify)@/i;
const saysItShips = (name) => Boolean(name) && SHIPS_NAME.test(name) && !CHECKS_NAME.test(name.replace(/[_-]/g, " "));
const shipsByCommand = (s) => SHIPS_ACTION.test(s.uses?.ref ?? "") || s.run.some((r) => SHIPS_COMMAND.test(r.text) && !/--dry-run/.test(r.text));
/**
 * Whether a job deploys, publishes or releases when a pull request runs it: stopping one halfway is bad advice. One named
 * for it whose publishing steps never run on a pull request ("Publish dry-run libraries" does, "Publish libraries" does
 * not) ships nothing there.
 */
function ships(job) {
  if (job.never.pull) return false;
  if (job.steps.some((s) => !s.never.pull && shipsByCommand(s))) return true;
  if (!saysItShips(job.name) && !saysItShips(job.id)) return false;
  const own = job.steps.filter((s) => shipsByCommand(s) || saysItShips(s.name));
  return !own.length || own.some((s) => !s.never.pull);
}

/** Actions that stop a workflow's older runs, by name: styfle/cancel-workflow-action, potiuk/cancel-workflow-runs. */
const CANCEL_ACTION = /(^|[/_-])cancel[\w-]*(run|workflow|previous|action)|(run|workflow)s?-cancel/i;
const CANCEL_COMMAND = /\bgh run cancel\b|\/actions\/runs\/[^\s"']+\/cancel\b/;

/** The inputs that hold a script in actions that run one: an emulator, a retry, a virtual display. */
const SCRIPT_INPUTS = ["script", "run", "command", "cmd"];

/**
 * Words with which a workflow, job or step says that its failure is not meant to stop anyone. What says so is listed
 * apart and neither counted nor graded: a check that announces itself as advisory misleads nobody.
 */
const DOES_NOT_BLOCK = /\b(advisory|non-?blocking|informational|(does|do|should|must|will)( not|n't) (block|fail)|never (blocks?|fails?)|not (a )?(blocking|required)|(allowed|expected) to fail)\b/i;
const ADVISORY = /\b(advisory|non-?blocking|not (a )?(blocking|required)|informational|optional|experimental|flak(y|e|es|iness)|quarantined?|allow(ed)?[ _-](to[ _-]fail|failures?)|(can|may)[ _-]fail|known[ _-]fail(ures|ing))\b/i;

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
  pipe: {
    quote: "When `shell: bash` is specified, `-o pipefail` is also applied to enforce early exit from pipelines that generate a non-zero exit status.",
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax",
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

const ENV_REF = /^\$\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;

/** An env block's literal values, with `${{ env.OTHER }}` replaced by what is known of that name. */
function known(env, outer = {}) {
  const out = {};
  for (const [name, value] of Object.entries(env)) {
    const ref = value.match(ENV_REF);
    if (ref) out[name] = outer[ref[1]] ?? "";
    else if (!value.startsWith("${{")) out[name] = value;
  }
  return out;
}

/** A command with the variables it names filled in: `${{ env.X }}`, `$X`, `${X}`, `$env:X` and PowerShell's `@x`. */
function expandVars(text, vars) {
  const fill = (m, name) => (vars[name] ? vars[name] : m);
  return text
    .replace(/\$\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, fill)
    .replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)(?:\[@\])?\}|\$([A-Za-z_][A-Za-z0-9_]*)|(?<=\s)@([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b, c, d) => fill(m, a ?? b ?? c ?? d));
}

/** The script given to a shell inside a command: `docker exec db bash -c "pytest || true"`. */
function innerScript(words) {
  const i = words.findIndex((w, k) => /^-[a-z]*c$/.test(w) && /(^|\/)(ba|z|da)?sh$/.test(words[k - 1] ?? ""));
  return i > 0 ? commandsIn([{ line: 0, text: words[i + 1] ?? "" }]) : [];
}

/**
 * What a step's commands are: those of its `run`, or of the script it hands an action. `tests` are the ones that run
 * tests, `hidden` those of them whose failure is dropped on the spot, `piped` those whose result a pipe replaces (which
 * the shell it runs in decides), `open` whether a variable decides what runs.
 */
function commandsOf(step) {
  const scripts = [step.script, ...(step.uses && !/^actions\/github-script@/i.test(step.uses.ref) ? SCRIPT_INPUTS.map((k) => step.withScripts[k]).filter(Boolean) : [])];
  const all = scripts.flatMap((s) => commandsIn(s.lines, { folded: s.folded }));
  const tests = testCommands(all).filter((c) => usesRunner(c) || !OTHER_NAME.test(step.name ?? ""));
  const hidden = tests.filter((c) => swallowedBy(c, all) || (() => {
    const inner = innerScript(c.words);
    return testCommands(inner).some((t) => swallowedBy(t, inner));
  })());
  const piped = step.uses || /pipefail/.test(step.script.lines.map((l) => l.text).join("\n")) ? [] : tests.filter((c) => !hidden.includes(c) && pipedAway(c, all));
  return { all, tests, hidden, piped, named: testCommands(all).length > 0, open: all.some(isOpenTask) };
}

/**
 * Whether a shell gives a pipe the last command's result: GitHub's default for Linux and macOS (`bash -e`), `sh`, and a
 * bash template with no pipefail do. `shell: bash` sets pipefail, and PowerShell, cmd and Python are not read here.
 */
const losesPipes = (shell, runsOn = "") => (shell ? shell !== "bash" && /^(ba)?sh\b/.test(shell) && !/pipefail/.test(shell) : !/windows/i.test(runsOn));

/** How sure it is that something runs tests: a command that does, a call that may, or neither. */
const SURE = 2;
const MAYBE = 1;
/** Whether a job or step never runs for what its file is used for. */
const never = (x, use) => (use.prTarget ? x.never.target : x.never.pr);
const ON_PR = { prTarget: false };

/**
 * Every check on a set of workflow files read together, `[{ path, text }]`. `owner` is the repository's own owner: its
 * actions are not third-party. `actions` holds the repository's own action files by folder, for steps that call them.
 * Returns the hits, `{ kind, path, line (counted from 1), text }`, and the files that could not be read.
 */
export function checkWorkflows(files, { owner, actions = {} } = {}) {
  const flows = new Map(files.map((f) => [f.path, readWorkflow(f.text)]));
  const local = new Map(Object.entries(actions).map(([dir, a]) => [dir, { path: a.path, ...readAction(a.text) }]));
  const cache = new Map();
  const commands = (step) => {
    if (!cache.has(step)) cache.set(step, commandsOf(step));
    return cache.get(step);
  };
  const actionOf = (step) => {
    const dir = localAction(step.uses?.ref);
    return dir === null ? null : (local.get(dir) ?? "unread");
  };

  /** How sure it is that a step runs tests, its local action's steps included. */
  const stepTests = (step, use = ON_PR, seen = new Set()) => {
    if (never(step, use)) return 0;
    const c = commands(step);
    if (c.tests.length) return SURE;
    const action = actionOf(step);
    if (action === "unread" || action?.error) return MAYBE;
    if (action) {
      if (seen.has(action)) return 0;
      return Math.max(0, ...action.steps.map((s) => stepTests(s, use, new Set([...seen, action]))));
    }
    if (step.uses && ((RUN_NAME.test(step.name ?? "") && !OTHER_NAME.test(step.name) && !HELPER_ACTION.test(step.uses.ref.split("@")[0])) || /^cypress-io\/github-action@/i.test(step.uses.ref))) return SURE;
    return TEST_NAME.test(step.name ?? "") || c.named ? MAYBE : 0;
  };
  /** The same for a workflow, with the workflows it calls. `named` counts a variable task under a test's name as sure. */
  const flowTests = (path, named = false, seen = new Set()) => {
    const flow = flows.get(path);
    if (!flow || flow.error) return MAYBE;
    if (seen.has(path)) return 0;
    const next = new Set([...seen, path]);
    return Math.max(0, ...flow.jobs.map((job) => {
      if (never(job, ON_PR)) return 0;
      if (job.uses) return localWorkflow(job.uses.ref) ? flowTests(localWorkflow(job.uses.ref), named, next) : MAYBE;
      return Math.max(0, ...job.steps.map((s) => (named && !s.uses && !never(s, ON_PR) && commands(s).open && RUN_NAME.test(s.name ?? "") ? SURE : stepTests(s))));
    }));
  };
  /**
   * How sure it is that a workflow, or one it calls, stops its older runs. A call into this repository that was not read
   * may, and so may one of several jobs: neither is reported, and neither is said to be fine.
   */
  const flowCancels = (path, seen = new Set()) => {
    const flow = flows.get(path);
    if (seen.has(path)) return 0;
    if (!flow || flow.error) return MAYBE;
    const next = new Set([...seen, path]);
    const stepCancels = (s, inside = new Set()) => {
      const ref = s.uses?.ref ?? "";
      if (CANCEL_ACTION.test(ref.split("@")[0])) return SURE;
      // This one skips a repeated run, and stops an older one only when told to.
      if (/^fkirc\/skip-duplicate-actions@/i.test(ref)) return s.with.cancel_others?.value === "true" ? SURE : /\$\{\{/.test(s.with.cancel_others?.value ?? "") ? MAYBE : 0;
      const action = actionOf(s);
      if (action === "unread" || action?.error) return MAYBE;
      if (action) return inside.has(action) ? 0 : Math.max(0, ...action.steps.map((x) => stepCancels(x, new Set([...inside, action]))));
      return s.run.some((r) => CANCEL_COMMAND.test(r.text)) || /cancelWorkflowRun\b/.test(s.with.script?.value ?? "") ? SURE : 0;
    };
    if (flow.cancels) return SURE;
    const jobs = flow.jobs.filter((j) => !never(j, ON_PR));
    const each = jobs.map((j) => (j.cancels ? SURE : j.uses ? (localWorkflow(j.uses.ref) ? flowCancels(localWorkflow(j.uses.ref), next) : 0) : 0));
    const steps = Math.max(0, ...jobs.flatMap((j) => j.steps.map((s) => stepCancels(s))));
    return Math.max(steps, each.length && each.every((x) => x === SURE) ? SURE : each.some((x) => x > 0) ? MAYBE : 0);
  };

  // What each file is run for: a workflow gates pull requests when it starts on one or in the merge queue, or when one
  // that does calls it. A bot that updates fixtures on a schedule is not a gate. `advisory` holds when every way it is
  // reached says so in a name.
  const reach = new Map();
  const visit = (path, use) => {
    const before = reach.get(path);
    const now = { gates: use.gates || Boolean(before?.gates), prTarget: use.prTarget || Boolean(before?.prTarget), advisory: use.advisory && (before?.advisory ?? true) };
    if (before && before.gates === now.gates && before.prTarget === now.prTarget && before.advisory === now.advisory) return;
    reach.set(path, now);
    const flow = flows.get(path);
    if (flow) {
      for (const job of flow.jobs) {
        if (never(job, now)) continue;
        const advisory = now.advisory || ADVISORY.test(`${flow.name ?? ""} ${job.name ?? job.id}`);
        if (job.uses && localWorkflow(job.uses.ref)) visit(localWorkflow(job.uses.ref), { ...now, advisory });
        for (const step of job.steps) if (localAction(step.uses?.ref) !== null && !never(step, now)) visit(localAction(step.uses.ref), { ...now, advisory: advisory || ADVISORY.test(step.name ?? "") });
      }
    } else for (const step of local.get(path)?.steps ?? []) if (localAction(step.uses?.ref) !== null && !never(step, now)) visit(localAction(step.uses.ref), now);
  };
  for (const [path, flow] of flows) {
    const prTarget = flow.on.events.has("pull_request_target");
    const gates = prTarget || flow.on.events.has("pull_request") || flow.on.events.has("merge_group");
    if (gates) visit(path, { gates, prTarget, advisory: false });
  }

  const hits = [];
  // What there was to check, so that a clean result is only ever said about something that was looked at.
  const seen = { tests: false, prTarget: 0, pins: 0, pushes: 0, stopped: 0 };
  const checkSteps = ({ path, lines, steps, start, end, job, says, env, use, shell = null, runsOn = "", guards = [] }) => {
    const hit = hitter(hits, path, lines);
    for (const [i, step] of steps.entries()) {
      if (never(step, use)) continue;
      const { all, hidden, piped } = commands(step);
      const tests = stepTests(step, use) === SURE;
      if (use.gates && tests) seen.tests = true;
      // The file's own word for it: a name, or a comment above the step or above the one that prepares it.
      const advisory = use.advisory || ADVISORY.test(`${says} ${step.name ?? ""}`) || saysSo(lines, step.start) || (i > 0 && saysSo(lines, steps[i - 1].start)) || echoesSo(steps[i + 1]);
      const extra = { job, step: step.name };
      if (use.gates && step.continueOnError !== null && tests) {
        // Something else that reads this step's result (its id, or every step's through toJSON(steps)) may still fail
        // the job: the retry-and-report pattern. Only an unread one is counted.
        const rest = [...lines.slice(start, step.start), ...lines.slice(step.end, end)].join("\n");
        const read = /toJSON\(\s*steps\s*\)/.test(rest) || (step.id && rest.includes(`steps.${step.id}.`));
        if (!read) hit(advisory || saysSo(lines, step.continueOnError) ? "by-design" : "continue-step", step.continueOnError, extra);
      }
      if (use.gates) for (const c of hidden) hit(advisory || saysSo(lines, c.line) ? "by-design" : "swallowed", c.line, extra);
      // A later step may read the log the pipe wrote, and decide by it.
      if (use.gates && step.continueOnError === null && losesPipes(step.shell ?? shell, runsOn)) {
        for (const c of piped) if (!readLater(c, all, steps.slice(i + 1))) hit(advisory || saysSo(lines, c.line) ? "by-design" : "piped", c.line, extra);
      }
      // A selector's flag can sit in the test command or in a variable that command uses (`pytest ${PYTEST_ARGUMENTS}`,
      // set in an env block), so each test command is read with the variables it names filled in. Other commands,
      // comments and step names in the same step are not read.
      if (use.gates) {
        const vars = { ...env, ...known(step.env, env) };
        const picked = new Set();
        for (const c of all) {
          const text = c.words.join(" ");
          const assign = text.match(/^\$?([A-Za-z_][A-Za-z0-9_]*)\s*(\+?)=\s*(.+)$/s);
          if (assign && (c.words.length === 1 || c.words[1] === "=")) {
            vars[assign[1]] = `${assign[2] ? `${vars[assign[1]] ?? ""} ` : ""}${expandVars(assign[3], vars)}`;
            continue;
          }
          const command = ` ${expandVars(text, vars)}`;
          if (/^\s*(echo|printf)\b/.test(command) || !(runsTests(text) || runsTests(command) || /\b(jest|vitest|pytest)\b/.test(command))) continue;
          for (const [tool, sel] of Object.entries(SELECTORS)) {
            if (!picked.has(tool) && sel.test(command)) {
              picked.add(tool);
              hit("selector", c.line, { ...extra, tool });
            }
          }
        }
      }
      if (use.prTarget && /^actions\/checkout@/i.test(step.uses?.ref ?? "")) {
        const ref = step.with.ref;
        if (ref && /github\.event\.pull_request\.head\.|github\.head_ref|refs\/pull\//.test(ref.value)) hit("pr-target-checkout", ref.line, { job, guards });
      }
    }
  };

  /** Every `uses:` of someone else's action that a tag or branch names, and how many there were to check. */
  const checkPins = (hit, uses, extra = {}) => {
    const pins = new Map();
    for (const u of uses) if (u) pins.set(u.line, u.ref);
    for (const [line, value] of [...pins].sort((a, b) => a[0] - b[0])) {
      const m = value.match(/^([^@\s]+)@(\S+)$/);
      if (!m || /^(\.|\$)\//.test(m[1]) || m[1].startsWith("docker://")) continue;
      const actionOwner = m[1].split("/")[0].toLowerCase();
      if (FIRST_PARTY.has(actionOwner) || actionOwner === String(owner ?? "").toLowerCase()) continue;
      seen.pins += 1;
      if (!/^[0-9a-f]{40}$/.test(m[2])) hit("unpinned", line, { action: m[1], ref: m[2], ...extra });
    }
  };

  const unread = [];
  for (const [path, flow] of flows) {
    if (flow.error) {
      unread.push({ path, line: flow.error.line + 1, reason: flow.error.message });
      continue;
    }
    const { lines, jobs, on } = flow;
    const hit = hitter(hits, path, lines);
    const use = reach.get(path) ?? { gates: false, prTarget: false, advisory: false };
    const env = known(flow.env);
    if (use.prTarget) seen.prTarget += 1;
    for (const job of jobs) {
      if (never(job, use)) continue;
      const says = `${flow.name ?? ""} ${job.name ?? job.id}`;
      // A job that ships something is not the check a pull request waits for, whatever it runs first.
      if (use.gates && job.continueOnError !== null && !ships(job) && job.steps.some((s) => stepTests(s, use) === SURE)) {
        hit(use.advisory || ADVISORY.test(says) || saysSo(lines, job.start) || saysSo(lines, job.continueOnError) || job.steps.some(echoesSo) ? "by-design" : "continue-job", job.continueOnError, { job: job.id });
      }
      const all = { ...env, ...known(job.env, env) };
      checkSteps({ path, lines, steps: job.steps, start: job.start, end: job.end, job: job.id, says, env: all, use, shell: job.shell ?? flow.shell, runsOn: `${job.runsOn} ${windowsOnly(lines, job) ? "windows" : ""}`, guards: use.prTarget ? guardsOf(flow, job) : [] });
    }

    // A workflow that may test pull requests: one that runs tests, or calls something that may, on pull_request or in
    // the merge queue. Its paths filter, if any, decides which pull requests it tests.
    const onPr = on.events.has("pull_request");
    const onQueue = on.events.has("merge_group");
    if ((onPr || onQueue) && flowTests(path) > 0) {
      const filters = onPr && !onQueue ? filtersOf(flow) : null;
      hit("pr-tests", filters?.line ?? on.line, { filtered: Boolean(filters), paths: filters?.paths ?? null, pathsIgnore: filters?.pathsIgnore ?? null });
    }
    // Nothing it runs cancels an older run, so a newer push leaves it working to the end. Said only of a workflow that
    // a push starts and that is seen to run tests.
    if ((onPr || onQueue) && flowTests(path, true) === SURE) seen.tests = true;
    if (startsOnPush(flow) && flowTests(path, true) === SURE) {
      seen.pushes += 1;
      const stops = flowCancels(path);
      if (stops === SURE) seen.stopped += 1;
      // Not said of one that deploys, publishes or releases: stopping that halfway is worse than letting it end.
      if (stops === 0 && !jobs.some(ships)) hit("no-cancel", on.line);
    }

    // Pins: every `uses:` in the file, steps and reusable workflows alike.
    checkPins(hit, jobs.flatMap((j) => [j.uses, ...j.steps.map((s) => s.uses)]));
  }
  // The repository's own actions: their pins, and what the workflows that gate pull requests run through them.
  for (const [dir, action] of local) {
    if (action.error) {
      unread.push({ path: action.path, line: action.error.line + 1, reason: action.error.message });
      continue;
    }
    checkPins(hitter(hits, action.path, action.lines), action.steps.map((s) => s.uses), { inAction: true });
    const use = reach.get(dir);
    if (use?.gates) checkSteps({ ...action, start: 0, end: action.lines.length, job: null, says: action.name ?? "", env: {}, use });
  }
  return { hits, unread, seen };
}

/** Whether the step after a test prints that it is meant to fail: `echo 'karma tests expected to fail'`. */
const echoesSo = (step) => Boolean(step?.run.some((r) => /^echo\b/.test(r.text) && DOES_NOT_BLOCK.test(r.text)));

/** Whether a later step reads the log a pipe wrote and looks in it for a failure or a pass. */
function readLater(command, all, later) {
  const from = all.indexOf(command);
  const logs = all.slice(from + 1).filter((c) => c.chain === command.chain && c.after === "|" && c.words[0] === "tee").flatMap((c) => c.words.slice(1)).filter((w) => !w.startsWith("-")).map((w) => w.split("/").pop());
  return logs.some((log) => log.length > 2 && !log.includes("$") && later.some((s) => s.run.some((r) => r.text.includes(log) && /\b(grep|egrep|rg|awk|sed)\b.*(fail|error|pass|success|\bok\b)/i.test(r.text))));
}

/** Whether a job whose machine a matrix picks names Windows and no other system. */
const windowsOnly = (lines, job) => {
  const text = lines.slice(job.start, job.end).join("\n");
  return /\$\{\{/.test(job.runsOn) && /\bwindows-/i.test(text) && !/\b(ubuntu|macos|linux)/i.test(text);
};

/**
 * What a pull_request_target job checks before it touches the pull request's code, as far as the file says: a label, who
 * opened it, that it comes from this repository, or a token that can only read. A job it needs guards it too.
 */
function guardsOf(flow, job, depth = 0) {
  const types = entryTypes(flow);
  const text = job.if;
  const out = new Set();
  if (/\blabels?\b/.test(text) || (types.length && types.every((t) => t === "labeled"))) out.add("a label");
  if (/author_association|user\.login|github\.actor|triggering_actor|user\.type/.test(text)) out.add("who opened it");
  if (/head\.repo\.full_name\s*==\s*github\.repository|head\.repo\.fork\s*==\s*false|!\s*github\.event\.pull_request\.head\.repo\.fork|github\.repository\s*==\s*github\.event\.pull_request\.head\.repo\.full_name/.test(text)) out.add("that it comes from this repository");
  if (depth < 3) for (const id of job.needs) for (const j of flow.jobs) if (j.id === id) for (const g of guardsOf(flow, j, depth + 1)) if (g !== READ_ONLY) out.add(g);
  if (depth === 0 && (job.readOnly ?? flow.readOnly)) out.add(READ_ONLY);
  return [...out];
}
const READ_ONLY = "read-only";

const hitter = (hits, path, lines) => (kind, i, extra = {}) => hits.push({ kind, path, line: i + 1, text: lines[i].trim().slice(0, 160), ...extra });

/** Whether a comment at the end of the line, or on the lines just above it, says the failure is not meant to block. */
function saysSo(lines, i) {
  const said = [lines[i].match(/\s#(.*)$/)?.[1] ?? ""];
  for (let k = i - 1; k >= 0 && /^\s*#/.test(lines[k]); k -= 1) said.unshift(lines[k].replace(/^\s*#/, ""));
  return DOES_NOT_BLOCK.test(said.join(" ").replace(/\s+/g, " "));
}

/**
 * The path of a workflow in this repository that a job calls (`./.github/workflows/x.yml`, or GitHub's newer form of the
 * same, `$/.github/workflows/x.yml`), or null.
 */
const localWorkflow = (ref) => ref.match(/^[.$]\/(\.github\/workflows\/[^/@\s]+\.ya?ml)$/i)?.[1] ?? null;

/** The folder of an action in this repository that a step calls (`./path/to/action` or `$/…`), or null. Never outside it. */
export function localAction(ref) {
  if (!/^[.$]\//.test(ref ?? "") || ref.includes("${{")) return null;
  const dir = posix.normalize(ref.replace(/^\$/, ".")).replace(/\/$/, "");
  return dir === ".." || dir.startsWith("../") ? null : dir;
}

/** Every folder of this repository's own actions that these workflow and action texts call. */
export function actionsCalled(texts, { action = false } = {}) {
  const steps = texts.flatMap((t) => (action ? readAction(t).steps : readWorkflow(t).jobs.flatMap((j) => j.steps)));
  return [...new Set(steps.map((s) => localAction(s.uses?.ref)).filter((d) => d !== null))];
}

/** At most this many of the repository's own actions are read, and calls between them are followed this deep. */
export const MAX_ACTIONS = 40;
const ACTION_DEPTH = 3;

/** Reads the actions these workflows call, by folder. `read(dir)` gives `{ path, text }`, or null when there is none. */
export async function collectActions(files, read, { max = MAX_ACTIONS } = {}) {
  const actions = {};
  let next = actionsCalled(files.map((f) => f.text));
  for (let depth = 0; depth < ACTION_DEPTH && next.length; depth += 1) {
    const wanted = next.filter((d) => !(d in actions)).slice(0, Math.max(0, max - Object.keys(actions).length));
    const found = (await mapLimit(wanted, 6, async (dir) => [dir, await read(dir)])).filter(([, a]) => a);
    for (const [dir, a] of found) actions[dir] = a;
    next = actionsCalled(found.map(([, a]) => a.text), { action: true });
  }
  return actions;
}

/** Every check on one workflow file on its own. What it calls is not read, so a call counts as one that may run tests. */
export const checkWorkflow = (path, text, { owner } = {}) => checkWorkflows([{ path, text }], { owner }).hits;

/** GitHub's workflow dependency lockfile: with it, each action's commit is recorded and tags are no longer trusted. */
export const LOCKFILE = "actions.lock";

const decode = (content) => Buffer.from(String(content ?? ""), "base64").toString("utf8");
const encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");

/**
 * Reads and checks every workflow file at the default branch. Never throws: a token that cannot read contents, or a
 * repository with no workflow folder, gives `{ checked: false, reason }`.
 */
export async function readWorkflowChecks(client, fullName, branch, { maxFiles = 60, maxActions = MAX_ACTIONS, onProgress } = {}) {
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
    const read = async (path) => decode((await client.get(`/repos/${fullName}/contents/${encodePath(path)}`, { ref: sha })).content);
    const texts = await mapLimit(files, 6, async (file) => {
      const text = await read(file.path);
      onProgress?.(++done, files.length);
      return { path: file.path, text };
    });
    // One request for each of the repository's own actions these workflows call, two when it is an action.yaml.
    const actions = await collectActions(
      texts,
      async (dir) => {
        for (const name of ["action.yml", "action.yaml"]) {
          try {
            return { path: `${dir}/${name}`, text: await read(`${dir}/${name}`) };
          } catch {
            // Not there, or not readable: the call then counts as one that may run tests.
          }
        }
        return null;
      },
      { max: maxActions },
    );
    const { hits, unread, seen } = checkWorkflows(texts, { owner, actions });
    // Only when no test was seen here is it worth asking whether another CI runs them: one more request, and none
    // without a login, when there are few to spend.
    const otherCi = seen.tests || maxActions === 0 ? [] : otherCiIn(await client.get(`/repos/${fullName}/contents`, { ref: sha }).then((l) => (Array.isArray(l) ? l.map((f) => f.name) : []), () => []));
    const linked = hits.map((h) => ({ ...h, url: `https://github.com/${fullName}/blob/${sha}/${encodePath(h.path)}#L${h.line}` }));
    return { checked: true, sha, files: files.length, total: all.length, lockfile, hits: linked, unread, seen, testsSeen: seen.tests, otherCi };
  } catch (error) {
    return { checked: false, reason: error.status === 404 ? "no workflow folder" : "workflow files not readable with this login" };
  }
}

/** Another CI's configuration, by the name it has at the top of a repository. */
const OTHER_CI = { ".circleci": "CircleCI", ".buildkite": "Buildkite", "bitrise.yml": "Bitrise", Jenkinsfile: "Jenkins", ".travis.yml": "Travis CI", "azure-pipelines.yml": "Azure Pipelines", ".gitlab-ci.yml": "GitLab CI" };
export const otherCiIn = (names) => Object.keys(OTHER_CI).filter((n) => names.includes(n)).map((n) => OTHER_CI[n]);

/** The checks grouped as the report shows them. */
export function groupChecks(w) {
  if (!w?.checked) return { falseGreen: [], piped: [], unpinned: [], prTarget: [], selectors: [], testers: [], noCancel: [], byDesign: [] };
  return {
    falseGreen: w.hits.filter((h) => h.kind === "continue-step" || h.kind === "continue-job" || h.kind === "swallowed"),
    piped: w.hits.filter((h) => h.kind === "piped"),
    unpinned: w.lockfile ? [] : w.hits.filter((h) => h.kind === "unpinned"),
    prTarget: w.hits.filter((h) => h.kind === "pr-target-checkout"),
    selectors: w.hits.filter((h) => h.kind === "selector"),
    testers: w.hits.filter((h) => h.kind === "pr-tests"),
    noCancel: w.hits.filter((h) => h.kind === "no-cancel"),
    byDesign: w.hits.filter((h) => h.kind === "by-design"),
  };
}
