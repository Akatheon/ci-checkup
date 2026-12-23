import { KIT } from "../config.mjs";

/** Every command the command line takes. The README is checked against this list. */
export const COMMANDS = ["checkup", "wait-report", "workflows", "mcp", "census", "census-diff", "verify-receipt", "bill", "index", "help"];

export const HELP = `${KIT.name} ${KIT.version}

Usage:
  ci-checkup [owner/repo] [--days 30] [--runs 300] [--prs 100] [--test-steps <regex>] [--out <file.html>] [--json] [--no-open]
      The checkup: where your pull requests' CI wait went, measured from your own GitHub Actions runs, plus what the
      workflow files allow (test steps that pass when tests fail, pull_request_target checkouts, actions pinned to a tag),
      and what happened to the tests in the newest 100 pull requests (--prs): changes no test workflow ran on, files a
      test selector does not follow, tests removed. Inside a clone it also counts tests switched off with a skip marker.
      An A to F grade and a share card (SVG, and PNG when Chrome is installed) next to the report. Read-only.
      With no repository, it checks the one in the current folder (its git remote). Every finding comes with a fix;
      --json prints it all as JSON, with a ready prompt for each finding and one for all of them, for a coding agent.
      With --out as well, the report is written too.
  ci-checkup workflows [folder] [--json] [--strict]
      The workflow files in this folder (or the one named) as they are on disk, uncommitted changes included: hidden test failures, untrusted
      code beside secrets, actions pinned to a tag, runs a new push does not stop. Offline, no login, under a second.
      --strict exits 1 when a test failure is hidden or a pull_request_target workflow checks out pull request code.
  ci-checkup mcp
      The same checks as an MCP server over stdio, for a coding agent.
  ci-checkup census <junit.xml>... [--out census.json]
      The list of tests a run ran, skipped and failed, from JUnit XML reports.
  ci-checkup census-diff <base.json> <head.json> [--md]
      Which tests vanished, were newly skipped or changed count between two censuses.
  ci-checkup verify-receipt <receipt.json> --public-key <hex>
      Checks an Akatheon Turbo receipt's signature against your repository's public key, offline.
  ci-checkup bill <owner/repo> [--days 30] [--rate <hourly cost>] [--out <file.html>] [--pdf]
      A one-page CI bill: runner minutes by event, workflow and runner; dollars at GitHub's list price for private repositories.
  ci-checkup index <owner/repo>... [--list projects.txt] [--out index.json]
      Measured pull-request wait for a list of public repositories.

  ci-checkup --version
      Prints the version.

Reports are written to a ci-checkup folder in your system's temporary folder and opened in your browser (--out chooses the file).
GitHub access: GH_TOKEN, GITHUB_TOKEN, or your GitHub CLI login (gh auth login). The token is never printed or stored.
With no login, or one GitHub refuses, a public repository still gets a quick look (GitHub allows 60 requests an hour then).
Questions, or a check you would like added: the Akatheon Turbo Discord, ${KIT.discord}
`;
