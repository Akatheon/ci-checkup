/** The names and addresses this kit prints, in one place. */
export const KIT = {
  name: "CI checkup by Akatheon Turbo",
  package: "ci-checkup",
  version: "0.4.2",
  repository: "Akatheon/ci-checkup",
  site: "https://turbo.akatheon.com",
  start: "https://turbo.akatheon.com/start",
  verify: "https://turbo.akatheon.com/verify",
  contact: "hello@akatheon.com",
  /** The Akatheon Turbo community on Discord: questions about a report, a check to add, help with a setup. */
  discord: "https://discord.gg/vVTNN4ZYhU",
  /** The free shadow audit's length, as turbo.akatheon.com/start offers it. */
  shadowDays: 14,
};

/**
 * The offer, as turbo.akatheon.com/pricing and /terms say it (read December 12, 2026). Each line keeps the site's own
 * conditions: the free plan's pushes are for private repositories, and both guarantees are for paid plans only.
 */
export const OFFER = {
  checked: "December 12, 2026",
  pricing: "https://turbo.akatheon.com/pricing",
  terms: "https://turbo.akatheon.com/terms",
  public: "Public repositories: $0 for good, unlimited verified pushes, no card and no key.",
  private: "Free plan: 250 verified pushes a month on private repositories, no card, with unlimited shadow mode and the 14-day shadow audit.",
  guarantees: "On Team, Scale and Enterprise: 3\u00d7 ROI in 30 days or pay $0, and the Zero-Escape SLA for runs in enforce mode.",
};

/** The check to keep running once a repository is clean: one line for its AGENTS.md or CLAUDE.md. */
export const AGENT_RULE = "After changing a file in .github/workflows, run `npx -y ci-checkup@latest workflows` and fix what it reports. When CI feels slow or a test flakes, run `npx -y ci-checkup@latest`.";

/**
 * The weekly checkup as a workflow file for a repository to add: read-only, on GitHub's own token. It runs one exact
 * version from npm, which cannot change once published. On a pull request that edits a workflow it checks the files on
 * disk only, so it costs no API request there.
 */
export const weeklyWorkflow = () => `name: CI checkup
on:
  schedule:
    - cron: "17 6 * * 1"
  workflow_dispatch:
  pull_request:
    paths: [".github/workflows/**"]

permissions:
  contents: read
  actions: read
  pull-requests: read

concurrency:
  group: ci-checkup-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

defaults:
  run:
    shell: bash

jobs:
  checkup:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - name: Check the workflow files
        if: github.event_name == 'pull_request'
        run: npx -y ${KIT.package}@${KIT.version} workflows --strict | tee -a "$GITHUB_STEP_SUMMARY"
      - name: The full checkup
        if: github.event_name != 'pull_request'
        env:
          GH_TOKEN: \${{ github.token }}
        run: npx -y ${KIT.package}@${KIT.version} "$GITHUB_REPOSITORY" --out ci-checkup/report.html | tee -a "$GITHUB_STEP_SUMMARY"
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: github.event_name != 'pull_request'
        with:
          name: ci-checkup
          path: ci-checkup/
`;

/**
 * A link to the site, tagged so visits from a checkup can be told from the rest: which output it was in (`medium`: the
 * report, a terminal, an agent's answer), where in it, and this version. Never the repository's name, its grade or
 * anything measured. The README says so.
 */
export function siteLink(address, medium, place = "") {
  const url = new URL(address);
  url.searchParams.set("utm_source", "ci-checkup");
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", "checkup");
  url.searchParams.set("utm_term", [place, KIT.version].filter(Boolean).join("-"));
  return url;
}

/** Where to start: the site sends a private repository to sign-up and a public one to the set-up prompt. */
export function startLink(isPrivate, medium, place = "start") {
  const url = siteLink(KIT.start, medium, place);
  url.searchParams.set("utm_content", isPrivate ? "private" : "public");
  return url.href;
}

/** What a person can set up alone today, said beside every offer, so nobody signs up for a stack that needs our help. */
export const STACKS = "Works today with pytest, Vitest and Jest on GitHub Actions; for another stack, we set it up with you.";

/** What the person pastes into their coding agent to add Turbo, as turbo.akatheon.com gives it: no visit needed. */
export const SETUP_PROMPT = [
  "Set up Akatheon Turbo in this repository. It is a GitHub Action that runs only the tests a pull request can affect.",
  `Read ${KIT.site}/.well-known/agent-skills/turbo/SKILL.md and follow it step by step.`,
  "Start in shadow mode, so every test still runs. Ask me before you commit, push or save anything.",
].join("\n");

/**
 * The next step after a report: different for public and private repositories, and never a forecast. `medium` adds
 * the start page's address, for text with no button beside it (a terminal, an agent's answer).
 */
export function nextStep(isPrivate, { medium = null } = {}) {
  const where = medium ? ` (${startLink(isPrivate, medium)})` : "";
  return isPrivate
    ? `Run Turbo in shadow mode for ${KIT.shadowDays} days with a free key${where}. Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`
    : `Add Turbo to your test job in shadow mode: public repositories need no key${where}. Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`;
}
