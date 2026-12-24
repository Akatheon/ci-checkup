import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksFirst } from "../src/core/conditions.mjs";
import { gradeCheckup } from "../src/core/grade.mjs";
import { testStepClassifier } from "../src/core/metrics.mjs";
import { runsTests } from "../src/core/testcommands.mjs";
import { checkWorkflow, checkWorkflows, groupChecks, otherCiIn } from "../src/core/workflows.mjs";
import { checkWorkspace } from "../src/core/workspace.mjs";
import { parseYaml } from "../src/core/yaml.mjs";
import { guardLine } from "../src/report/findings.mjs";
import { NO_TESTS_SEEN, renderWorkspaceMarkdown, workflowAllClear, workspaceFindings } from "../src/report/workspace.mjs";

const W = ".github/workflows";
const count = (hits, ...kinds) => hits.filter((h) => kinds.includes(h.kind)).length;
const wf = (steps, { on = "on: pull_request\n", job = "", top = "" } = {}) => `name: t\n${on}${top}jobs:\n  t:\n    runs-on: ubuntu-latest\n${job}    steps:\n${steps}`;
const run = (script, more = "") => `      - run: |\n${script.split("\n").map((l) => `          ${l}\n`).join("")}${more}`;
const folder = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "ci-checkup-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

test("a test piped into a printer is reported when the shell loses its result, and only then", () => {
  const piped = (text) => count(checkWorkflow("w.yml", text), "piped");
  for (const cmd of ["pytest | tee out.log", "make test 2>&1 | tee out.log", "xcodebuild test | xcbeautify", "xcodebuild test | bundle exec xcpretty", "npm test | grep -v warning", "helm unittest chart | tee out.log"]) assert.equal(piped(wf(run(cmd))), 1, cmd);
  assert.equal(piped(wf(run("pytest | tee out.log", "        shell: bash -e {0}\n"))), 1, "a bash template with no pipefail");
  const fine = {
    "shell: bash on the step": wf(run("pytest | tee out.log", "        shell: bash\n")),
    "shell: bash on the job": wf(run("pytest | tee out.log"), { job: "    defaults:\n      run:\n        shell: bash\n" }),
    "shell: bash on the workflow": wf(run("pytest | tee out.log"), { top: "defaults:\n  run:\n    shell: bash\n" }),
    "a template with pipefail": wf(run("pytest | tee out.log", "        shell: bash -eo pipefail {0}\n")),
    "set -o pipefail": wf(run("set -o pipefail\npytest | tee out.log")),
    PIPESTATUS: wf(run("pytest | tee out.log\nexit ${PIPESTATUS[0]}")),
    "the log is searched for a failure": wf(run("mvn test | tee mvn.log\nif grep -q \"BUILD FAILURE\" mvn.log; then exit 1; fi")),
    "a later step searches the log": wf(run("pytest | tee out.log") + run("grep -q FAILED out.log && exit 1")),
    PowerShell: wf(run("pytest | tee out.log", "        shell: pwsh\n")),
    "a Windows runner": wf(run("pytest | tee out.log")).replace("ubuntu-latest", "windows-latest"),
    "the test comes last in the pipe": wf(run("cat files.txt | xargs pytest")),
    "a tool that reads the results itself": wf(run("go test ./... | go-junit-report -set-exit-code")),
    "not a test": wf(run("npm run build | tee out.log")),
    "a value printed with node": wf(run("V=$(node -p \"require('./package.json').devDependencies['@playwright/test']\" | sed 's/^~//')")),
  };
  for (const [why, text] of Object.entries(fine)) assert.equal(piped(text), 0, why);
});

test("a workflow's own shell does not reach a workflow it calls", () => {
  const files = [
    { path: `${W}/a.yml`, text: "on: pull_request\ndefaults:\n  run:\n    shell: bash\njobs:\n  t:\n    uses: ./.github/workflows/t.yml\n" },
    { path: `${W}/t.yml`, text: "on: workflow_call\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pytest | tee out.log\n" },
  ];
  assert.deepEqual(checkWorkflows(files).hits.filter((h) => h.kind === "piped").map((h) => `${h.path}:${h.line}`), [`${W}/t.yml:6`]);
});

test("a result lost in a pipe is an error with a fix, and costs no grade points until the rubric says so", async () => {
  const state = await checkWorkspace(folder({ [`${W}/ci.yml`]: wf(run("pytest | tee out.log")) }));
  const [found] = workspaceFindings(state);
  assert.equal(found.key, "piped");
  assert.equal(found.severity, "error");
  assert.match(found.fix.do, /pipefail/);
  const summary = { wait: { n: 20, median: 60, p90: 60 }, flaky: { jobs: [], runs: 0 }, workflows: state.workflows };
  const grade = gradeCheckup(summary);
  assert.equal(grade.score, 100);
  assert.match(grade.note, /1 test step whose failure a pipe hides is listed above and cost no points here/);
});

test("fetching, reporting and repairing are not test runs, whatever the step is called", () => {
  const step = (name, uses) => wf(`      - name: ${name}\n        uses: ${uses}\n        continue-on-error: true\n`);
  for (const [name, uses] of [["Download changed-run test results", "actions/download-artifact@v4"], ["Run test report", "dorny/test-reporter@v2"], ["Running the tests cache", "actions/cache@v4"]]) assert.equal(count(checkWorkflow("w.yml", step(name, uses)), "continue-step"), 0, name);
  assert.equal(count(checkWorkflow("w.yml", step("Run e2e tests", "acme/run-e2e@v1")), "continue-step"), 1);
  assert.equal(runsTests("pnpm run test:engines --fix"), false);
  // An option inside a quoted script is that command's own, and says nothing of the others beside it.
  for (const cmd of ['bash -c "eslint --fix . && npm test"', 'docker run --rm app sh -c "ruff check --fix . && pytest"', 'pytest -k "not --list"', 'bash -c "pytest --collect-only && pytest"']) assert.equal(runsTests(cmd), true, cmd);
  for (const cmd of ['bash -c "eslint --fix ."', 'bash -c "pytest --collect-only"', "npm test -- --listTests", "mvn verify -DskipTests"]) assert.equal(runsTests(cmd), false, cmd);
  // Node's own -p and -e come before the script; what comes after it is the script's.
  for (const cmd of ["node scripts/run-tests.js -e staging", "node scripts/run-tests.js -p 4", "node --env-file .env scripts/run-tests.js --eval all"]) assert.equal(runsTests(cmd), true, cmd);
  for (const cmd of ["node -p \"require('./test/version.js')\"", "node -e 'require(\"./test/run.js\")'", "node --print 1"]) assert.equal(runsTests(cmd), false, cmd);
  assert.equal(runsTests("make parallelize-tests"), false);
  assert.equal(runsTests("helm unittest chart"), true);
  assert.equal(runsTests('./scripts/runtox.sh "py3.12-common"'), true);
});

test("a job that ships something is not told to be cancelled, nor taken for the check a pull request waits for", () => {
  const on = "on:\n  push:\n  pull_request:\n";
  const newer = (text) => count(checkWorkflow("w.yml", text), "no-cancel");
  assert.equal(newer(wf(run("npm test"), { on })), 1);
  assert.equal(newer(wf(run("npm test"), { on, job: "    name: Deploy preview\n" })), 0);
  assert.equal(newer(wf(run("npm test") + run("npm publish --tag pr"), { on })), 0);
  assert.equal(newer(wf(run("npm test") + run("npm publish --dry-run"), { on })), 1);
  assert.equal(newer(wf(run("npm test"), { on, job: "    name: Test the release build\n" })), 1);
  assert.equal(newer(wf(run("npm test"), { on }) + "  publish:\n    if: github.event_name == 'push'\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm publish\n"), 1, "a publish that never runs on a pull request");
  const guarded = "      - run: npm publish\n        if: github.event_name != 'pull_request'\n";
  assert.equal(newer(wf(run("npm test") + guarded, { on })), 1, "a publish step kept off pull requests");
  assert.equal(count(checkWorkflow("w.yml", wf(run("npm test") + guarded, { on, job: "    continue-on-error: true\n" })), "continue-job"), 1, "and it hides no lost failure");
  const dry = "      - name: Publish dry-run\n        run: ./release.sh --dry\n      - name: Publish libraries\n        if: github.event_name == 'push'\n        run: ./release.sh\n";
  assert.equal(newer(wf(run("npm test") + dry, { on, job: "    name: Publish on npm\n" })), 1, "on a pull request it only rehearses");
  assert.equal(count(checkWorkflow("w.yml", wf(run("npm test"), { job: "    name: Publish prerelease\n    continue-on-error: true\n" })), "continue-job"), 0);
});

test("fkirc/skip-duplicate-actions stops an older run only with cancel_others", () => {
  const w = (more) => checkWorkflow("w.yml", wf(`      - uses: fkirc/skip-duplicate-actions@v5\n${more}      - run: pytest\n`));
  assert.equal(count(w(""), "no-cancel"), 1);
  assert.equal(count(w("        with:\n          cancel_others: 'true'\n"), "no-cancel"), 0);
  assert.equal(count(w("        with:\n          cancel_others: ${{ inputs.c }}\n"), "no-cancel"), 0, "not known, so not said");
});

test("the $/ form, steps in a parallel group, an anchored key and a pair in brackets are all read", () => {
  const files = [
    { path: `${W}/a.yml`, text: "on: pull_request\njobs:\n  t:\n    uses: $/.github/workflows/t.yml\n" },
    { path: `${W}/t.yml`, text: "on: workflow_call\njobs:\n  t:\n    steps:\n      - uses: $/ci/tests\n" },
  ];
  const actions = { "ci/tests": { path: "ci/tests/action.yml", text: "runs:\n  using: composite\n  steps:\n    - run: pytest || true\n      shell: bash\n" } };
  assert.deepEqual(checkWorkflows(files, { actions }).hits.filter((h) => h.kind === "swallowed").map((h) => h.path), ["ci/tests/action.yml"]);
  assert.equal(count(checkWorkflow("w.yml", wf("      - parallel:\n          - name: Lint\n            run: eslint .\n          - name: Unit\n            run: npm test || true\n")), "swallowed"), 1);
  assert.equal(count(checkWorkflow("w.yml", wf("      - &t run: pytest || true\n        name: Unit\n")), "swallowed"), 1);
  const on = parseYaml('schedule: [cron: "0 17 * * 1-5"]\n').entries[0].value;
  assert.deepEqual(on.items[0].entries.map((e) => [e.key, e.value.value]), [["cron", "0 17 * * 1-5"]]);
});

test("pins inside the repository's own actions are found, named by file and line, and not graded yet", async () => {
  const dir = folder({
    [`${W}/ci.yml`]: "on: pull_request\njobs:\n  t:\n    steps:\n      - uses: ./.github/actions/setup\n      - run: npm test\n",
    ".github/actions/setup/action.yml": "runs:\n  using: composite\n  steps:\n    - uses: pnpm/action-setup@v4\n",
  });
  const { workflows } = await checkWorkspace(dir);
  assert.deepEqual(groupChecks(workflows).unpinned.map((h) => `${h.path}:${h.line} ${h.action}@${h.ref}`), [".github/actions/setup/action.yml:4 pnpm/action-setup@v4"]);
  const grade = gradeCheckup({ wait: { n: 20, median: 60, p90: 60 }, flaky: { jobs: [], runs: 0 }, workflows });
  assert.equal(grade.score, 100);
  assert.match(grade.note, /1 action pinned to a tag inside the repository's own actions is listed above and cost no points here/);
});

test("an all-clear is said only about what there was to check", async () => {
  const text = async (files) => renderWorkspaceMarkdown(await checkWorkspace(folder(files)));
  const none = await text({ [`${W}/lint.yml`]: wf(run("eslint .")), "Jenkinsfile": "", ".circleci/config.yml": "" });
  assert.ok(none.includes(NO_TESTS_SEEN));
  assert.match(none, /also has CircleCI configuration, which ci-checkup does not read/);
  assert.match(none, /also has Jenkins configuration/);
  assert.doesNotMatch(none, /no test failure is hidden|a newer push stops/);
  const clean = await text({ [`${W}/ci.yml`]: wf(run("npm test"), { top: "concurrency:\n  group: x\n  cancel-in-progress: true\n" }), Jenkinsfile: "" });
  assert.match(clean, /Nothing found in what was checked: no test failure is hidden and a newer push stops the older run\./);
  assert.doesNotMatch(clean, /Jenkins|pull_request_target|pinned/, "nothing is said about what is not there");
  const partly = await checkWorkspace(folder({ [`${W}/ci.yml`]: wf("      - uses: ./.github/actions/gone\n" + run("npm test")) }));
  assert.deepEqual(workflowAllClear(partly.workflows).clear, ["no test failure is hidden"], "an action that was not read may cancel older runs, so neither is said");
  assert.equal((await checkWorkspace(folder({ [`${W}/lint.yml`]: wf(run("eslint .")) }))).workflows.testsSeen, false);
  assert.deepEqual(otherCiIn(["src", ".travis.yml", "bitrise.yml"]), ["Bitrise", "Travis CI"]);
});

test("a condition counts as a check only when every way in holds one", () => {
  const pr = "github.event.pull_request";
  const label = `contains(${pr}.labels.*.name, 'run')`;
  const staff = `contains(fromJSON('["OWNER", "MEMBER"]'), ${pr}.author_association)`;
  const same = `${pr}.head.repo.full_name == github.repository`;
  const [L, W, S] = ["a label", "who opened it", "that it comes from this repository"];
  for (const [condition, want] of [
    [label, [L]], [staff, [W]], [same, [S]], [`!${pr}.head.repo.fork`, [S]], ["github.event.label.name == 'run'", [L]], ["github.actor == 'renovate[bot]'", [W]],
    [`\${{ github.event_name == 'pull_request_target' && ${same} && ${label} }}`, [S, L]],
    [`${label} && (github.event.action != 'labeled' || github.event.label.name == 'run') && (${staff} || github.actor == 'me')`, [L, W]],
    // Another event, or an input nobody can set here, is no way in.
    [`github.event_name == 'push' || ${label}`, [L]], [`inputs.edition || ${label}`, [L]], [`github.event_name != 'pull_request_target' || ${label}`, [L]],
    // Leaving someone or something out lets everyone else in.
    ["github.actor != 'dependabot[bot]'", []], [`!contains(${pr}.labels.*.name, 'skip')`, []], [`${pr}.user.type == 'User'`, []], [`${pr}.author_association != 'OWNER'`, []],
    [`!(${label})`, []], [`${pr}.user.login == github.actor`, []], [`${pr}.head.repo.full_name != github.repository`, []],
    // One way in with no check is enough.
    [`${label} || github.event.action == 'opened'`, []], [`${label} || success()`, []], ["", []], [null, []], ["always()", []],
  ]) assert.deepEqual(checksFirst(condition), want, String(condition));
  assert.deepEqual(checksFirst(`inputs.edition || ${label}`, { called: true }), [], "a workflow that is called can be handed its inputs");
});

test("a pull_request_target checkout says which guard was seen", () => {
  const w = (job, top = "") => checkWorkflow("w.yml", wf("      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n", { on: "on: pull_request_target\n", job, top })).find((h) => h.kind === "pr-target-checkout").guards;
  assert.deepEqual(w(""), []);
  assert.deepEqual(w("    if: contains(github.event.pull_request.labels.*.name, 'safe')\n"), ["a label"]);
  assert.deepEqual(w("    if: github.event.pull_request.head.repo.full_name == github.repository\n", "permissions:\n  contents: read\n"), ["that it comes from this repository", "read-only"]);
  assert.deepEqual(w("    if: github.actor != 'dependabot[bot]'\n"), []);
  const gate = (own) => checkWorkflow("w.yml", `on: pull_request_target\njobs:\n  gate:\n    if: github.event.label.name == 'safe'\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n  t:\n    needs: gate\n${own}    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          ref: \${{ github.head_ref }}\n`).find((h) => h.kind === "pr-target-checkout").guards;
  assert.deepEqual(gate(""), ["a label"]);
  assert.deepEqual(gate("    if: always()\n"), [], "it runs even when the job that checks was skipped");
  assert.deepEqual(gate("    if: always() && needs.gate.result == 'success'\n"), ["a label"]);
  const hits = (...guards) => guards.map((g) => ({ guards: g }));
  assert.equal(guardLine(hits([])), "This workflow can reach the repository's secrets and write access.");
  assert.equal(guardLine(hits(["a label"])), "It checks a label first. Make sure that is enough, because the job can reach the repository's secrets and write access.");
  assert.equal(guardLine(hits(["read-only"])), "This workflow can reach the repository's secrets, though the token can only read.", "a read-only token does not keep secrets away");
  assert.match(guardLine(hits(["a label"], [])), /^1 of these 2 is seen to check nothing first, and can reach the repository's secrets and write access/, "an unguarded place is not hidden by a guarded one");
  assert.match(guardLine(hits([], [])), /^These workflows can reach/);
});

test("which steps count towards the wait has not changed", () => {
  const isTest = testStepClassifier();
  assert.equal(isTest("Run tests"), true);
});
