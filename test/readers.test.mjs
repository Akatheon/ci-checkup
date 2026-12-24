import assert from "node:assert/strict";
import test from "node:test";
import { commandsIn, swallowedBy } from "../src/core/shell.mjs";
import { isTestName, runsTests } from "../src/core/testcommands.mjs";
import { neverRunsOn } from "../src/core/workflowfile.mjs";
import { YamlError, childOf, entryOf, parseYaml, textOf, textsOf } from "../src/core/yaml.mjs";

const plain = (n) => (n === null ? null : n.kind === "map" ? Object.fromEntries(n.entries.map((e) => [e.key, plain(e.value)])) : n.kind === "list" ? n.items.map(plain) : n.value);
const read = (text) => plain(parseYaml(text));

test("yaml: a list in its key's own column, an indented one and a flow one read the same", () => {
  const want = { on: { pull_request: { paths: ["src/**", "a b"] } }, next: "x" };
  assert.deepEqual(read('on:\n  pull_request:\n    paths:\n    - "src/**"\n    - a b # why\nnext: x\n'), want);
  assert.deepEqual(read("on:\n  pull_request:\n    paths:\n      - 'src/**'\n\n      # why\n      - a b\nnext: x\n"), want);
  assert.deepEqual(read('on: { pull_request: { paths: ["src/**",\n  a b, ] } }\nnext: x\n'), want);
});

test("yaml: block text keeps its lines and folded text joins them, each line with its place", () => {
  const root = parseYaml("a:\n  - run: |\n      one\n        two # not a comment\n\n      three\n  - run: >-\n      four\n      five\nb: 1\n");
  const [first, second] = childOf(root, "a").items;
  assert.equal(textOf(childOf(first, "run")), "one\n  two # not a comment\n\nthree");
  assert.deepEqual(childOf(first, "run").lines.filter((l) => l.text).map((l) => l.line), [2, 3, 5]);
  assert.equal(textOf(childOf(second, "run")), "four five");
  assert.equal(entryOf(root, "b").line, 9);
});

test("yaml: anchors, quotes, comments, expressions and text over several lines", () => {
  assert.deepEqual(read("a: &p\n  - x\n  - y\nb: *p\n"), { a: ["x", "y"], b: ["x", "y"] });
  assert.deepEqual(read("a: \"it's # one\"\nb: 'it''s'\nc: x#y # z\nd: ${{ a || 'b: c' }}:${{ d }}\n\"on\": push\n"), { a: "it's # one", b: "it's", c: "x#y", d: "${{ a || 'b: c' }}:${{ d }}", on: "push" });
  assert.deepEqual(read("a:\n  one\n  two\nb: \"three\n  four\"\nc:\nd: https://x.y/z\n"), { a: "one two", b: "three four", c: "", d: "https://x.y/z" });
  assert.deepEqual(textsOf(childOf(parseYaml("types: labeled\n"), "types")), ["labeled"]);
});

test("yaml: what it cannot read is refused with a line, never guessed at", () => {
  for (const [text, line] of [["a: *gone\n", 1], ["a:\n  b: 1\n    c: 2\n", 3], ["a: [1, 2\n", 1], ["a: 'x\n", 1], ["a:\n\t- b\n", 2], ["a: b: c\n", 1]]) {
    assert.throws(() => parseYaml(text), (e) => e instanceof YamlError && e.message.includes(`line ${line}`), JSON.stringify(text));
  }
});

const commands = (text, options) => commandsIn(text.split("\n").map((t, line) => ({ line, text: t })), options);
const swallowed = (text, options) => {
  const all = commands(text, options);
  return all.filter((c) => swallowedBy(c, all)).map((c) => c.words[0]);
};

test("shell: commands end where the shell ends them, and a failure is dropped only for its own command", () => {
  assert.deepEqual(commands('cd a && pytest -q "x; y" # note; z\n# rm\nmake \\\n  test | tee "$(date).log"; ls').map((c) => c.words[0]), ["cd", "pytest", "make", "date", "tee", "ls"]);
  assert.deepEqual(swallowed("pytest || true"), ["pytest"]);
  assert.deepEqual(swallowed("pytest \\\n  -q ||\n  :"), ["pytest"]);
  assert.deepEqual(swallowed("pytest | tee log || exit 0"), ["pytest", "tee"]);
  assert.deepEqual(swallowed("rm -f x || true\npytest"), ["rm"]);
  assert.deepEqual(swallowed("rm -f x || true; pytest"), ["rm"]);
  assert.deepEqual(swallowed("pytest || code=$?"), []);
  assert.deepEqual(swallowed("pytest ${{ inputs.a || true }}"), []);
  assert.deepEqual(swallowed("pytest\n|| true", { folded: true }), ["pytest"]);
  assert.deepEqual(commands("cat <<'EOF' > x\npytest || true\nEOF\nls").map((c) => c.words[0]), ["cat", "ls"]);
});

test("test commands: runners, tasks, build tools, mobile, package managers and scripts named for tests", () => {
  for (const yes of [
    "pytest -q", "uv run --with x python -m pytest", "poetry run pytest", "coverage run -m pytest", "python cognee/tests/test_library.py", "python3 -m unittest discover -s x", "python manage.py test",
    "npx vitest run", "npm test", "npm run test:unit", "npm --prefix web run test", "yarn workspace api test", "pnpm --filter @x/api test:e2e:v2", "pnpm --filter=web run test:e2e", "pnpm -r test", "node --test \"scripts/*.test.mjs\"", "node scripts/run-tests.js",
    "npx nx run-many -t lint,test --parallel=3", "turbo run test", "go test ./...", "cargo nextest run", "cargo miri test", "dotnet test", "dart test", "dart run test", "flutter test --coverage", "xargs -n 50 dart test", "swift test",
    "xcodebuild test -scheme App -destination 'platform=iOS Simulator'", "./gradlew :app:testStandardDebugUnitTest", "./gradlew connectedDebugAndroidTest", "mvn -B verify", "bundle exec fastlane test", "bundle exec fastlane ios runUnitTests",
    "make python-tests", "make test-unit", "just test", "mise run test:ios", "./run_tests android", "bash scripts/release.test.sh", "bash scripts/test.sh", "xvfb-run -a npm run test:e2e", "docker compose run --rm api pytest", "docker exec db bash -c 'cd /app && pytest'", "sudo -E env X=1 pytest", "terraform -chdir=x test", "CI=1 deno test",
  ]) assert.ok(runsTests(yes), `runs tests: ${yes}`);
  for (const no of [
    "echo 'pytest is not available'", "echo \"no version available\"", "pip install pytest", "npm ci", "npm install --save-dev jest", "uv sync --group test", "vitest list", "jest --listTests", "pytest --collect-only -q", "make x ARGS=--collect-only", "cargo test --no-run",
    "PYTEST_ARGS=-v", "./gradlew build -x test", "./gradlew assembleDebugAndroidTest", "mvn verify -DskipTests", "make build-test-suite-image", "make down-test-suite-containers", "fastlane buildTestHarnessRelease", "fastlane generateCoverageReport", "turbo run build:test", "pnpm typecheck:spec", "pnpm start:test", "pnpm test:e2e:install",
    "test -f x", "[ -f test.txt ]", "helm template test .", "cd tests/e2e", "docker run --name test_redis redis", "docker pull x/test", "npx playwright install --with-deps", "tox -e lint", "grep -q test out.txt", "python scripts/upload_test_results.py", "ruff check tests",
  ]) assert.ok(!runsTests(no), `does not run tests: ${no}`);
  assert.ok(isTestName("testStandardUnit") && isTestName("e2e") && isTestName("integration-tests"));
  assert.ok(!isTestName("latest") && !isTestName("openapi-spec") && !isTestName("testdata"));
});

test("a condition that asks for another event keeps a job off pull requests", () => {
  for (const yes of ["github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'", "${{ github.ref == 'refs/heads/main' }}", "startsWith(github.ref, 'refs/tags/') && success()"]) assert.ok(neverRunsOn(yes).pr, yes);
  for (const no of [null, "always()", "github.event_name == 'pull_request'", "github.event_name == 'push' || github.event_name == 'pull_request'", "github.ref == 'refs/heads/main' || contains(github.event.pull_request.labels.*.name, 'x')", "!(github.event_name == 'push')", "github.event_name != 'push'"]) assert.deepEqual(neverRunsOn(no), { pull: false, pr: false, target: false }, String(no));
  // pull_request_target runs on a branch, so a branch condition does not keep a job off it.
  assert.equal(neverRunsOn("github.ref == 'refs/heads/main'").target, false);
  assert.equal(neverRunsOn("github.event_name == 'schedule'").target, true);
  // "Not on a pull request" still leaves the merge queue and pull_request_target.
  assert.deepEqual(neverRunsOn("github.event_name != 'pull_request' && success()"), { pull: true, pr: false, target: false });
  assert.deepEqual(neverRunsOn("github.event_name != 'pull_request_target'"), { pull: false, pr: false, target: true });
  assert.equal(neverRunsOn("github.event_name != 'pull_request' || inputs.force").pull, false);
  for (const yes of ["github.ref_name == 'main'", "github.ref_type == 'tag'"]) assert.deepEqual(neverRunsOn(yes), { pull: true, pr: true, target: false }, yes);
});
