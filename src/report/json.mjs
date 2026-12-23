import { AGENT_RULE, KIT, OFFER, SETUP_PROMPT, nextStep, startLink } from "../config.mjs";
import { closingLine } from "../core/metrics.mjs";
import { compareLine } from "./compare.mjs";
import { findings } from "./findings.mjs";
import { fixAllPrompt } from "./fixes.mjs";

/**
 * The checkup for a program: every figure `summarize` gives, unchanged, plus what an agent needs to act on them, the
 * findings worst first with a fix and a prompt each, one prompt for all of them, and the next step.
 */
export function checkupJson(summary) {
  const found = findings(summary);
  return {
    tool: { name: KIT.package, version: KIT.version, repository: `https://github.com/${KIT.repository}` },
    ...summary,
    compare: summary.compare ? { ...summary.compare, line: compareLine(summary.compare) } : null,
    findings: found.map((f, i) => ({ rank: i + 1, id: f.key, severity: f.tone === "broken" ? "error" : "warning", area: f.label, title: f.title, detail: f.detail, url: /^https?:/.test(f.url) ? f.url : null, fix: f.fix?.do ?? null, fixPrompt: f.fix?.prompt ?? null })),
    fixAllPrompt: fixAllPrompt(summary, found),
    keepItThisWay: AGENT_RULE,
    closingLine: closingLine(summary),
    nextStep: { text: nextStep(summary.repo.private), prompt: SETUP_PROMPT, offer: summary.repo.private ? OFFER.private : OFFER.public, url: startLink(summary.repo.private, "json") },
  };
}
