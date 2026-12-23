import assert from "node:assert/strict";
import { test } from "node:test";
import { findings } from "../src/report/findings.mjs";
import { SETUP_PROMPT, nextStep, startLink } from "../src/config.mjs";
import { renderHtml } from "../src/report/html.mjs";

// A summary shaped like `summarize`'s output, for wording only. No figure here is a measurement.
function summary(overrides = {}) {
  return {
    repo: { name: "o/r", private: false, url: "https://github.com/o/r" },
    window: { since: "2026-12-01T00:00:00Z", until: "2026-12-12T00:00:00Z", runsRead: 40, maxRuns: 300 },
    pushes: [],
    excluded: {},
    wait: { n: 20, basis: "pushes that ran tests", others: { n: 0, median: null }, median: 300, p90: 900, medianPush: { url: "https://x/1" }, p90Push: { url: "https://x/2" }, failedPushes: 5, failedTestPushes: 3 },
    path: { before: 0, machine: 100, setup: 100, tests: 400, after: 0, nontest: 400, other: 0 },
    testShare: 0.4,
    testStepsCounted: [{ name: "Run tests", n: 20 }],
    testPattern: "default",
    jobs: [],
    machineWait: { median: 3, p90: 200, n: 100, byLane: [{ lane: "macOS", n: 10, median: 20, p90: 400 }, { lane: "Linux", n: 90, median: 3, p90: 30 }] },
    minutes: { billed: 1000, byOs: { Linux: 900, macOS: 100 }, unpriced: {}, selfHosted: 0, dollars: null, testStepShare: 0.5 },
    reruns: { runs: 2, minutes: 30 },
    definitions: { a: "Definition." },
    ...overrides,
  };
}

test("findings come from measured figures, each with a link, and only past their floors", () => {
  const keys = findings(summary()).map((f) => f.key);
  assert.deepEqual(keys, ["failures", "tail", "tests", "machines", "nontest", "macos", "reruns"]);
  for (const f of findings(summary())) assert.ok(f.url && f.title && f.detail);
  const quiet = summary({ testShare: 0.05, wait: { ...summary().wait, failedPushes: 1, failedTestPushes: 1 }, reruns: { runs: 0, minutes: 0 }, machineWait: { median: 2, p90: 10, n: 9, byLane: [{ lane: "Linux", n: 9, median: 2, p90: 10 }] }, path: { ...summary().path, nontest: 0 }, minutes: { ...summary().minutes, byOs: { Linux: 1000 } } });
  assert.deepEqual(findings(quiet).map((f) => f.key), ["tail"]);
  assert.equal(findings(summary({ wait: { ...summary().wait, n: 0 } })).length, 0);
});

test("no finding forecasts a saving", () => {
  for (const f of findings(summary())) assert.doesNotMatch(`${f.title} ${f.detail}`, /\b(save|saving|faster by|would (cut|drop)|could)\b/i);
});

test("the button goes to the start page, tagged by visibility, with no repository name", () => {
  const url = new URL(startLink(true, "report", "offer"));
  assert.equal(url.origin + url.pathname, "https://turbo.akatheon.com/start");
  assert.equal(url.searchParams.get("utm_source"), "ci-checkup");
  assert.equal(url.searchParams.get("utm_content"), "private");
  assert.equal(new URL(startLink(false, "report")).searchParams.get("utm_content"), "public");
  assert.match(url.searchParams.get("utm_term"), /^offer-\d+\.\d+\.\d+$/);
  const html = renderHtml(summary());
  for (const [, address] of html.matchAll(/href="(https:\/\/turbo\.akatheon\.com[^"]*)"/g)) assert.ok(/\/(terms|pricing)$/.test(address) || address.includes("utm_source=ci-checkup"), `${address} is not tagged`);
  assert.ok(html.includes('data-copy="setup-prompt"') && html.includes(SETUP_PROMPT.split("\n")[2]), "the set-up prompt is in the report itself");
  assert.doesNotMatch(nextStep(true), /https?:/);
  assert.match(nextStep(true, { medium: "agent" }), /utm_medium=agent/);
  assert.ok(!/utm_[a-z]+=[^"&]*o%2Fr|o\/r&/.test(html), "the repository's name never goes into the link");
});

test("the report loads nothing from the network and shows at most ten pushes before 'show all'", () => {
  const pushes = Array.from({ length: 14 }, (_, i) => ({ sha: `abc${i}def`, pr: i, startedAt: "2026-12-02T00:00:00Z", wait: 60 * i, failed: false, ranTests: true, path: { tests: 30 }, chain: [{ name: "test", url: "https://x" }], url: "https://x" }));
  const html = renderHtml(summary({ pushes }));
  assert.doesNotMatch(html, /<(link|img)\b|<script[^>]*\ssrc/i);
  assert.doesNotMatch(html.match(/<script>[\s\S]*<\/script>/)[0], /fetch\(|XMLHttpRequest|sendBeacon|https?:/, "the one inline script talks to nobody");
  assert.doesNotMatch(html, /url\(\s*['"]?https?:/i);
  assert.match(html, /Show all 14 pushes/);
  assert.equal((html.match(/<tr><td class="nowrap">/g) ?? []).length, 24); // ten slowest, then all fourteen inside "show all"
});

test("the report wears Turbo's look offline: its three faces embedded, the pipe drawing in both layouts", () => {
  const html = renderHtml(summary());
  for (const family of ["Fraunces", "Geist", "Geist Mono"]) assert.match(html, new RegExp(`font-family:"${family}";src:url\\(data:font/woff2;base64,[A-Za-z0-9+/]{1000,}`));
  assert.match(html, /<div class="fig-wide"><svg[^>]*viewBox="0 0 1920 1040"/);
  assert.match(html, /<div class="fig-tall"><svg[^>]*viewBox="0 0 1080 1520"/);
  assert.match(html, /--paper:#f5f1e8/);
  assert.doesNotMatch(html, /[\u2013\u2014]/);
  // The drawing prints no repository or job name, only measured figures and fixed labels.
  const figure = html.slice(html.indexOf('<figure class="fig">'), html.indexOf("</figure>"));
  assert.ok(!figure.includes("o/r"));
});

test("a report with no slowest path to draw leaves the drawing and the bar out", () => {
  const html = renderHtml(summary({ path: { before: 0, machine: 0, setup: 0, tests: 0, after: 0, nontest: 0, other: 0 } }));
  assert.doesNotMatch(html, /<figure class="fig">/);
  assert.doesNotMatch(html, /id="wait"/);
});

test("the JSON carries every finding in order, each with its fix and prompt, and one prompt for all", async () => {
  const { checkupJson } = await import("../src/report/json.mjs");
  const { gradeCheckup } = await import("../src/core/grade.mjs");
  const s = summary();
  s.grade = gradeCheckup(s);
  const out = JSON.parse(JSON.stringify(checkupJson(s)));
  assert.deepEqual(out.findings.map((f) => f.id), findings(s).map((f) => f.key));
  for (const f of out.findings) assert.ok(f.fix && f.fixPrompt);
  assert.ok(out.fixAllPrompt.length > 200);
  assert.equal(out.wait.median, 300);
});
