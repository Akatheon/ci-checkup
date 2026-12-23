import { KIT, OFFER, STACKS, nextStep } from "../config.mjs";
import { day, dollars, duration, integer, percent } from "../core/format.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { closingLine } from "../core/metrics.mjs";
import { groupChecks } from "../core/workflows.mjs";
import { compareDetail, compareLine, measuredOn } from "./compare.mjs";
import { findings } from "./findings.mjs";
import { SEGMENTS } from "./html.mjs";
import { byDesignLine, workflowAllClear } from "./workspace.mjs";

/** The report in a few lines, for a terminal, an agent's answer or a job summary (`medium`, for the link's tag). */
export function renderMarkdown(summary, { medium = "summary" } = {}) {
  const s = summary;
  const total = Object.values(s.path).reduce((a, b) => a + b, 0);
  const lines = [];
  const grade = s.grade ?? gradeCheckup(s);
  lines.push(`## CI checkup: ${s.repo.name}`);
  lines.push("");
  lines.push(grade.graded ? `**Pipeline grade: ${grade.letter} (${grade.score}/100).**${grade.deductions.length ? " Points lost: " + grade.deductions.map((d) => `${d.why} (-${d.points})`).join("; ") + "." : ""}${grade.note ? ` ${grade.note}` : ""}` : `**${grade.reason}**`);
  lines.push("");
  lines.push(`${s.wait.n} ${s.wait.basis}${s.wait.others.n ? ` (and ${s.wait.others.n} that ran none, median ${duration(s.wait.others.median)})` : ""}, from ${s.window.runsRead} pull-request runs, ${day(s.window.since)} to ${day(s.window.until)}. Read-only, measured.`);
  lines.push("");
  if (grade.next) {
    lines.push(`To reach ${grade.next.letter}: clear ${grade.next.clear.map((d) => `"${d.why}" (+${d.points})`).join(" and ")}.`);
    lines.push("");
  }
  if (s.noLogin) {
    lines.push(`${s.tokenRefused ? "GitHub refused your token (401)" : "No GitHub login was found"}, so this is a quick look at ${s.window.runsRead} runs. For the full checkup: \`gh auth login\` (or set GH_TOKEN), then run it again.`);
    lines.push("");
  }
  lines.push("| | |");
  lines.push("|---|---|");
  lines.push(`| Median pull-request wait | ${s.wait.medianPush ? `[${duration(s.wait.median)}](${s.wait.medianPush.url})` : "n/a"} |`);
  lines.push(`| Slowest 10% waited at least | ${s.wait.p90Push ? `[${duration(s.wait.p90)}](${s.wait.p90Push.url})` : "n/a"} |`);
  if (s.wait.total) lines.push(`| Total wait, every push added up | ${duration(s.wait.total)} |`);
  if (s.compare) lines.push(`| Against public projects | ${compareLine(s.compare)} (${measuredOn(s.compare)}). ${compareDetail(s.compare, s.wait.median)} |`);
  lines.push(`| Test steps, share of the wait | ${percent(s.testShare)} |`);
  lines.push(
    s.repo.private
      ? `| Runner minutes (GitHub list price) | ${integer(s.minutes.billed)} (${dollars(s.minutes.dollars)}) |`
      : `| Runner minutes | ${integer(s.minutes.billed)} |`,
  );
  lines.push(`| Failed pushes (first attempt) | ${s.wait.failedTestPushes ?? 0} of ${s.wait.n} in a test job, ${s.wait.failedPushes} in any check |`);
  lines.push(`| Re-runs | ${s.reruns.runs} ${s.reruns.runs === 1 ? "run" : "runs"}, ${integer(s.reruns.minutes)} minutes after the first attempt |`);
  const lane = s.machineWait.byLane?.[0];
  if (lane) lines.push(`| Waiting for a machine | half of jobs within ${duration(s.machineWait.median)}; slowest 10% ${duration(s.machineWait.p90)} or more; slowest lane ${lane.lane} (${duration(lane.p90)}) |`);
  lines.push("");
  if (total > 0) {
    lines.push("The slowest path, added up: " + SEGMENTS.filter((g) => s.path[g.key] > 0).map((g) => `${g.label.toLowerCase()} ${percent(s.path[g.key] / total)}`).join(", ") + ".");
    lines.push("");
  }
  const found = findings(s);
  if (found.length) {
    lines.push("What the checkup found, worst first:");
    for (const f of found.slice(0, 8)) {
      lines.push(`- **${f.title}.** ${f.detail}${/^https?:/.test(f.url) ? ` [${f.link}](${f.url})` : ""}`);
      if (f.fix) lines.push(`  - Fix: ${f.fix.do}`);
    }
    lines.push("");
  }
  if (s.workflows && !s.workflows.checked) {
    lines.push(`Workflow files: not checked (${s.workflows.reason}).`);
    lines.push("");
  } else if (s.workflows?.checked && s.workflows.total > s.workflows.files) {
    lines.push(`Workflow files: the first ${s.workflows.files} of ${s.workflows.total} were read.`);
    lines.push("");
  }
  if (s.workflows?.unread?.length) {
    lines.push(`Workflow files that could not be read, so nothing is known about them: ${s.workflows.unread.map((u) => `\`${u.path}:${u.line}\``).join(", ")}.`);
    lines.push("");
  }
  if (s.workflows?.checked) for (const note of workflowAllClear(s.workflows).notes) lines.push(note, "");
  const byDesign = groupChecks(s.workflows).byDesign;
  if (byDesign.length) lines.push(byDesignLine(byDesign), "");
  if (s.suite) {
    const t = s.suite;
    const read = t.prs?.checked ? `the changed files of ${t.prs.read} pull requests` : `pull requests not read (${t.prs?.reason})`;
    const skips = t.skips?.checked ? `${t.skips.total} skip ${t.skips.total === 1 ? "marker" : "markers"} in this checkout` : "skipped tests counted only inside a clone";
    lines.push(`Tests: ${read}; ${skips}.`);
    lines.push("");
  }
  if (s.testStepsCounted.length) {
    lines.push("Steps counted as tests: " + s.testStepsCounted.slice(0, 8).map((t) => `\`${t.name}\``).join(", ") + ".");
    lines.push("");
  }
  lines.push(`**${closingLine(s)}**`);
  lines.push("");
  lines.push(`Next: Akatheon Turbo in shadow mode, one line in your test job. ${nextStep(s.repo.private, { medium })}`);
  lines.push("");
  lines.push(`- ${s.repo.private ? OFFER.private : OFFER.public}`);
  lines.push(`- ${STACKS}`);
  lines.push(`- ${OFFER.guarantees} Terms: ${OFFER.terms}`);
  lines.push("");
  lines.push(`Questions about this checkup: the Akatheon Turbo Discord, ${KIT.discord}`);
  return lines.join("\n");
}
