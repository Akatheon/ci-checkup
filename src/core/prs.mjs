/**
 * What recent pull requests changed, read from GitHub's pull request files (read-only): one request for the list, then
 * one per pull request for its changed files, the first 100 of each. From them, three measured facts: the tests a merged
 * pull request removed (definitions removed minus added, so a test moved or renamed counts nothing), the pull requests a
 * test workflow's paths filter left untested, and the pull requests that changed files a test selector's own docs say
 * it does not follow.
 */
import { SELECTORS } from "./workflows.mjs";

/** The pull requests read for their files, at most. */
export const DEFAULT_MAX_PRS = 100;
const CONCURRENCY = 6;

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * The newest pull requests updated since `since` (open, merged or closed), at most `max`, each with its changed files.
 * Never throws: a login that cannot read pull requests gives `{ checked: false, reason }`.
 */
export async function readPullRequestFiles(client, fullName, { since, max = DEFAULT_MAX_PRS, onProgress } = {}) {
  if (!max) return { checked: false, reason: "not asked for (--prs 0)" };
  try {
    const list = [];
    for await (const page of client.pages(`/repos/${fullName}/pulls`, { state: "all", sort: "updated", direction: "desc", per_page: 100 })) {
      for (const pr of page) if (new Date(pr.updated_at) >= new Date(since) && list.length < max) list.push(pr);
      if (list.length >= max || page.length < 100 || new Date(page[page.length - 1].updated_at) < new Date(since)) break;
    }
    let done = 0;
    const prs = await mapLimit(list, CONCURRENCY, async (pr) => {
      const files = await client.get(`/repos/${fullName}/pulls/${pr.number}/files`, { per_page: 100 });
      onProgress?.(++done, list.length);
      return {
        number: pr.number,
        url: pr.html_url,
        title: pr.title,
        merged: Boolean(pr.merged_at),
        mergedAt: pr.merged_at,
        headSha: pr.head?.sha ?? null,
        files: files.map((f) => ({ path: f.filename, status: f.status, patch: f.patch ?? null, additions: f.additions, deletions: f.deletions })),
        partial: files.length >= 100 || pr.changed_files > files.length,
      };
    });
    return { checked: true, read: prs.length, max, prs };
  } catch (error) {
    return { checked: false, reason: error.status === 404 || error.status === 403 ? "pull requests not readable with this login" : `pull requests not read (${error.message})` };
  }
}

/** A path that holds tests, in the layouts the common test runners use. */
export const TEST_FILE =
  /(^|\/)(tests?|__tests__|specs?|test_?utils|androidTest|testing)\/|(^|\/)test_[^/]+\.py$|[._-](test|spec|tests)\.[cm]?[jt]sx?$|_test\.(py|go|rb|exs?|dart)$|_spec\.rb$|(Tests?|Spec|IT)\.(java|kt|kts|swift|cs|scala)$|(^|\/)src\/test\//;

/** A test definition on one line of a diff, by the file's language. */
const DEFINITION = [
  { ext: /\.py$/, re: /^\s*(async\s+)?def\s+test\w*\s*\(/ },
  { ext: /\.[cm]?[jt]sx?$/, re: /^\s*(it|test)(\.(only|skip|concurrent|failing))?\s*\(\s*['"`]/ },
  { ext: /\.go$/, re: /^func\s+Test\w*\s*\(\s*\w+\s+\*testing\.T\b/ },
  { ext: /\.(java|kt|kts|scala)$/, re: /@(Test|ParameterizedTest|RepeatedTest)\b/ },
  { ext: /\.rs$/, re: /#\[(tokio::|async_std::)?test\b/ },
  { ext: /\.rb$/, re: /^\s*(it|specify|scenario|def\s+test_\w*)\b/ },
  { ext: /\.cs$/, re: /\[(Test|Fact|Theory|TestMethod|TestCase)\b/ },
  { ext: /\.swift$/, re: /^\s*(@Test\b|func\s+test\w*\s*\()/ },
  { ext: /\.dart$/, re: /^\s*(test|testWidgets)\s*\(\s*['"]/ },
];

/** Test definitions removed and added in one patch. */
export function definitionsIn(path, patch) {
  const lang = DEFINITION.find((d) => d.ext.test(path));
  if (!lang || !patch) return { removed: 0, added: 0 };
  let removed = 0;
  let added = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("-") && !line.startsWith("---") && lang.re.test(line.slice(1))) removed += 1;
    else if (line.startsWith("+") && !line.startsWith("+++") && lang.re.test(line.slice(1))) added += 1;
  }
  return { removed, added };
}

/**
 * Tests removed by merged pull requests: per pull request, definitions removed minus added across its test files (never
 * below zero). `atLeast` is set when a test file's diff was too large for GitHub to return, so the count can only be low.
 */
export function removedTests(read) {
  if (!read?.checked) return { checked: false, reason: read?.reason };
  const prs = [];
  let atLeast = false;
  for (const pr of read.prs.filter((p) => p.merged)) {
    let removed = 0;
    let added = 0;
    for (const f of pr.files.filter((x) => TEST_FILE.test(x.path))) {
      if (!f.patch && f.deletions > 0) atLeast = true;
      const d = definitionsIn(f.path, f.patch);
      removed += d.removed;
      added += d.added;
    }
    if (pr.partial) atLeast = true;
    if (removed > added) prs.push({ number: pr.number, url: pr.url, title: pr.title, net: removed - added, removed, added });
  }
  prs.sort((a, b) => b.net - a.net);
  return { checked: true, merged: read.prs.filter((p) => p.merged).length, total: prs.reduce((t, p) => t + p.net, 0), prs, atLeast };
}

/**
 * A GitHub path filter pattern as a regular expression, by the rules of GitHub's filter pattern cheat sheet: `*` is
 * any run of characters but `/`, `**` any run at all, `?` and `+` apply to the character before them, `[]` is a class.
 */
export function globToRegex(pattern) {
  let re = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        re += ".*";
        i += 1;
      } else re += "[^/]*";
    } else if (c === "?" || c === "+") re += c;
    else if (c === "[") {
      const close = pattern.indexOf("]", i);
      if (close < 0) re += "\\[";
      else {
        re += pattern.slice(i, close + 1);
        i = close;
      }
    } else re += c.replace(/[.^${}()|\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Whether a list of patterns (later `!` patterns taking files back out) matches a path. */
function listMatches(patterns, path) {
  let hit = false;
  for (const p of patterns) {
    const negate = p.startsWith("!");
    if (globToRegex(negate ? p.slice(1) : p).test(path)) hit = !negate;
  }
  return hit;
}

/** Whether a workflow with these filters runs for a pull request that changed `paths`, as GitHub decides it. */
export function filterRuns(filters, paths) {
  if (!paths.length) return false;
  if (filters.paths) return paths.some((p) => listMatches(filters.paths, p));
  if (filters.pathsIgnore) return !paths.every((p) => listMatches(filters.pathsIgnore, p));
  return true;
}

/** Changes that are only words or pictures: a pull request of these alone needs no tests. */
const DOCS_ONLY = /(^|\/)(docs?|documentation|\.github\/ISSUE_TEMPLATE)\/|\.(md|mdx|rst|txt|adoc|png|jpe?g|gif|svg|webp|ico)$|(^|\/)(LICENSE|CHANGELOG|AUTHORS|CODEOWNERS)[^/]*$/i;

/**
 * Pull requests whose code changes matched no test workflow's paths filter: possible only when every workflow that tests
 * pull requests has one. A workflow without a filter, or in the merge queue, tests every pull request, and then this
 * finds nothing. The filters are today's, on the default branch. A pull request is `confirmed` when its runs were read
 * (by its head commit) and none ran a counted test step; the others are what the filters say, not what was seen. A pull
 * request with more than 100 changed files is left out: GitHub returned only part of its list.
 */
export function untestedByFilters(read, testers, pushes = []) {
  if (!read?.checked || !testers.length || testers.some((t) => !t.filtered)) return null;
  const skipped = [];
  for (const pr of read.prs) {
    if (pr.partial) continue;
    const paths = pr.files.map((f) => f.path);
    if (!paths.some((p) => !DOCS_ONLY.test(p))) continue;
    if (!testers.some((t) => filterRuns({ paths: t.paths, pathsIgnore: t.pathsIgnore }, paths))) {
      const seen = pushes.filter((p) => (pr.headSha && p.sha === pr.headSha) || p.pr === pr.number);
      skipped.push({ number: pr.number, url: pr.url, title: pr.title, files: paths.filter((p) => !DOCS_ONLY.test(p)).slice(0, 3), confirmed: seen.length > 0 && !seen.some((p) => p.ranTests) });
    }
  }
  return { workflows: testers.map((t) => ({ path: t.path, url: t.url, paths: t.paths, pathsIgnore: t.pathsIgnore })), read: read.prs.filter((p) => !p.partial).length, skipped };
}

/** Files each selector's docs say it does not follow (see `SELECTORS`); docs, workflows and lockfiles left out. */
const BLIND = {
  testmon: /\.(txt|xml|json|ya?ml|csv|tsv|sql|html?|jinja2?|j2|tmpl|ini|cfg)$/i,
  jest: /(^|\/)\.env(\.[\w.-]+)?$|\.(ya?ml|sql|graphql|gql|txt|csv|xml|html?|hbs|ejs)$/i,
  vitest: /\.(ya?ml|sql|graphql|gql|txt|csv|xml|html?|hbs|ejs)$/i,
};
// Root dotfiles and dot folders are tool settings (linters, bots, plugins), not files a test reads; .env is the exception.
const NOT_BLIND = /^\.(?!env(\.|$))[^/]+(\/|$)|(^|\/)(\.github|docs?)\/|(^|\/)(requirements[\w.-]*\.txt|constraints[\w.-]*\.txt|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|package\.json|tsconfig[\w.-]*\.json|\.pre-commit-config\.yaml|codecov\.ya?ml|mkdocs\.ya?ml|readthedocs\.ya?ml|\.readthedocs\.ya?ml)$|(^|\/)(LICENSE|CHANGELOG)[^/]*$|\.(md|mdx|rst)$/i;

/** Pull requests that changed a file the selector's docs say it does not follow. */
export function selectorExposure(read, tool) {
  if (!read?.checked || !BLIND[tool]) return null;
  const exposed = [];
  for (const pr of read.prs) {
    // A file the pull request added usually arrives with the tests that read it, and a selector runs new tests: only a
    // changed, renamed or removed file is one the selector can miss.
    const files = pr.files.filter((f) => f.status !== "added").map((f) => f.path).filter((p) => BLIND[tool].test(p) && !NOT_BLIND.test(p));
    if (files.length) exposed.push({ number: pr.number, url: pr.url, title: pr.title, files: files.slice(0, 3) });
  }
  return { tool, name: SELECTORS[tool].name, read: read.prs.length, exposed };
}
