import { SELECTORS, groupChecks } from "../core/workflows.mjs";
import { FIX_KEYS, withFix } from "./fixes.mjs";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * What the workflow files on disk allow, as a short list: each kind with its places and what to do. `severity` is
 * `error` for a check that lies or a workflow that runs untrusted code with secrets, `warning` for the rest.
 */
export function workspaceFindings({ workflows }) {
  const c = groupChecks(workflows);
  const out = [];
  const add = (key, severity, title, hits) => out.push({ key, severity, title, places: hits.map((h) => ({ path: h.path, line: h.line, text: h.text })) });
  if (c.falseGreen.length) add("falsegreen", "error", `${plural(c.falseGreen.length, "place reports", "places report")} success even when the tests fail`, c.falseGreen);
  if (c.piped.length) add("piped", "error", `${plural(c.piped.length, "test step takes", "test steps take")} the result of a pipe, so a failing test passes`, c.piped);
  if (c.prTarget.length) add("prtarget", "error", "A pull_request_target workflow checks out the pull request's own code", c.prTarget);
  if (c.unpinned.length) add("unpinned", "warning", `${plural(new Set(c.unpinned.map((h) => h.action)).size, "third-party action is", "third-party actions are")} pinned to a tag, not a commit`, c.unpinned);
  if (c.noCancel.length) add("superseded", "warning", `A newer push does not stop the older run in ${plural(c.noCancel.length, "workflow", "workflows")} that ${c.noCancel.length === 1 ? "tests" : "test"} pull requests`, c.noCancel);
  if (c.selectors.length) add("selector", "warning", `Tests are picked by ${[...new Set(c.selectors.map((h) => SELECTORS[h.tool].name))].join(", ")}`, c.selectors);
  const unread = workflows.unread ?? [];
  if (unread.length) {
    out.push({
      key: "unread",
      severity: "warning",
      title: `${plural(unread.length, "file", "files")} could not be read, so nothing is known about ${unread.length === 1 ? "it" : "them"}`,
      places: unread.map((u) => ({ path: u.path, line: u.line, text: u.reason })),
      fix: { do: "Check the YAML at that line. If GitHub runs the file as it is, tell us: ci-checkup should read it." },
    });
  }
  // The same fixes as the full report's, written from what is on disk.
  const summary = { workflows, suite: { selectors: c.selectors.map((hit) => ({ tool: hit.tool, hit })) } };
  return out.map((f) => (FIX_KEYS.includes(f.key) ? withFix(f, summary) : f));
}

/** Said when no test was seen: the checks about tests had nothing to go by, which is not the same as clean. */
export const NO_TESTS_SEEN = "No test command was recognised in the workflows that run on pull requests, so hidden failures and cancelled runs were not checked.";

/**
 * What the workflow checks looked at and found nothing wrong with, one phrase each, and what they could not look at, in
 * sentences. A phrase is there only when there was something to check: a repository with no pull_request_target
 * workflow is not praised for it, and one whose tests were not seen is told so.
 */
export function workflowAllClear(w) {
  const c = groupChecks(w);
  const { tests, prTarget, pins, pushes, stopped } = w.seen ?? {};
  const clear = [
    tests && !c.falseGreen.length && !c.piped.length ? "no test failure is hidden" : null,
    prTarget && !c.prTarget.length ? "no pull_request_target workflow checks out pull request code" : null,
    pins && !c.unpinned.length ? (w.lockfile ? "third-party actions are recorded in the lockfile" : "every third-party action is pinned to a commit") : null,
    pushes && stopped === pushes ? "a newer push stops the older run" : null,
  ].filter(Boolean);
  const notes = [
    w.testsSeen === false ? NO_TESTS_SEEN : null,
    ...(w.otherCi ?? []).map((name) => `This repository also has ${name} configuration, which ci-checkup does not read.`),
  ].filter(Boolean);
  return { clear, notes };
}
const listed = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
export const allClearSentence = (clear) => (clear.length ? `Nothing found in what was checked: ${listed(clear)}.` : "Nothing found, and there was little to check.");

/** The test failures left out because the file itself says they do not block, so a reader can check that they should not. */
export const byDesignLine = (hits) =>
  `Not counted, because the file says ${hits.length === 1 ? "it is" : "they are"} not meant to block: ${hits.slice(0, 6).map((h) => `\`${h.path}:${h.line}\``).join(", ")}${hits.length > 6 ? ` and ${hits.length - 6} more` : ""}.`;

export function renderWorkspaceMarkdown(state) {
  const w = state.workflows;
  if (!w.checked) return `Workflow files: not checked (${w.reason}).`;
  const found = workspaceFindings(state);
  const { clear, notes } = workflowAllClear(w);
  const lines = [`## Workflow check: ${state.fullName ?? state.root}`, ""];
  lines.push(`${plural(w.files, "workflow file", "workflow files")} read on disk, uncommitted changes included. Offline.`, "");
  if (!found.length) {
    lines.push(allClearSentence(clear));
  }
  if (notes.length) lines.push(...(found.length ? [] : [""]), ...notes, ...(found.length ? [""] : []));
  const byDesign = groupChecks(w).byDesign;
  for (const f of found) {
    lines.push(`- **${f.title}** (${f.severity})`);
    for (const p of f.places.slice(0, 6)) lines.push(`  - \`${p.path}:${p.line}\` ${p.text ? `\`${String(p.text).replace(/`/g, "'")}\`` : ""}`.trimEnd());
    if (f.places.length > 6) lines.push(`  - and ${f.places.length - 6} more (\`--json\` lists them all)`);
    if (f.fix) lines.push(`  - Fix: ${f.fix.do}`);
  }
  if (byDesign.length) lines.push("", byDesignLine(byDesign));
  lines.push("", "How long pull requests wait, which tests flake and an A to F grade: `npx ci-checkup`");
  return lines.join("\n");
}
