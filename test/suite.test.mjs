import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { androidSignals, localCheckout, repoFromRemote, skipMarkers } from "../src/core/local.mjs";
import { definitionsIn, filterRuns, globToRegex, removedTests, selectorExposure, untestedByFilters } from "../src/core/prs.mjs";
import { SELECTORS, checkWorkflow, groupChecks } from "../src/core/workflows.mjs";
import { findings } from "../src/report/findings.mjs";

const pr = (number, files, extra = {}) => ({ number, url: `https://github.com/o/r/pull/${number}`, title: `PR ${number}`, merged: true, partial: false, files: files.map((f) => (typeof f === "string" ? { path: f, status: "modified", patch: null, deletions: 0 } : f)), ...extra });
const read = (prs) => ({ checked: true, read: prs.length, max: 100, prs });

test("a test selector in a pull-request workflow is named, with its own docs' words", () => {
  const wf = `on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest --testmon -x\n      - run: npx jest --changedSince=origin/main\n      - run: pnpm vitest run --changed HEAD~1\n      - run: pytest tests/\n`;
  const hits = checkWorkflow("ci.yml", wf).filter((h) => h.kind === "selector");
  assert.deepEqual(hits.map((h) => h.tool), ["testmon", "jest", "vitest"]);
  for (const sel of Object.values(SELECTORS)) assert.ok(sel.quote && sel.url.startsWith("https://"));
  assert.equal(checkWorkflow("x.yml", "on: schedule\njobs:\n  t:\n    steps:\n      - run: pytest --testmon\n").filter((h) => h.kind === "selector").length, 0, "a scheduled job gates nothing");
});

test("a selector is read from the test command and the variables it uses, never from a comment, a name or another command", () => {
  const on = "on: pull_request\n";
  const tools = (body) => checkWorkflow("ci.yml", on + body).filter((h) => h.kind === "selector").map((h) => h.tool);
  assert.deepEqual(tools("jobs:\n  t:\n    steps:\n      - run: |\n          npx jest --ci\n          curl -o out.json https://x\n"), []);
  assert.deepEqual(tools("jobs:\n  t:\n    steps:\n      - run: |\n          pnpm vitest run\n          git diff --changed\n"), []);
  assert.deepEqual(tools("jobs:\n  t:\n    steps:\n      - name: Tests (no --testmon here)\n        run: pytest tests/\n"), []);
  assert.deepEqual(tools("jobs:\n  t:\n    steps:\n      - run: |\n          # we used to pass --testmon\n          pytest tests/\n"), []);
  const env = "env:\n  PYTEST_ARGUMENTS: -v --testmon\n  PYTEST_ARGUMENTS_NON: -v\n";
  assert.deepEqual(tools(env + "jobs:\n  t:\n    steps:\n      - env:\n          PYTEST_ARGUMENTS: ${{ env.PYTEST_ARGUMENTS_NON }}\n        run: pytest ${PYTEST_ARGUMENTS} tests/\n"), []);
  assert.deepEqual(tools(env + "jobs:\n  t:\n    steps:\n      - env:\n          PYTEST_ARGUMENTS: ${{ env.PYTEST_ARGUMENTS }}\n        run: |\n          $args = $env:PYTEST_ARGUMENTS -split ' '\n          pytest @args tests/\n"), ["testmon"]);
});

test("GitHub's path filter patterns and paths-ignore behave as its docs say", () => {
  assert.ok(globToRegex("**.js").test("a/b/c.js"));
  assert.ok(globToRegex("*.js").test("app.js") && !globToRegex("*.js").test("src/app.js"));
  assert.ok(globToRegex("docs/**").test("docs/a/b.md"));
  assert.ok(globToRegex("*.jsx?").test("page.js") && globToRegex("*.jsx?").test("page.jsx"));
  assert.equal(filterRuns({ paths: ["sub/**", "!sub/manual/**"] }, ["sub/manual/x.md"]), false);
  assert.equal(filterRuns({ paths: ["sub/**", "!sub/manual/**"] }, ["sub/manual/x.md", "sub/a.py"]), true);
  assert.equal(filterRuns({ pathsIgnore: ["docs/**"] }, ["docs/a.md"]), false, "all files ignored: the workflow does not run");
  assert.equal(filterRuns({ pathsIgnore: ["docs/**"] }, ["docs/a.md", "src/a.py"]), true);
});

test("pull requests no test workflow ran on are counted only when every test workflow is filtered", () => {
  const filtered = { kind: "pr-tests", path: ".github/workflows/py.yml", url: "u", filtered: true, paths: ["backend/**"], pathsIgnore: null };
  const prs = read([pr(1, ["frontend/app.ts"]), pr(2, ["backend/x.py"]), pr(3, ["docs/guide.md"])]);
  const got = untestedByFilters(prs, [filtered]);
  assert.deepEqual(got.skipped.map((p) => p.number), [1], "a docs-only change needs no tests");
  assert.equal(untestedByFilters(prs, [filtered, { ...filtered, filtered: false, paths: null }]), null, "an unfiltered test workflow tests every pull request");
  const pushes = [{ sha: "abc", pr: null, ranTests: false }];
  const seen = untestedByFilters(read([pr(1, ["frontend/app.ts"], { headSha: "abc" }), pr(4, ["web/x.ts"], { headSha: "def" })]), [filtered], pushes);
  assert.deepEqual(seen.skipped.map((p) => [p.number, p.confirmed]), [[1, true], [4, false]], "confirmed only when its runs were read and none ran tests");
  const wf = "on:\n  pull_request:\n    paths: ['backend/**']\njobs:\n  t:\n    steps:\n      - run: pytest\n";
  assert.equal(groupChecks({ checked: true, hits: checkWorkflow("py.yml", wf) }).testers[0].filtered, true);
});

test("removed tests are definitions removed minus added, per merged pull request; a move counts nothing", () => {
  assert.deepEqual(definitionsIn("tests/test_a.py", "-def test_a():\n+def test_b():\n-    def test_inner(self):"), { removed: 2, added: 1 });
  assert.deepEqual(definitionsIn("src/a.test.ts", "-  it('works', () => {\n-  test.skip(`old`, () => {"), { removed: 2, added: 0 });
  const moved = pr(1, [{ path: "tests/test_a.py", patch: "-def test_x():", deletions: 1 }, { path: "tests/test_b.py", patch: "+def test_x():", deletions: 0 }]);
  const cut = pr(2, [{ path: "tests/test_c.py", patch: "-def test_y():\n-def test_z():", deletions: 2 }]);
  const unmerged = pr(3, [{ path: "tests/test_d.py", patch: "-def test_w():", deletions: 1 }], { merged: false });
  const big = pr(4, [{ path: "tests/test_e.py", patch: null, deletions: 900 }]);
  const r = removedTests(read([moved, cut, unmerged, big]));
  assert.equal(r.total, 2);
  assert.deepEqual(r.prs.map((p) => p.number), [2]);
  assert.equal(r.atLeast, true, "a diff GitHub did not return makes the count a floor");
  assert.equal(r.merged, 3);
});

test("selector exposure counts files the tool's docs say it does not follow, never lockfiles or docs", () => {
  const prs = read([pr(1, ["tests/fixtures/data.json"]), pr(2, ["uv.lock", "requirements.txt", "docs/a.yml"]), pr(3, ["src/app.py"])]);
  assert.deepEqual(selectorExposure(prs, "testmon").exposed.map((p) => p.number), [1]);
  assert.deepEqual(selectorExposure(read([pr(5, [".env.test"]), pr(6, ["src/a.ts"])]), "jest").exposed.map((p) => p.number), [5]);
  // A data file added with the tests that read it is not exposure: the selector runs the new tests.
  assert.deepEqual(selectorExposure(read([pr(7, [{ path: "tests/data/new.txt", status: "added", patch: null, deletions: 0 }, "tests/test_new.py"])]), "testmon").exposed, []);
});

test("skip markers are counted in a checkout's test files, dated, and conditional skips left out", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-checkup-skip-"));
  try {
    const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
    g("init", "-q");
    g("remote", "add", "origin", "https://github.com/acme/widgets.git");
    mkdirSync(join(dir, "tests"));
    writeFileSync(join(dir, "tests/test_a.py"), ["import pytest", "@pytest.mark.skip(reason='later')", "def test_a():", "    pass", "@pytest.mark.skipif(True, reason='x')", "def test_b():", "    pass", ""].join("\n"));
    writeFileSync(join(dir, "tests/b.test.ts"), "it.skip('one', () => {})\nxit('two', () => {})\nit('three', () => {})\n");
    writeFileSync(join(dir, "app.py"), "# @pytest.mark.skip in a comment outside tests\n");
    g("add", ".");
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=200717486+beaveriseinc@users.noreply.github.com", "commit", "-q", "-m", "x"], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: "2021-03-04T10:00:00Z", GIT_COMMITTER_DATE: "2021-03-04T10:00:00Z" } });
    // An SSH remote, written in two parts so the address guard does not read it as an email address.
    assert.equal(repoFromRemote("git" + "@github.com:acme/widgets.git"), "acme/widgets");
    const root = localCheckout("Acme/Widgets", dir);
    assert.ok(root, "a clone of the repository, matched without regard to case");
    assert.equal(localCheckout("acme/other", dir), null);
    const r = skipMarkers(root, "acme/widgets");
    assert.equal(r.total, 3);
    assert.deepEqual(r.byKind, { "@pytest.mark.skip": 1, ".skip(": 1, "xit / xdescribe": 1 });
    assert.equal(r.oldest.since, "2021-03-04");
    assert.equal(r.items[0].url, undefined, "a commit no remote branch holds is not linked");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Android native code is spotted from the file list", () => {
  assert.deepEqual(androidSignals(["android/app/build.gradle", "package.json", "ios/Podfile"]).map((x) => x.kind), ["React Native app"]);
  assert.deepEqual(androidSignals(["pubspec.yaml", "android/app/build.gradle.kts"]).map((x) => x.kind), ["Flutter app"]);
  assert.deepEqual(androidSignals(["app/src/main/cpp/CMakeLists.txt"]).map((x) => x.kind), ["native build"]);
  assert.deepEqual(androidSignals(["src/app.py", "README.md"]), []);
  // A Flutter example app in a JavaScript repository is neither a React Native app nor what the repository ships.
  assert.deepEqual(androidSignals(["package.json", "apps/web/ios/Podfile", "examples/auth/flutter-mfa/pubspec.yaml", "examples/auth/flutter-mfa/android/app/build.gradle"]), []);
  assert.deepEqual(androidSignals(["packages/tester/package.json", "packages/tester/ios/Podfile", "packages/tester/android/app/build.gradle.kts"]).map((x) => x.kind), ["React Native app"]);
  assert.deepEqual(androidSignals(["mobile/pubspec.yaml", "mobile/android/app/build.gradle", "package.json", "ios/Podfile"]).map((x) => x.kind), ["Flutter app"]);
});

test("the tests' findings lead with what no test run covered, and each links to its source", () => {
  const s = {
    repo: { name: "o/r", private: false },
    path: { tests: 0 },
    wait: { n: 0 },
    workflows: { checked: true, hits: [] },
    suite: {
      prs: { checked: true, read: 40, max: 100 },
      untested: { workflows: [{ path: ".github/workflows/py.yml", url: "u" }], read: 40, skipped: [{ number: 7, url: "https://github.com/o/r/pull/7", files: ["web/a.ts"], confirmed: true }] },
      selectors: [{ tool: "testmon", name: "pytest-testmon", read: 40, exposed: [{ number: 9, url: "https://github.com/o/r/pull/9", files: ["tests/data.json"] }], hit: { path: ".github/workflows/ci.yml", line: 12, url: "u2" } }],
      removed: { checked: true, merged: 30, total: 5, atLeast: false, prs: [{ number: 3, url: "https://github.com/o/r/pull/3", net: 4 }, { number: 4, url: "x", net: 1 }] },
      skips: { checked: true, total: 12, files: 4, byKind: { "@pytest.mark.skip": 12 }, oldest: { since: "2021-03-04", url: "https://github.com/o/r/blob/x/t.py#L3" } },
      android: { signals: [{ kind: "React Native app", path: "android/app/build.gradle" }], quote: "q", url: "https://developer.android.com/guide/practices/page-sizes" },
    },
  };
  const f = findings(s);
  assert.deepEqual(f.map((x) => x.key), ["untested", "selector", "removed", "skips", "play16k"]);
  assert.match(f[0].title, /^1 of the last 40 pull requests changed code and their CI ran no test$/);
  assert.match(f[3].title, /oldest since March 2021/);
  for (const x of f) assert.ok(x.url && !/[\u2013\u2014]/.test(`${x.title} ${x.detail}`));
});
