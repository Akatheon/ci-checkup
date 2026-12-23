# ci-checkup

**Your CI already has a grade. You just haven't seen it.** One command reads your repository's own GitHub Actions runs, grades them from A to F, and hands you the fix for everything it finds.

```bash
npx ci-checkup
```

![A CI checkup report: grade F, pull requests waiting a median 1h 16m, longer than 18 of the 19 popular public projects measured](https://raw.githubusercontent.com/Akatheon/ci-checkup/main/assets/report.png)

**Free. Read-only. About a minute. No new account.** Run it in a repository's folder and a one-page report opens. Or grade any public project, even the one you compare yourself with: `npx ci-checkup fastapi/fastapi`.

**With a coding agent**, paste this into Claude Code, Codex, Cursor or Gemini CLI:

```text
Run `npx -y ci-checkup@latest` here. Show me our grade and the findings with their links, then offer to fix the first one.
```

## What it has found

Real public projects, measured by this tool in December 2026, names left out:

| Grade | What was hiding |
|---|---|
| **F** | Pull requests waited a median **1h 16m** for CI, and **11 of 14** pushes failed in a test job. |
| **D** | A test job failed, then **passed on the very same commit**. The slowest 10% of pushes waited 23m 42s or more. |
| **B** | **4 runs kept going** after a newer push had replaced them: 49 runner minutes. |
| **A** | Even here, **53 tests were removed** by 3 merged pull requests. |

Half of the 19 popular projects we compare with answer a pull request in **6m 24s or less**. How long does yours take?

## What it catches

- **Tests that fail while the check stays green**: `continue-on-error: true` or `|| true` on a test step, or a result lost in a pipe (`pytest | tee out.log`), linked to the line. It follows the workflows and actions of your own that a workflow calls, so one hidden a file away is found too.
- **Flaky jobs**: failed, then passed on the same commit, linked to both attempts.
- **Runs nobody stopped**: still going after a newer push replaced them, with the minutes they used.
- **Where the wait goes**: queued for a machine, setup, tests, or jobs that ran no tests at all.
- **Untrusted code beside your secrets**: `pull_request_target` workflows that check out the pull request's code, and actions pinned to a tag that can be moved, in your workflows and in your own actions.
- **Tests that quietly disappeared**: removed by merged pull requests, switched off with a skip marker, or never run because of a paths filter.
- **How you compare**: your median wait beside popular public projects, measured by this same tool.

Every number links to the run or line it came from. Every finding has a fix, and a prompt your coding agent can act on. No figure is a forecast.

## Keep it that way

**Let your agent watch.** Add this to AGENTS.md or CLAUDE.md:

```text
After changing a file in .github/workflows, run `npx -y ci-checkup@latest workflows` and fix what it reports. When CI feels slow or a test flakes, run `npx -y ci-checkup@latest`.
```

`ci-checkup workflows` reads the workflow files on disk, offline and in under a second. Name a folder to check another repository: `ci-checkup workflows ../api`. Add `--strict` to fail when a test failure is hidden or untrusted code runs beside secrets.

**Get it every Monday.** The report has a ready workflow to copy: the grade in the job summary and the report as an artifact, on GitHub's own token.

The same checkup is also a GitHub Action, `Akatheon/ci-checkup` ([action.yml](action.yml)): pin it to the commit shown on the [releases page](https://github.com/Akatheon/ci-checkup/releases).

**Show the grade.** At a B or better, the report gives you a README badge.

## Install it as a skill, plugin or MCP server

| For | Run |
|---|---|
| Any agent that reads `SKILL.md` | `npx skills add Akatheon/ci-checkup --skill ci-checkup` |
| Claude Code | `claude plugin install ci-checkup --marketplace Akatheon/ci-checkup`, then `/ci-checkup:run` |
| Gemini CLI | `gemini extensions install https://github.com/Akatheon/ci-checkup` |
| Any MCP client | `npx -y ci-checkup mcp` |

```json
{ "mcpServers": { "ci-checkup": { "command": "npx", "args": ["-y", "ci-checkup", "mcp"] } } }
```

MCP tools: `ci_checkup`, `check_workflow_files`, `test_census_diff`, `verify_turbo_receipt`, and `turbo_savings`, which does not predict a saving: it returns the measured share of wait in test steps and how a 14-day shadow run measures the rest.

The plugin also has `every-test-ran`, `verify-receipts` and `turbo-shadow-setup` (adds Akatheon Turbo in shadow mode, where every test still runs). The setup skills show you the change and ask before editing anything. Installed as `turbo-ci` before? Run `/plugin install ci-checkup@akatheon` once if the skills do not load.

## Options

`--days` (30), `--runs` (300), `--prs` (pull requests read for their changed files, 100, `0` to skip), `--out`, `--json` (everything as data, with a prompt per finding), `--no-open`, `--version`, and `--test-steps "<regex>"` when your test steps have names the default misses. The report lists the step names it counted as tests, so you can check.

A share card (`.card.svg`, and `.card.png` when Chrome is installed) is saved next to the report.

## How the comparison is made

[assets/benchmark.json](assets/benchmark.json) holds the median pull-request wait of the public projects it lists, each measured by this tool from its newest 150 pull-request runs of the last 30 days. A project is listed with 8 or more measured pushes that ran tests. The waits are not tied to names; only quick projects graded A are named. If your repository is in the list, it is compared with the others.

## Every test ran?

```yaml
on:
  push:
    branches: [main]        # the census saved here is what pull requests compare with
  pull_request:

permissions:
  contents: read
  actions: read             # to read the base branch's census

jobs:
  tests:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
      # ... your setup ...
      - run: python -m pytest --junitxml=reports/junit.xml
      - if: always()
        uses: Akatheon/ci-checkup/actions/test-census@6bfc8469c3616da7236340cdc76c7918a8473c15 # v0.1.0
        with:
          reports: reports/*.xml
```

The job summary says one of three things: every test ran; every missing test is accounted for; or which tests that ran on the base did not run here, by name. It reports and does not fail the job unless you set `fail-on: missing`. With a matrix, give each leg its own `name`.

JUnit XML from any runner works: pytest `--junitxml`, Vitest `--reporter=junit --outputFile.junit=...`, Jest with `jest-junit`. A full example is in [examples/every-test-ran.yml](examples/every-test-ran.yml).

### With Akatheon Turbo

Under Turbo's enforce mode, a pull request runs only the tests its change can reach. Give the census Turbo's receipt and your public key, and the tests Turbo did not select are matched against the job's cryptographically signed receipt:

```yaml
        with:
          reports: reports/*.xml
          turbo-receipt: ${{ steps.turbo.outputs.receipt }}
          public-key: ${{ vars.AKATHEON_RECEIPT_PUBLIC_KEY }}
```

A missing test counts as accounted for only when the receipt checks out against your key and the run's lists add up to the counts the receipt signs. Anything else is reported as missing.

## Turbo receipts checked

Turbo writes one signed receipt per CI job. To hold a merge until every receipt in the run checks out:

```yaml
  receipts-checked:
    needs: tests
    if: always() && github.event_name != 'push'
    runs-on: ubuntu-24.04
    permissions:
      actions: read
    steps:
      - uses: Akatheon/ci-checkup/actions/verify-receipts@6bfc8469c3616da7236340cdc76c7918a8473c15 # v0.1.0
        with:
          public-key: ${{ vars.AKATHEON_RECEIPT_PUBLIC_KEY }}
```

Upload each test job's receipt as an artifact named `receipt-<job>`. The check fails when a receipt does not verify against your key, when the run uploaded none, or when a receipt outside shadow mode records a failure its selection missed (in shadow mode every test ran, so that is a warning).

Offline:

```bash
ci-checkup verify-receipt receipt.json --public-key <64 hex characters>
```

Always check against your own key, never the key inside the receipt.

## CI bill

```bash
ci-checkup bill your-org/your-repo --days 30 --pdf
```

One printable page: runner minutes by event, workflow and runner, dollars at GitHub's list price for private repositories, the share of job time in test steps, re-run minutes, and the hours pull requests spent waiting (in dollars only if you pass `--rate`, your hourly cost). A team that would rather not use a personal token can install a GitHub App with read-only Actions access ([app/manifest.json](app/manifest.json)) and pass `--app-id` and `--app-key <private key file>`.

## How the numbers are defined

Every definition lives in one place, [src/core/metrics.mjs](src/core/metrics.mjs), and is printed at the foot of every report:

- **A push** is the pull-request runs GitHub started together (within 2 minutes) for one head commit. Runs started later for the same commit, by a label or a re-open, are left out.
- **Wait** is the first attempt's wall clock from the first run's creation to the last job finishing.
- **The slowest path** walks back from the last job to finish through the jobs it waited for, in the same run.
- **Test steps' share** is the test steps' seconds on those paths over the summed waits.
- **Same commit, different answer** counts a job that failed or timed out on one attempt of a run and passed on a later attempt of the same run.
- **The grade** starts at 100 and loses fixed points for each measured threshold crossed; the report lists every deduction. The workflow checks count only when the files were read.
- **Runner minutes** round each job up to a whole minute, as GitHub bills them. Dollars use GitHub's list price for standard hosted runners and appear only for private repositories.

## Requirements and privacy

Node.js 20 or later, no dependencies. Run any command with `npx ci-checkup <command>`, or install once with `npm install -g ci-checkup` to get `ci-checkup` and `ci-checkup-mcp`. Formerly published as `@akatheon/ci-kit`. The GitHub token is read from `GH_TOKEN`, `GITHUB_TOKEN` or `gh auth token`, kept in memory and never printed or written. The tools talk only to the GitHub API; the share card's PNG is drawn by your own Chrome, offline. Links to turbo.akatheon.com say they came from a checkup (the kind of output, the version, and public or private), never which repository.

## Help and community

Questions about a report, a finding you would like explained, or a check you want added: ask in the [Akatheon Turbo Discord](https://discord.gg/vVTNN4ZYhU), or open an issue in this repository.

## Licence

MIT. The reports embed the Fraunces and Geist typefaces, under the SIL Open Font License 1.1 (`assets/fonts`). Akatheon Turbo itself is a separate product: [turbo.akatheon.com](https://turbo.akatheon.com).
