# ci-checkup

A free CI checkup for GitHub Actions. One command grades your pipeline from A to F and shows where your pull requests' wait went, which jobs failed and then passed on the same commit, whether a test step can pass when its tests fail, and what happened to your tests: pull requests no test ran on, files your test selector does not follow, tests removed, and tests switched off. Every number is measured from your own runs and workflow files, and links to the run or line it came from.

```bash
npx ci-checkup
```

Run it in a repository's folder, or name any repository: `npx ci-checkup fastapi/fastapi`. It reads the newest 300 pull-request runs of the last 30 days and the changed files of the newest 100 pull requests (about one GitHub request each) with your `gh` login or `GH_TOKEN`, writes a one-page report outside your repository and opens it in your browser.

**In Claude Code**, paste this:

```text
Run `npx -y ci-checkup@latest` here. Show me our grade and the findings with their links, then offer to fix the first one.
```

Or install the plugin and run `/ci-checkup:run`:

```bash
claude plugin install ci-checkup --marketplace Akatheon/ci-checkup
```

| Tool | What it answers | How you run it |
|---|---|---|
| **The checkup** | What grade does our CI get? How long do pull requests wait, where does the wait go, which jobs flake, and can a test step pass when its tests fail? | `npx ci-checkup`, or `/ci-checkup:run` in Claude Code |
| **Every test ran?** | Did any test that ran on `main` silently stop running on this pull request? | A GitHub Action after your test step |
| **Turbo receipts checked** | Is each Akatheon Turbo receipt in this run signed with our key and unchanged? | A GitHub Action, or `ci-checkup verify-receipt` offline |
| **CI bill** | What did CI cost this month, by event, workflow and runner? | `ci-checkup bill owner/repo --pdf` |
| **PR wait index** | How do public projects compare? | `ci-checkup index --list projects.txt` |
| **MCP server** | The same answers for any coding agent | `ci-checkup-mcp` |

The measuring tools are read-only: they trigger no run, open no pull request and change nothing in your repository, and their reports are files on your machine until you share them. The two setup skills (`every-test-ran`, `turbo-shadow-setup`) edit a workflow only after showing you the change and asking. No figure is a forecast: every number is measured from GitHub's own run records and links to the runs it came from.

## The checkup

```bash
npx ci-checkup fastapi/fastapi
```

The report shows:

- a pipeline grade from A to F: 100 points, less the points beside each thing it measured, every deduction listed with its figure (no grade under 5 pushes);
- the median pull-request wait and the slowest 10%, each linked to its run;
- where the wait went on its slowest path: waiting for a machine, steps before the tests, test steps, steps after, jobs that ran no tests;
- jobs that failed on one attempt and passed on a later attempt of the same run, linked to both attempts;
- what the default branch's workflow files allow, each hit linked to its line: test steps or jobs that report success when their tests fail (`continue-on-error: true`, `|| true`), `pull_request_target` workflows that check out pull-request code, and third-party actions pinned to a tag instead of a commit, each with GitHub's own words on it;
- failed pushes, the slowest jobs and the slowest runner lane;
- runner minutes, and for private repositories the minutes at GitHub's list price;
- a share card with the grade and the median wait (`.card.svg`, and `.card.png` when Chrome is installed), saved next to the report.

Options: `--days`, `--runs`, `--prs` (pull requests read for their changed files, default 100, `0` to skip), `--out`, `--json`, `--no-open`, `--version`, and `--test-steps "<regex>"` when your test steps have names the default misses. The report lists the step names it counted as tests, so you can check.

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

## Claude Code plugin

```text
/plugin marketplace add Akatheon/ci-checkup
/plugin install ci-checkup@akatheon
```

Skills: `run` (the checkup), `every-test-ran`, `verify-receipts`, and `turbo-shadow-setup` (adds Akatheon Turbo in shadow mode, where every test still runs: it shows you the change and, on your yes, opens it as a pull request for your team to review). The skills follow the open Agent Skills format, so other agents that read `SKILL.md` can use them too. Installed as `turbo-ci` before? Claude Code moves your settings to the new name; if the skills do not load, run `/plugin install ci-checkup@akatheon` once.

## MCP server

```json
{ "mcpServers": { "ci-checkup": { "command": "npx", "args": ["-y", "-p", "ci-checkup", "ci-checkup-mcp"] } } }
```

Tools: `ci_wait_report`, `test_census_diff`, `verify_turbo_receipt`, and `turbo_savings`, which does not predict a saving: it returns the measured share of wait in test steps and how a 14-day shadow run measures the rest.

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

Node.js 20 or later, no dependencies. Run any command with `npx ci-checkup <command>`, or install once with `npm install -g ci-checkup` to get `ci-checkup` and `ci-checkup-mcp`. Formerly published as `@akatheon/ci-kit`. The GitHub token is read from `GH_TOKEN`, `GITHUB_TOKEN` or `gh auth token`, kept in memory and never printed or written. The tools talk only to the GitHub API; the share card's PNG is drawn by your own Chrome, offline.

## Help and community

Questions about a report, a finding you would like explained, or a check you want added: ask in the [Akatheon Turbo Discord](https://discord.gg/vVTNN4ZYhU), or open an issue in this repository.

## Licence

MIT. The reports embed the Fraunces and Geist typefaces, under the SIL Open Font License 1.1 (`assets/fonts`). Akatheon Turbo itself is a separate product: [turbo.akatheon.com](https://turbo.akatheon.com).
