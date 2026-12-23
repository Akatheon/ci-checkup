import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { COMMANDS } from "../src/cli/help.mjs";
import { GitHubError } from "../src/core/github.mjs";
import { checkWorkflow, checkWorkflows, groupChecks, readWorkflowChecks } from "../src/core/workflows.mjs";
import { checkWorkspace } from "../src/core/workspace.mjs";
import { measureRepository } from "../src/report/generate.mjs";
import { renderMarkdown } from "../src/report/markdown.mjs";
import { renderWorkspaceMarkdown, workspaceFindings } from "../src/report/workspace.mjs";

const CLI = fileURLToPath(new URL("../cli/ci-checkup.mjs", import.meta.url));
const cli = (args, options = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", ...options });
const tree = (files) => {
  const root = mkdtempSync(join(tmpdir(), "ci-checkup-041-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};
const W = ".github/workflows";
const kinds = (hits) => hits.map((h) => `${h.kind}:${h.line}`);

const INDENTED = `name: Check
on: pull_request_target
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - name: Unit
        continue-on-error: true
        run: npm test
      - run: |
          npm ci
          pytest || true
`;
const FLUSH = INDENTED.replace(/^ {6}(- )/gm, "    $1").replace(/^ {8}(\S)/gm, "      $1").replace(/^ {10}(\S)/gm, "        $1");

test("steps in the same column as their key are read like indented ones, and --strict fails on both", () => {
  assert.match(FLUSH, /\n {4}steps:\n {4}- uses/);
  const hits = checkWorkflow("w.yml", INDENTED);
  assert.deepEqual(kinds(hits), ["pr-target-checkout:9", "continue-step:11", "swallowed:15"]);
  assert.deepEqual(kinds(checkWorkflow("w.yml", FLUSH)), kinds(hits));
  for (const text of [INDENTED, FLUSH]) {
    const cwd = tree({ [`${W}/check.yml`]: text });
    const out = cli(["workflows", "--strict"], { cwd });
    assert.equal(out.status, 1, out.stdout + out.stderr);
    assert.doesNotMatch(out.stdout, /Nothing found/);
  }
});

test("a trigger list in the same column as on: is read, and a job that calls a workflow is still a call", () => {
  const flush = INDENTED.replace("on: pull_request_target", "on:\n- pull_request_target\n- push");
  assert.ok(kinds(checkWorkflow("w.yml", flush)).includes("pr-target-checkout:11"));
  const call = "on:\n  pull_request:\n    paths:\n    - src/**\njobs:\n  tests:\n    uses: other/flows/.github/workflows/t.yml@v1\n";
  const hits = checkWorkflow("w.yml", call);
  assert.deepEqual(kinds(hits), ["pr-tests:3", "unpinned:7"], "a call to another repository may run tests, which is not enough to say a push leaves tests running");
  assert.deepEqual(hits[0].paths, ["src/**"]);
});

const PR = (more = "", types = "") => `on:\n  pull_request:${types}\n${more}jobs:\n  t:\n    steps:\n      - run: npm test\n`;
const noCancel = (files, options) => checkWorkflows(Object.entries(files).map(([name, text]) => ({ path: `${W}/${name}`, text })), options).hits.filter((h) => h.kind === "no-cancel").map((h) => h.path.split("/").pop());

test("'a newer push does not stop the older run' is said only where a push leaves tests running", () => {
  assert.deepEqual(noCancel({ "a.yml": PR() }), ["a.yml"]);
  assert.deepEqual(noCancel({ "a.yml": PR("concurrency:\n  group: x\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n") }), []);
  assert.deepEqual(noCancel({ "a.yml": PR("concurrency:\n  group: x\n  cancel-in-progress: false\n") }), ["a.yml"]);
  // A label starts it, not a push; a cancel action; a job-level group.
  assert.deepEqual(noCancel({ "a.yml": PR("", "\n    types: [labeled]") }), []);
  assert.deepEqual(noCancel({ "a.yml": PR("", "\n    types:\n    - opened\n    - synchronize") }), ["a.yml"]);
  assert.deepEqual(noCancel({ "a.yml": `${PR()}  stop:\n    steps:\n      - uses: styfle/cancel-workflow-action@0.11.0\n` }), []);
  assert.deepEqual(noCancel({ "a.yml": PR().replace("  t:\n", "  t:\n    concurrency: { group: x, cancel-in-progress: true }\n") }), []);
  // No tests: a labeler, or a call to a workflow here that only writes a comment.
  assert.deepEqual(noCancel({ "a.yml": PR().replace("npm test", "gh pr edit --add-label x") }), []);
  const caller = "on: pull_request\njobs:\n  go:\n    uses: ./.github/workflows/b.yml\n";
  assert.deepEqual(noCancel({ "a.yml": caller, "b.yml": "on: workflow_call\njobs:\n  c:\n    steps:\n      - run: gh pr comment\n" }), []);
  assert.deepEqual(noCancel({ "a.yml": caller, "b.yml": "on: workflow_call\njobs:\n  c:\n    steps:\n      - run: npm test\n" }), ["a.yml"]);
  assert.deepEqual(noCancel({ "a.yml": caller, "b.yml": "on: workflow_call\nconcurrency: { group: y, cancel-in-progress: true }\njobs:\n  c:\n    steps:\n      - run: npm test\n" }), []);
  // Two workflows that call each other end the walk.
  assert.deepEqual(noCancel({ "a.yml": caller, "b.yml": "on: workflow_call\njobs:\n  c:\n    uses: ./.github/workflows/a.yml\n" }), []);
});

test("a hidden failure is found in a called workflow and in the repository's own action, on its own line", async () => {
  const root = tree({
    [`${W}/pr.yml`]: "on: pull_request\njobs:\n  a:\n    uses: ./.github/workflows/tests.yml\n  b:\n    steps:\n      - uses: ./.github/actions/run-tests\n      - uses: ./../outside\n",
    [`${W}/tests.yml`]: "on: workflow_call\njobs:\n  unit:\n    steps:\n      - run: go test ./... || true\n",
    ".github/actions/run-tests/action.yml": "name: Run the suite\nruns:\n  using: composite\n  steps:\n  - run: npm test\n    shell: bash\n    continue-on-error: true\n",
  });
  const { workflows } = await checkWorkspace(root);
  assert.deepEqual(groupChecks(workflows).falseGreen.map((h) => `${h.path}:${h.line}`).sort(), [".github/actions/run-tests/action.yml:7", ".github/workflows/tests.yml:5"]);
  // The same workflow run only on a schedule is nobody's gate.
  const nightly = tree({ [`${W}/tests.yml`]: "on:\n  workflow_call:\n  schedule:\n    - cron: '0 0 * * *'\njobs:\n  unit:\n    steps:\n      - run: go test ./... || true\n" });
  assert.equal(groupChecks((await checkWorkspace(nightly)).workflows).falseGreen.length, 0);
});

test("read from GitHub, a repository's own actions are fetched, and one that is missing ends nothing", async () => {
  const files = { [`${W}/ci.yml`]: "on: pull_request\njobs:\n  t:\n    steps:\n      - uses: ./ci/tests\n      - uses: ./ci/gone\n", "ci/tests/action.yaml": "runs:\n  using: composite\n  steps:\n    - run: npm test || true\n" };
  const asked = [];
  const client = {
    async get(path) {
      if (path.includes("/branches/")) return { commit: { sha: "a".repeat(40) } };
      if (path.endsWith(`/contents/${W}`)) return [{ type: "file", name: "ci.yml", path: `${W}/ci.yml` }];
      const file = path.split("/contents/")[1];
      asked.push(file);
      if (!files[file]) throw new GitHubError("Not found", 404);
      return { content: Buffer.from(files[file]).toString("base64") };
    },
  };
  const w = await readWorkflowChecks(client, "o/r", "main");
  assert.deepEqual(groupChecks(w).falseGreen.map((h) => h.url), [`https://github.com/o/r/blob/${"a".repeat(40)}/ci/tests/action.yaml#L4`]);
  asked.length = 0;
  await readWorkflowChecks(client, "o/r", "main", { maxActions: 0 });
  assert.deepEqual(asked, [`${W}/ci.yml`], "with no login the few requests go to the workflows");
});

test("a check that says it does not block is listed apart, not counted; the same check without the word is counted", () => {
  const wf = (name, comment = "") => `on: pull_request\njobs:\n  e:\n    name: ${name}\n    # Runs on every pull request.${comment}\n    continue-on-error: true\n    steps:\n      - run: npm test\n`;
  assert.deepEqual(kinds(checkWorkflow("w.yml", wf("Browser tests"))).slice(0, 1), ["continue-job:6"]);
  for (const text of [wf("Browser tests (advisory)"), wf("Detect flaky tests"), wf("Browser tests", " It does not block a merge.")]) {
    const hits = checkWorkflow("w.yml", text);
    assert.equal(groupChecks({ checked: true, hits }).falseGreen.length, 0);
    assert.deepEqual(kinds(groupChecks({ checked: true, hits }).byDesign), ["by-design:6"]);
  }
  const state = { fullName: "o/r", workflows: { checked: true, files: 1, total: 1, hits: checkWorkflow("w.yml", wf("Nightly, non-blocking")) } };
  assert.match(renderWorkspaceMarkdown(state), /Not counted, because the file says it is not meant to block: `w\.yml:6`/);
});

test("a step around the tests is not a test run: fetching timings, a job another event starts", () => {
  const step = (name, run, more = "") => `on: pull_request\njobs:\n  e:\n${more}    steps:\n      - name: ${name}\n        run: ${run}\n        continue-on-error: true\n`;
  assert.equal(checkWorkflow("w.yml", step("Fetch test timings", "node run-tests.js --timings")).filter((h) => h.kind === "continue-step").length, 0);
  assert.equal(checkWorkflow("w.yml", step("Run tests", "node run-tests.js")).filter((h) => h.kind === "continue-step").length, 1);
  assert.equal(checkWorkflow("w.yml", step("Generate coverage", "pytest --cov")).filter((h) => h.kind === "continue-step").length, 1);
  assert.deepEqual(kinds(checkWorkflow("w.yml", step("Run tests", "npm test", "    if: github.event_name == 'schedule'\n"))), []);
});

test("a file that cannot be read is said to be unread, and is never 'nothing found'", async () => {
  const root = tree({ [`${W}/bad.yml`]: "on: pull_request\njobs:\n  a:\n    steps: [\n" });
  const state = await checkWorkspace(root);
  assert.equal(state.workflows.unread.length, 1);
  const found = workspaceFindings(state);
  assert.deepEqual(found.map((f) => [f.key, f.severity]), [["unread", "warning"]]);
  assert.match(found[0].places[0].text, /never closed/);
  assert.doesNotMatch(renderWorkspaceMarkdown(state), /Nothing found/);
});

test("--help answers after every command, and workflows takes a folder", () => {
  for (const command of COMMANDS) {
    const out = cli([command, "--help"]);
    assert.equal(out.status, 0, `${command}: ${out.stderr}`);
    assert.match(out.stdout, /^CI checkup .*\d+\.\d+\.\d+\n\nUsage:/);
  }
  const root = tree({ [`${W}/check.yml`]: INDENTED });
  const out = cli(["workflows", root, "--json"], { cwd: tmpdir() });
  assert.equal(JSON.parse(out.stdout).files, 1);
  const none = cli(["workflows", "owner/repo"], { cwd: tmpdir() });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /No such folder/);
});

/** A GitHub that has one public repository with no runs, and refuses every token. */
const publicOnly = (authenticated, { hidden = false } = {}) => ({
  authenticated,
  stats: () => ({ requests: 1, remaining: 50 }),
  async get(path) {
    if (authenticated) throw new GitHubError("GitHub refused the token (401). Sign in again with `gh auth login`, or set GH_TOKEN.", 401);
    if (hidden) throw new GitHubError("Not found", 404);
    if (path === "/repos/o/r") return { full_name: "o/r", private: false, default_branch: "main", html_url: "https://github.com/o/r" };
    throw new GitHubError("Not found", 404);
  },
  all: async () => [],
  async *pages() {
    yield [];
  },
});

test("a refused token does not stop a public repository's checkup, and says what happened", async () => {
  const { summary } = await measureRepository("o/r", { client: publicOnly(true), anonymous: publicOnly(false), checks: true });
  assert.equal(summary.noLogin, true);
  assert.equal(summary.tokenRefused, true);
  assert.match(renderMarkdown(summary), /GitHub refused your token \(401\), so this is a quick look/);
  await assert.rejects(measureRepository("o/r", { client: publicOnly(true), anonymous: publicOnly(false, { hidden: true }) }), /refused the token/);
});

test("--json with --out writes the report too, and stdout stays JSON", () => {
  const root = tree({
    "fake.mjs": `const sha = "a".repeat(40);
globalThis.fetch = async (url) => {
  const path = new URL(url).pathname;
  const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
  if (path === "/repos/o/r") return ok({ full_name: "o/r", private: false, default_branch: "main", html_url: "https://github.com/o/r" });
  if (path.endsWith("/actions/runs")) return ok({ total_count: 0, workflow_runs: [] });
  if (path.endsWith("/pulls")) return ok([]);
  return new Response("{}", { status: 404 });
};`,
  });
  const out = join(root, "report.html");
  const env = { ...process.env, GH_TOKEN: "x", NODE_OPTIONS: `--import ${join(root, "fake.mjs")}`, CI_CHECKUP_NO_OPEN: "1" };
  const stdout = execFileSync(process.execPath, [CLI, "o/r", "--json", "--out", out], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  assert.equal(JSON.parse(stdout).repo.name, "o/r");
  assert.ok(existsSync(out) && existsSync(join(root, "report.card.svg")));
  assert.match(readFileSync(out, "utf8"), /^<!doctype html>/i);
});

test("on pull_request_target a branch condition hides nothing; one that asks for another event does", () => {
  const job = (condition) => INDENTED.replace("    runs-on", `    if: ${condition}\n    runs-on`);
  assert.deepEqual(kinds(checkWorkflow("w.yml", job("github.ref == 'refs/heads/main'"))), ["pr-target-checkout:10", "continue-step:12", "swallowed:16"]);
  assert.deepEqual(kinds(checkWorkflow("w.yml", job("github.event_name == 'schedule'"))), []);
  const step = INDENTED.replace("      - uses: actions/checkout@v4\n", "      - uses: actions/checkout@v4\n        if: github.ref == 'refs/heads/main'\n");
  assert.ok(kinds(checkWorkflow("w.yml", step)).includes("pr-target-checkout:10"));
});

test("a workflow called only by a scheduled job is not a gate, and a call that was not read is never held against it", () => {
  const nightly = { path: `${W}/nightly.yml`, text: "on: workflow_call\njobs:\n  n:\n    continue-on-error: true\n    steps:\n      - run: npm test\n" };
  const caller = (more) => ({ path: `${W}/pr.yml`, text: `on: pull_request\njobs:\n  unit:\n    steps:\n      - run: npm test\n  n:\n${more}    uses: ./.github/workflows/nightly.yml\n` });
  const falseGreen = (files) => groupChecks({ checked: true, hits: checkWorkflows(files).hits }).falseGreen.length;
  assert.equal(falseGreen([caller("    if: github.event_name == 'schedule'\n"), nightly]), 0);
  assert.equal(falseGreen([caller(""), nightly]), 1);
  // Not read: past the file limit, or an action when there is no login. It may cancel the older run.
  assert.deepEqual(noCancel({ "pr.yml": caller("").text }), []);
  assert.deepEqual(noCancel({ "pr.yml": caller("").text, "nightly.yml": nightly.text }), ["pr.yml"]);
  assert.deepEqual(noCancel({ "pr.yml": PR().replace("      - run", "      - uses: ./ci/setup\n      - run") }), []);
  const broken = checkWorkflows([{ path: `${W}/pr.yml`, text: PR().replace("      - run", "      - uses: ./ci/setup\n      - run") }], { actions: { "ci/setup": { path: "ci/setup/action.yml", text: "runs: [\n" } } });
  assert.deepEqual(broken.unread.map((u) => u.path), ["ci/setup/action.yml"]);
});

test("a comment above the step, the one before it or the job can say that it does not block", () => {
  const wf = (above, before = "") => `on: pull_request\njobs:\n  e:\n    steps:\n${before}      - uses: actions/setup-go@v5\n${above}      - name: Run the tests on the newest Go\n        continue-on-error: true\n        run: go test ./...\n`;
  const counted = (text) => groupChecks({ checked: true, hits: checkWorkflow("w.yml", text) }).falseGreen.length;
  assert.equal(counted(wf("")), 1);
  assert.equal(counted(wf("      # A new Go can change what a test sees.\n")), 1);
  assert.equal(counted(wf("      # These do not fail the job.\n")), 0);
  assert.equal(counted(wf("", "      # These steps come last. They do\n      # not fail the job.\n")), 0);
});
