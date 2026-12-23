import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { checkWorkspace } from "../core/workspace.mjs";
import { renderCard } from "../report/card.mjs";
import { findings } from "../report/findings.mjs";
import { measureRepository } from "../report/generate.mjs";
import { renderHtml } from "../report/html.mjs";
import { renderMarkdown } from "../report/markdown.mjs";
import { renderWorkspaceMarkdown, workspaceFindings } from "../report/workspace.mjs";

/**
 * The checkup as a GitHub Actions step: the grade in the job summary, the report in a folder the Action uploads. On a
 * pull request it reads the workflow files on disk and asks GitHub nothing. It comments on nothing and changes nothing.
 */

/** What to run for an event: the files alone on a pull request, the full checkup on a schedule, a dispatch or a push. */
export function modeFor(mode, eventName) {
  if (mode === "full" || mode === "workflows") return mode;
  return /^(pull_request|pull_request_target|merge_group)$/.test(eventName ?? "") ? "workflows" : "full";
}

export async function run(env = process.env, { measure = measureRepository } = {}) {
  const set = (key, value) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${key}=${String(value).replace(/\r?\n/g, " ")}\n`);
  const say = (md) => (env.GITHUB_STEP_SUMMARY ? appendFileSync(env.GITHUB_STEP_SUMMARY, `${md}\n`) : process.stdout.write(`${md}\n`));
  const strict = env.CHECKUP_STRICT === "true";

  if (modeFor(env.CHECKUP_MODE, env.GITHUB_EVENT_NAME) === "workflows") {
    const state = await checkWorkspace(env.GITHUB_WORKSPACE || process.cwd());
    const found = workspaceFindings(state);
    say(renderWorkspaceMarkdown(state));
    set("findings", found.length);
    for (const f of found) for (const p of f.places.slice(0, 10)) process.stdout.write(`::${f.severity} file=${p.path},line=${p.line}::${f.title.replace(/[\r\n]/g, " ")}\n`);
    return strict && found.some((f) => f.severity === "error") ? 1 : 0;
  }

  const { summary } = await measure(env.CHECKUP_REPOSITORY, { days: 30, maxRuns: Number(env.CHECKUP_RUNS) || 300, checks: true, prs: 100, cwd: env.GITHUB_WORKSPACE || process.cwd() });
  const folder = join(env.RUNNER_TEMP || tmpdir(), "ci-checkup");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "card.svg"), renderCard(summary, { embedFonts: true }));
  writeFileSync(join(folder, "report.html"), renderHtml(summary, { cardFile: "card.svg" }));
  say(renderMarkdown(summary, { medium: "action" }));
  const { grade } = summary;
  set("grade", grade.graded ? grade.letter : "");
  set("score", grade.graded ? grade.score : "");
  set("findings", findings(summary).length);
  set("report", folder);
  return strict && findings(summary).some((f) => ["falsegreen", "piped", "prtarget"].includes(f.key)) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().then(
    (code) => (process.exitCode = code),
    (error) => {
      process.stdout.write(`::error title=CI checkup::${error.message.replace(/\r?\n/g, " ")}\n`);
      process.exitCode = 1;
    },
  );
}
