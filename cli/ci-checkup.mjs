#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { defaultReportPath, openInBrowser, shouldOpen, writeFile } from "../src/cli/output.mjs";
import { COMMANDS, HELP } from "../src/cli/help.mjs";
import { repoFromGit } from "../src/cli/repo.mjs";


const argv = process.argv.slice(2);
// The checkup is the default: no command, a repository, or an option all run it.
const first = argv[0];
const isCommand = first !== undefined && COMMANDS.includes(first);
const isHelp = first === "--help" || first === "-h";
const isVersion = first === "--version" || first === "-v";
const command = isVersion ? "version" : isHelp ? "help" : isCommand ? first : "checkup";
const rest = isCommand ? argv.slice(1) : argv;

function opts(spec) {
  return parseArgs({ args: rest, allowPositionals: true, options: spec });
}

function progress(label) {
  if (!process.stderr.isTTY) return undefined;
  return (done, total) => process.stderr.write(`\r${label}: ${done}/${total} runs read`);
}

const write = writeFile;

async function main() {
  switch (command) {
    case "checkup":
    case "wait-report": {
      const { values, positionals } = opts({
        days: { type: "string", default: "30" },
        runs: { type: "string", default: "300" },
        prs: { type: "string", default: "100" },
        "test-steps": { type: "string" },
        out: { type: "string" },
        json: { type: "boolean", default: false },
        md: { type: "boolean", default: false },
        "no-open": { type: "boolean", default: false },
      });
      const target = positionals[0] ?? (await repoFromGit());
      if (!target) {
        throw new Error(
          "No GitHub repository here. Run it inside a repository's folder, or name one:\n  npx ci-checkup fastapi/fastapi",
        );
      }
      const { measureRepository } = await import("../src/report/generate.mjs");
      const { renderHtml } = await import("../src/report/html.mjs");
      const { renderMarkdown } = await import("../src/report/markdown.mjs");
      const { summary, requests } = await measureRepository(target, {
        days: Number(values.days),
        maxRuns: Number(values.runs),
        testSteps: values["test-steps"],
        onProgress: progress("Reading"),
        checks: true,
        prs: Number(values.prs),
      });
      if (process.stderr.isTTY) process.stderr.write("\n");
      if (values.json) {
        process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
        return;
      }
      const { cardPng, renderCard } = await import("../src/report/card.mjs");
      const reportPath = values.out ?? defaultReportPath("checkup", summary.repo.name);
      const base = reportPath.replace(/\.html?$/i, "");
      const cardSvg = write(`${base}.card.svg`, renderCard(summary, { embedFonts: true }));
      const cardFile = cardPng(cardSvg, `${base}.card.png`) ? `${base}.card.png` : cardSvg;
      const path = write(reportPath, renderHtml(summary, { cardFile }));
      process.stdout.write(renderMarkdown(summary) + "\n\n");
      process.stdout.write(`Report: ${path} (${requests.requests} GitHub requests; ${requests.remaining ?? "?"} left this hour)\n`);
      process.stdout.write(`Share card: ${cardFile}\n`);
      if (shouldOpen({ noOpen: values["no-open"] })) openInBrowser(path);
      return;
    }
    case "census": {
      const { values, positionals } = opts({ out: { type: "string" } });
      const { censusFromFiles } = await import("../src/census/census.mjs");
      const census = censusFromFiles(positionals);
      const text = JSON.stringify(census, null, 2) + "\n";
      if (values.out) write(values.out, text);
      else process.stdout.write(text);
      return;
    }
    case "census-diff": {
      const { values, positionals } = opts({ md: { type: "boolean", default: false } });
      const { diffCensus, renderDiffMarkdown } = await import("../src/census/census.mjs");
      const [base, head] = positionals.map((p) => JSON.parse(readFileSync(p, "utf8")));
      const diff = diffCensus(base, head);
      process.stdout.write(values.md ? renderDiffMarkdown(diff) + "\n" : JSON.stringify(diff, null, 2) + "\n");
      return;
    }
    case "verify-receipt": {
      const { values, positionals } = opts({ "public-key": { type: "string" } });
      const { verifyReceipt } = await import("../src/receipts/verify.mjs");
      // The text, not a parse of it: a parse would rewrite numbers such as 100.0 and break the signature.
      const verdict = verifyReceipt(readFileSync(positionals[0], "utf8"), values["public-key"]);
      process.stdout.write(`${verdict.valid ? "valid" : "NOT valid"}: ${verdict.reason}\n`);
      process.exitCode = verdict.valid ? 0 : 1;
      return;
    }
    case "bill": {
      const { runBill } = await import("../src/bill/cli.mjs");
      await runBill(rest);
      return;
    }
    case "index": {
      const { runIndex } = await import("../src/index/cli.mjs");
      await runIndex(rest);
      return;
    }
    case "help":
      process.stdout.write(HELP);
      return;
    case "version": {
      const { KIT } = await import("../src/config.mjs");
      process.stdout.write(`${KIT.version}\n`);
      return;
    }
    default:
      throw new Error(`Unknown command: ${command}\n\n${HELP}`);
  }
}

main().catch((error) => {
  process.stderr.write(`\n${error.message}\n`);
  process.exitCode = 1;
});
