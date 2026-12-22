import assert from "node:assert/strict";
import test from "node:test";
import { gradeCheckup } from "../src/core/grade.mjs";
import { sameCommitFlakes } from "../src/core/metrics.mjs";
import { DOCS, checkWorkflow, groupChecks, outline, readWorkflowChecks, triggersOn } from "../src/core/workflows.mjs";
import { renderCard } from "../src/report/card.mjs";
import { renderMarkdown } from "../src/report/markdown.mjs";
import { shareText } from "../src/report/html.mjs";
import { OFFER } from "../src/config.mjs";

const CI = `name: ci
on:
  pull_request:
    paths: ["src/**"]
jobs:
  lint:
    runs-on: ubuntu-latest
    continue-on-error: true
    steps:
      - uses: actions/checkout@v4
      - run: ruff check .
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v6
      - uses: codecov/codecov-action@0565863a31f2c772f9f0395002a31e3f06189574 # v5.4.0
      - name: Run tests
        continue-on-error: true
        run: |
          uv sync
          uv run pytest -q || true
      - name: Lint again
        run: npm run lint || true
  flaky-allowed:
    continue-on-error: true
    runs-on: ubuntu-latest
    steps:
      - run: npx vitest run
  reusable:
    uses: someone/workflows/.github/workflows/test.yml@main
`;

test("outline places each step in its job, with its run lines", () => {
  const { jobs } = outline(CI);
  assert.deepEqual(jobs.map((j) => j.id), ["lint", "test", "flaky-allowed", "reusable"]);
  const test = jobs[1];
  assert.equal(test.steps.length, 5);
  assert.equal(test.steps[3].name, "Run tests");
  assert.deepEqual(test.steps[3].run.map((r) => r.text), ["uv sync", "uv run pytest -q || true"]);
  assert.equal(jobs[3].uses.ref, "someone/workflows/.github/workflows/test.yml@main");
});

test("workflow checks: only literal hits on test steps, each with its file and line", () => {
  const hits = checkWorkflow(".github/workflows/ci.yml", CI, { owner: "me" });
  const kinds = hits.map((h) => `${h.kind}:${h.line}`);
  // The lint job's continue-on-error runs no tests: not a hit. "npm run lint || true" is not a test command.
  assert.ok(!kinds.includes("continue-job:8"));
  assert.ok(kinds.includes("continue-step:19"), kinds.join(" "));
  assert.ok(kinds.includes("swallowed:22"), kinds.join(" "));
  assert.ok(!kinds.some((k) => k.startsWith("swallowed:24")));
  assert.ok(kinds.includes("continue-job:26"), kinds.join(" "));
  // actions/* is GitHub's own; a SHA pin passes; a tag pin and a reusable workflow on a branch do not.
  const pins = hits.filter((h) => h.kind === "unpinned").map((h) => `${h.action}@${h.ref}`);
  assert.deepEqual(pins, ["astral-sh/setup-uv@v6", "someone/workflows/.github/workflows/test.yml@main"]);
});

test("the repository's own actions are not third-party", () => {
  const hits = checkWorkflow("w.yml", "jobs:\n  a:\n    steps:\n      - uses: me/tool@v1\n", { owner: "me" });
  assert.equal(hits.length, 0);
});

test("pull_request_target that checks out the pull request's head is flagged; one that does not is not", () => {
  const bad = `on: pull_request_target
jobs:
  t:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - run: npm test
`;
  const ok = bad.replace(/        with:\n.*\n/, "");
  assert.ok(triggersOn(bad, "pull_request_target"));
  assert.ok(triggersOn("on:\n  pull_request_target:\n    types: [opened]\n", "pull_request_target"));
  assert.ok(triggersOn("on: [push, pull_request_target]\n", "pull_request_target"));
  assert.ok(!triggersOn("on: [push, pull_request]\n", "pull_request_target"));
  assert.deepEqual(checkWorkflow("w.yml", bad).filter((h) => h.kind === "pr-target-checkout").map((h) => h.line), [8]);
  assert.equal(checkWorkflow("w.yml", ok).filter((h) => h.kind === "pr-target-checkout").length, 0);
  // The same checkout on plain pull_request is fine.
  assert.equal(checkWorkflow("w.yml", bad.replace("pull_request_target", "pull_request")).filter((h) => h.kind === "pr-target-checkout").length, 0);
});

function fakeClient(files, { lock = false, fail = false } = {}) {
  return {
    async get(path) {
      if (fail) throw Object.assign(new Error("nope"), { status: 403 });
      if (path.includes("/branches/")) return { commit: { sha: "a".repeat(40) } };
      if (path.endsWith("/contents/.github/workflows")) {
        return [...Object.keys(files).map((name) => ({ type: "file", name, path: `.github/workflows/${name}` })), ...(lock ? [{ type: "file", name: "actions.lock", path: ".github/workflows/actions.lock" }] : [])];
      }
      const name = path.split("/").pop();
      return { content: Buffer.from(files[name]).toString("base64") };
    },
  };
}

test("reading the checks: links pinned to the commit read, the lockfile stands the pin check down, and a refusal is 'not checked'", async () => {
  const w = await readWorkflowChecks(fakeClient({ "ci.yml": CI }), "me/repo", "main");
  assert.equal(w.checked, true);
  assert.equal(w.files, 1);
  assert.ok(w.hits.every((h) => h.url.startsWith(`https://github.com/me/repo/blob/${"a".repeat(40)}/.github/workflows/ci.yml#L`)));
  assert.equal(groupChecks(w).unpinned.length, 2);
  const locked = await readWorkflowChecks(fakeClient({ "ci.yml": CI }, { lock: true }), "me/repo", "main");
  assert.equal(groupChecks(locked).unpinned.length, 0);
  assert.equal(groupChecks(locked).falseGreen.length, 3);
  const refused = await readWorkflowChecks(fakeClient({}, { fail: true }), "me/repo", "main");
  assert.deepEqual(refused, { checked: false, reason: "workflow files not readable with this login" });
});

const job = (name, attempt, conclusion, completed, extra = {}) => ({ id: `${name}-${attempt}`, name, run_attempt: attempt, conclusion, started_at: "2026-12-01T10:00:00Z", completed_at: completed, html_url: `https://github.com/o/r/actions/runs/1/job/${name}-${attempt}`, steps: [{ name: name === "test" ? "Run tests" : "Check labels" }], ...extra });

test("same commit, different answer: failed on one attempt, passed on a later one of the same run", () => {
  const runs = [
    { id: 1, name: "CI", head_sha: "abc", pull_requests: [{ number: 7 }], jobs: [job("test", 1, "failure", "2026-12-01T10:05:00Z"), job("lint", 1, "success", "2026-12-01T10:02:00Z"), job("test", 2, "success", "2026-12-01T10:35:00Z")] },
    // Failed twice: a real failure, not a flake.
    { id: 2, name: "CI", head_sha: "def", pull_requests: [{ number: 8 }], jobs: [job("test", 1, "failure", "2026-12-01T10:05:00Z"), job("test", 2, "failure", "2026-12-01T10:15:00Z")] },
    { id: 3, name: "CI", head_sha: "ghi", pull_requests: [], jobs: [job("test", 1, "success", "2026-12-01T10:05:00Z")] },
  ];
  const f = sameCommitFlakes(runs);
  assert.equal(f.jobs.length, 1);
  assert.equal(f.runs, 1);
  assert.equal(f.pullRequests, 1);
  assert.equal(f.jobs[0].pr, 7);
  assert.equal(f.jobs[0].attempt, 2);
  assert.match(f.jobs[0].failedUrl, /test-1$/);
  assert.match(f.jobs[0].passedUrl, /test-2$/);
  assert.equal(f.medianDelay, 30 * 60);
  assert.deepEqual(f.shas, ["abc"]);
  // A re-run job that runs no tests (a label gate) is not a flaky test.
  const gate = [{ id: 4, name: "Labels", head_sha: "jkl", pull_requests: [], jobs: [job("labels", 1, "failure", "2026-12-01T10:01:00Z"), job("labels", 2, "success", "2026-12-01T10:09:00Z")] }];
  assert.equal(sameCommitFlakes(gate).jobs.length, 0);
});

const base = (over = {}) => ({
  repo: { name: "o/r", private: false, url: "https://github.com/o/r" },
  wait: { n: 20, median: 4 * 60, p90: 9 * 60, failedTestPushes: 1, failedPushes: 2, basis: "pushes that ran tests", others: { n: 0 } },
  machineWait: { byLane: [{ lane: "Linux", n: 40, median: 3, p90: 20 }] },
  flaky: { jobs: [], runs: 0, pullRequests: 0, minutes: 0, medianDelay: null },
  testShare: 0.4,
  path: {},
  ...over,
});

test("the grade: 100 less each measured deduction, every one with its figure; not graded under 5 pushes", () => {
  assert.deepEqual(gradeCheckup(base()), { graded: true, letter: "A", score: 100, deductions: [], next: null, workflowsChecked: false, note: "The workflow files were not read, so their checks are not in this grade." });
  const slow = gradeCheckup(base({ wait: { ...base().wait, median: 12 * 60, p90: 40 * 60, failedTestPushes: 8 }, flaky: { jobs: [{}, {}, {}], runs: 3, pushes: 3 } }));
  assert.match(slow.deductions[2].why, /in 3 of 20 pushes measured/);
  assert.deepEqual(slow.deductions.map((d) => [d.area, d.points]), [["Wait", 10], ["Wait", 10], ["Flaky", 15], ["Failures", 10]]);
  assert.equal(slow.score, 55);
  assert.equal(slow.letter, "F");
  for (const d of slow.deductions) assert.match(d.why, /\d/);
  const w = { checked: true, lockfile: false, hits: [{ kind: "swallowed" }, { kind: "unpinned" }, { kind: "pr-target-checkout" }] };
  const unsafe = gradeCheckup(base({ workflows: w }));
  assert.deepEqual(unsafe.deductions.map((d) => d.points), [15, 15, 5]);
  assert.equal(unsafe.letter, "D");
  assert.equal(gradeCheckup(base({ wait: { ...base().wait, n: 4 } })).graded, false);
});

test("the card: the grade, the median, the repository, and no network fetch", () => {
  const s = base();
  s.grade = gradeCheckup(s);
  const svg = renderCard(s);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1200" height="630"/);
  assert.match(svg, />A</);
  assert.match(svg, /4m 00s/);
  assert.match(svg, /o\/r/);
  assert.doesNotMatch(svg, /(href|src)="https?:/);
  assert.doesNotMatch(svg, /[\u2013\u2014]/);
  assert.match(renderCard(s, { embedFonts: true }), /@font-face\{font-family:"Fraunces";src:url\(data:font\/woff2;base64,/);
});

test("the offer is printed with the site's conditions: private pushes for private repositories, guarantees on paid plans", () => {
  assert.match(OFFER.private, /250 verified pushes a month on private repositories/);
  assert.match(OFFER.public, /\$0 for good/);
  assert.match(OFFER.guarantees, /^On Team, Scale and Enterprise:/);
  assert.match(OFFER.guarantees, /enforce mode/);
});

test("the summary leads with the grade and ends on the offer, with no agent talk", () => {
  const s = {
    ...base(),
    window: { since: "2026-12-01T00:00:00Z", until: "2026-12-12T00:00:00Z", runsRead: 40 },
    wait: { ...base().wait, medianPush: { url: "https://x" }, p90Push: { url: "https://y" } },
    path: { before: 0, machine: 10, setup: 10, tests: 40, after: 0, nontest: 0, other: 0 },
    minutes: { billed: 100, byOs: {}, unpriced: {}, selfHosted: 0, dollars: null, testStepShare: 0.5 },
    reruns: { runs: 0, minutes: 0 },
    testStepsCounted: [{ name: "Run tests", n: 20 }],
    jobs: [],
    pushes: [],
    excluded: {},
  };
  const out = renderMarkdown(s);
  const blind = gradeCheckup({ ...s, wait: { ...s.wait, basis: "pushes, none with a step counted as a test" } });
  assert.equal(blind.graded, false, "no grade when no push ran a test step");
  assert.match(blind.reason, /--test-steps/);
  assert.equal(gradeCheckup({ ...s, testStepsCounted: [], wait: { ...s.wait, basis: "pushes that ran tests" } }).graded, true, "a slowest path with no test step is still graded");
  assert.match(out.split("\n")[2], /^\*\*Pipeline grade: A \(100\/100\)\.\*\*/);
  assert.match(out, /\$0 for good/);
  assert.doesNotMatch(out, /250 verified pushes/);
  assert.match(renderMarkdown({ ...s, repo: { ...s.repo, private: true } }), /250 verified pushes/);
  assert.doesNotMatch(out, /\b(agent|Claude|reply yes)\b/i);
  assert.equal(shareText({ ...s, repo: { ...s.repo, private: true } }, gradeCheckup(s)).startsWith("Our CI gets"), true, "a private repository is never named in a share post");
  assert.match(out.split("\n").at(-1), /^Questions about this checkup: the Akatheon Turbo Discord, https:\/\/discord\.gg\//);
});

test("a continue-on-error test step whose result a later step reads is not counted (retry and report)", () => {
  const retry = `on: pull_request
jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - name: Run E2E tests
        id: first
        continue-on-error: true
        run: npx playwright test
      - name: Retry
        if: steps.first.outcome == 'failure'
        run: npx playwright test --last-failed
`;
  assert.equal(checkWorkflow("w.yml", retry).filter((h) => h.kind === "continue-step").length, 0);
  const report = retry.replace("if: steps.first.outcome == 'failure'", "env:\n          ALL: ${{ toJSON(steps) }}");
  assert.equal(checkWorkflow("w.yml", report).filter((h) => h.kind === "continue-step").length, 0);
  const unread = retry.replace(/      - name: Retry[\s\S]*$/, "");
  assert.equal(checkWorkflow("w.yml", unread).filter((h) => h.kind === "continue-step").length, 1);
});

test("false green is about pull-request gates and commands that run tests", () => {
  const bot = CI.replace("on:\n  pull_request:\n    paths: [\"src/**\"]", "on:\n  schedule:\n    - cron: '0 0 * * *'");
  assert.equal(checkWorkflow("w.yml", bot).filter((h) => h.kind !== "unpinned").length, 0);
  const listing = "on: pull_request\njobs:\n  t:\n    steps:\n      - run: pnpm exec vitest list > /dev/null 2>&1 || true\n      - run: pytest --collect-only -q || true\n";
  assert.equal(checkWorkflow("w.yml", listing).length, 0);
  const queue = "on:\n  merge_group:\njobs:\n  t:\n    steps:\n      - run: go test ./... || true\n";
  assert.equal(checkWorkflow("w.yml", queue).filter((h) => h.kind === "swallowed").length, 1);
});

test("the report draws the grade, the flaky rows and every workflow hit, each linked, with GitHub's words", async () => {
  const { renderHtml } = await import("../src/report/html.mjs");
  const sha = "b".repeat(40);
  const hit = (kind, line, text, extra = {}) => ({ kind, path: `.github/workflows/ci.yml`, line, text, url: `https://github.com/o/r/blob/${sha}/.github/workflows/ci.yml#L${line}`, ...extra });
  const s = {
    ...base(),
    window: { since: "2026-12-01T00:00:00Z", until: "2026-12-12T00:00:00Z", runsRead: 40, maxRuns: 300 },
    wait: { ...base().wait, medianPush: { url: "https://x" }, p90Push: { url: "https://y" } },
    path: { before: 0, machine: 10, setup: 10, tests: 40, after: 0, nontest: 0, other: 0 },
    minutes: { billed: 100, byOs: {}, unpriced: {}, selfHosted: 0, dollars: null, testStepShare: 0.5 },
    reruns: { runs: 1, minutes: 9 },
    flaky: { jobs: [{ workflow: "CI", job: "test", sha: "abcdef1234", pr: 7, failedUrl: "https://f", passedUrl: "https://p", attempt: 2 }], runs: 1, pushes: 1, shas: ["abcdef1234"], pullRequests: 1, minutes: 9, medianDelay: 300 },
    testStepsCounted: [{ name: "Run tests", n: 20 }],
    jobs: [],
    pushes: [],
    excluded: {},
    definitions: {},
    workflows: { checked: true, sha, files: 60, total: 64, lockfile: false, hits: [hit("continue-step", 12, "continue-on-error: true"), hit("pr-target-checkout", 30, "ref: ${{ github.head_ref }}"), hit("unpinned", 40, "uses: someone/thing@v2 # a comment with https://example.com", { action: "someone/thing", ref: "v2" })] },
  };
  s.grade = gradeCheckup(s);
  const html = renderHtml(s, { cardFile: "/tmp/x.card.png" });
  assert.match(html, /aria-label="Pipeline grade [A-F], \d+ out of 100"/);
  assert.match(html, /id="grade"[\s\S]*Score[\s\S]*\/100/);
  assert.match(html, /<a href="https:\/\/f">red<\/a>[\s\S]*<a href="https:\/\/p">green, attempt 2<\/a>/);
  assert.match(html, /The first 60 of 64 workflow files/);
  assert.match(html, new RegExp(`href="https://github.com/o/r/blob/${sha}/.github/workflows/ci.yml#L12"`));
  assert.match(html, /chip bad">Passes when tests fail/);
  assert.match(html, /chip bad">Checks out pull request code/);
  assert.match(html, /chip held">Pinned to a tag/);
  assert.match(html, /<a href="https:\/\/discord\.gg\/[A-Za-z0-9-]+">Ask in Discord<\/a>/);
  assert.ok(html.indexOf('id="found"') < html.indexOf('id="turbo"'), "what to fix comes before the offer");
  assert.ok(html.indexOf('id="share"') < html.indexOf('id="evidence"'), "the share card comes before the evidence");
  assert.match(html, /href="https:\/\/x\.com\/intent\/post\?text=o%2Fr(&#39;|')s%20CI%20gets%20an?%20[A-F]%20/);
  assert.doesNotMatch(html, /a comment with https:\/\/example.com/, "a trailing comment is not printed");
  for (const quote of [DOCS.continueStep.quote, DOCS.prTarget.quote, DOCS.pinning.quote]) assert.ok(html.includes(quote.replace(/"/g, "&quot;")) || html.includes(quote), quote);
  assert.match(html, /<code>x\.card\.png<\/code>/);
  assert.doesNotMatch(html, /[\u2013\u2014]/);
  assert.match(s.grade.note, /first 60 of 64/);
});

test("with no push measured, what the workflow files allow is still reported", async () => {
  const { findings } = await import("../src/report/findings.mjs");
  const s = { ...base(), wait: { ...base().wait, n: 0 }, path: {}, reruns: { runs: 0, minutes: 0 }, workflows: { checked: true, sha: "c".repeat(40), files: 3, total: 3, lockfile: false, hits: [{ kind: "unpinned", action: "a/b", ref: "v1", path: "w.yml", line: 3, text: "uses: a/b@v1", url: "https://u" }] } };
  assert.deepEqual(findings(s).map((f) => f.key), ["unpinned"]);
});

test("a dropped connection or a 503 is tried again; a 404 is not", async () => {
  const { createClient } = await import("../src/core/github.mjs");
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("fetch failed");
    if (calls === 2) return new Response("busy", { status: 503 });
    return new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const gh = createClient({ fetchImpl: flaky, retryDelay: 1 });
  assert.deepEqual(await gh.get("/x"), { ok: 1 });
  assert.equal(calls, 3);
  let missing = 0;
  const gone = createClient({ fetchImpl: async () => (missing++, new Response("{}", { status: 404 })), retryDelay: 1 });
  await assert.rejects(gone.get("/y"), /Not found/);
  assert.equal(missing, 1);
});
