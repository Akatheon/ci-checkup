import { OFFER, STACKS, nextStep, startLink } from "../config.mjs";
import { duration, integer, percent } from "../core/format.mjs";
import { closingLine } from "../core/metrics.mjs";
import { compareLine } from "../report/compare.mjs";
import { findings } from "../report/findings.mjs";
import { workflowAllClear } from "../report/workspace.mjs";

/**
 * The checkup as a person at a terminal sees it: the grade large, the figures beside it, then what was found and what to
 * do. An agent or a pipe gets the Markdown summary instead.
 */
const BIG = {
  A: [" \u2588\u2588\u2588 ", "\u2588   \u2588", "\u2588\u2588\u2588\u2588\u2588", "\u2588   \u2588", "\u2588   \u2588"],
  B: ["\u2588\u2588\u2588\u2588 ", "\u2588   \u2588", "\u2588\u2588\u2588\u2588 ", "\u2588   \u2588", "\u2588\u2588\u2588\u2588 "],
  C: [" \u2588\u2588\u2588\u2588", "\u2588    ", "\u2588    ", "\u2588    ", " \u2588\u2588\u2588\u2588"],
  D: ["\u2588\u2588\u2588\u2588 ", "\u2588   \u2588", "\u2588   \u2588", "\u2588   \u2588", "\u2588\u2588\u2588\u2588 "],
  F: ["\u2588\u2588\u2588\u2588\u2588", "\u2588    ", "\u2588\u2588\u2588\u2588 ", "\u2588    ", "\u2588    "],
  "?": [" \u2588\u2588\u2588 ", "    \u2588", "  \u2588\u2588 ", "     ", "  \u2588  "],
};

export function wrap(text, width, indent = "") {
  const lines = [];
  let line = "";
  for (const word of String(text).split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.join(`\n${indent}`);
}

export function renderTerminal(summary, { color = true, width = 88 } = {}) {
  const s = summary;
  const paint = (code) => (text) => (color ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  const bold = paint("1");
  const dim = paint("2");
  const green = paint("32");
  const yellow = paint("33");
  const red = paint("31");
  const grade = s.grade;
  const tone = !grade.graded ? dim : "AB".includes(grade.letter) ? green : grade.letter === "C" ? yellow : red;
  const w = Math.max(56, Math.min(width, 100));

  const facts = [
    bold(s.repo.name),
    grade.graded ? `${tone(`Grade ${grade.letter}`)}  ${grade.score}/100` : dim(grade.reason),
    s.wait.n ? `Pull requests waited a median ${bold(duration(s.wait.median))}, ${duration(s.wait.total)} added up` : "No pull request finished in the window read",
    s.wait.n ? dim(`${s.wait.n} pushes, ${s.window.runsRead} runs, slowest 10%: ${duration(s.wait.p90)} or more, ${percent(s.testShare)} of it test steps`) : "",
    s.compare ? compareLine(s.compare) : "",
  ];
  const letter = BIG[grade.graded ? grade.letter : "?"];
  const out = ["", ...letter.map((row, i) => `  ${tone(row)}   ${facts[i] ?? ""}`), ""];

  const found = findings(s);
  if (found.length) {
    out.push(`  ${bold("What the checkup found")}`, "");
    found.slice(0, 6).forEach((f, i) => {
      const mark = f.tone === "broken" ? red("\u25cf") : f.tone === "held" ? yellow("\u25cf") : dim("\u25cf");
      out.push(`  ${mark} ${bold(wrap(f.title, w - 6, "    "))}`);
      if (f.fix) out.push(`    ${wrap(`Fix: ${f.fix.do}`, w - 6, "    ")}`);
      if (/^https?:/.test(f.url)) out.push(`    ${dim(f.url)}`);
      if (i < Math.min(found.length, 6) - 1) out.push("");
    });
    if (found.length > 6) out.push("", dim(`  and ${found.length - 6} more in the report`));
    out.push("");
  }
  if (s.workflows?.checked) for (const note of workflowAllClear(s.workflows).notes) out.push(`  ${dim(wrap(note, w - 2, "  "))}`, "");
  if (grade.graded && grade.next) out.push(`  ${bold(`To reach ${grade.next.letter}:`)} ${wrap(grade.next.clear.map((d) => `${d.why} (+${d.points})`).join("; "), w - 16, "    ")}`, "");
  out.push(`  ${wrap(closingLine(s), w - 2, "  ")}`, "");
  out.push(`  ${bold("Next:")} ${wrap(nextStep(s.repo.private), w - 8, "  ")}`, `  ${startLink(s.repo.private, "terminal")}`, `  ${dim(wrap(s.repo.private ? OFFER.private : OFFER.public, w - 2, "  "))}`, `  ${dim(wrap(STACKS, w - 2, "  "))}`, "");
  if (s.noLogin) out.push(`  ${yellow(s.tokenRefused ? "GitHub refused your token (401)" : "No GitHub login found")}, so this read only ${integer(s.window.runsRead)} runs. For the full checkup: gh auth login`, "");
  return out.join("\n");
}
