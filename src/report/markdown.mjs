import { KIT, OFFER, nextStep } from "../config.mjs";
import { day, dollars, duration, integer, percent } from "../core/format.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { closingLine } from "../core/metrics.mjs";
import { findings } from "./findings.mjs";
import { SEGMENTS } from "./html.mjs";

/** The report in a few lines, for a terminal, an agent's answer or a pull-request comment. */
export function renderMarkdown(summary) {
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
  lines.push("| | |");
  lines.push("|---|---|");
  lines.push(`| Median pull-request wait | ${s.wait.medianPush ? `[${duration(s.wait.median)}](${s.wait.medianPush.url})` : "n/a"} |`);
  lines.push(`| Slowest 10% waited at least | ${s.wait.p90Push ? `[${duration(s.wait.p90)}](${s.wait.p90Push.url})` : "n/a"} |`);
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
    lines.push("What the checkup found:");
    for (const f of found.slice(0, 6)) lines.push(`- **${f.title}.** ${f.detail}${/^https?:/.test(f.url) ? ` [${f.link}](${f.url})` : ""}`);
    lines.push("");
  }
  if (s.workflows && !s.workflows.checked) {
    lines.push(`Workflow files: not checked (${s.workflows.reason}).`);
    lines.push("");
  } else if (s.workflows?.checked && s.workflows.total > s.workflows.files) {
    lines.push(`Workflow files: the first ${s.workflows.files} of ${s.workflows.total} were read.`);
    lines.push("");
  }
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
  lines.push(`Next: Akatheon Turbo in shadow mode, one line in your test job. ${nextStep(s.repo.private)}`);
  lines.push("");
  lines.push(`- ${s.repo.private ? OFFER.private : OFFER.public}`);
  lines.push(`- ${OFFER.guarantees} Terms: ${OFFER.terms}`);
  lines.push("");
  lines.push(`Questions about this checkup: the Akatheon Turbo Discord, ${KIT.discord}`);
  return lines.join("\n");
}
