/**
 * What only a checkout can show, read when ci-checkup runs inside a clone of the repository it checks: the tests
 * switched off with a skip marker (and, with full history, since when), and the file list for the Android check.
 * Read-only: `git grep`, `git blame` and `git ls-files`, nothing written. Never throws.
 */
import { execFileSync } from "node:child_process";
import { TEST_FILE } from "./prs.mjs";

const git = (cwd, args, opts = {}) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, ...opts });

/** `owner/repo` from a remote address, in the https and ssh forms. */
export function repoFromRemote(url) {
  const m = String(url).trim().match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The checkout's root when `cwd` is inside a clone of `fullName` (any remote), else null. */
export function localCheckout(fullName, cwd = process.cwd()) {
  try {
    const root = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
    const remotes = git(root, ["remote", "-v"]).split("\n").map((l) => repoFromRemote(l.split(/\s+/)[1] ?? "")).filter(Boolean);
    return remotes.some((r) => r.toLowerCase() === String(fullName).toLowerCase()) ? root : null;
  } catch {
    return null;
  }
}

/** Markers that switch a test off with no condition, by language. Conditional skips (`skipif`, `skipIf`) are not counted. */
export const SKIP_MARKERS = [
  { kind: "@pytest.mark.skip", ext: /\.py$/, re: /@pytest\.mark\.skip\s*(\(|$)/ },
  { kind: "@unittest.skip", ext: /\.py$/, re: /@unittest\.skip\s*\(/ },
  // At the start of a line, where a test is declared: the same words inside a string or a comment are not a switched-off test.
  { kind: ".skip(", ext: /\.[cm]?[jt]sx?$/, re: /^\s*(it|test|describe|suite|context)\.skip\s*\(/ },
  { kind: "xit / xdescribe", ext: /\.([cm]?[jt]sx?|rb)$/, re: /^\s*x(it|describe|test|context|specify)\s*[(\s'"]/ },
  { kind: "@Disabled / @Ignore", ext: /\.(java|kt|kts|scala)$/, re: /@(Disabled|Ignore)\b/ },
  { kind: "#[ignore]", ext: /\.rs$/, re: /#\[ignore\b/ },
  { kind: "Skip =", ext: /\.cs$/, re: /\[(Fact|Theory|Test)\s*\([^)]*Skip\s*=/ },
  { kind: "skip: true", ext: /\.dart$/, re: /\bskip:\s*(true|['"])/ },
];
const NEEDLES = ["@pytest.mark.skip", "@unittest.skip", ".skip(", ".skip (", "xit", "xdescribe", "xtest", "xcontext", "@Disabled", "@Ignore", "#[ignore", "Skip", "skip:"];

/**
 * Every unconditional skip marker in the checkout's test files, with the date its line was written when the history is
 * whole (a shallow clone dates every line to its cut, so no age is given). `url` links a line only when HEAD is on
 * GitHub (some remote branch contains it).
 */
export function skipMarkers(root, fullName, { maxAges = 40, budgetMs = 8_000 } = {}) {
  try {
    let out = "";
    try {
      out = git(root, ["grep", "-n", "-I", "-F", ...NEEDLES.flatMap((n) => ["-e", n])]);
    } catch (error) {
      if (error.status !== 1) throw error; // 1: no match
    }
    const items = [];
    for (const line of out.split("\n")) {
      const m = line.match(/^([^:]+):(\d+):(.*)$/);
      if (!m || !TEST_FILE.test(m[1])) continue;
      const marker = SKIP_MARKERS.find((k) => k.ext.test(m[1]) && k.re.test(m[3]));
      if (marker) items.push({ file: m[1], line: Number(m[2]), kind: marker.kind, text: m[3].trim().slice(0, 140) });
    }
    const head = git(root, ["rev-parse", "HEAD"]).trim();
    const shallow = git(root, ["rev-parse", "--is-shallow-repository"]).trim() === "true";
    let onGitHub = false;
    try {
      onGitHub = git(root, ["branch", "-r", "--contains", head]).trim().length > 0;
    } catch {}
    const started = Date.now();
    let dated = 0;
    if (!shallow) {
      for (const item of items) {
        if (dated >= maxAges || Date.now() - started > budgetMs) break;
        try {
          const blame = git(root, ["blame", "--porcelain", "-L", `${item.line},${item.line}`, "--", item.file]);
          const t = blame.match(/^author-time (\d+)$/m);
          if (t) item.since = new Date(Number(t[1]) * 1000).toISOString().slice(0, 10);
          dated += 1;
        } catch {}
      }
    }
    for (const item of items) if (onGitHub) item.url = `https://github.com/${fullName}/blob/${head}/${item.file.split("/").map(encodeURIComponent).join("/")}#L${item.line}`;
    const withAge = items.filter((i) => i.since).sort((a, b) => a.since.localeCompare(b.since));
    const byKind = {};
    for (const i of items) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
    return {
      checked: true,
      total: items.length,
      files: new Set(items.map((i) => i.file)).size,
      byKind,
      oldest: withAge[0] ?? null,
      dated: withAge.length,
      shallow,
      items: (withAge.length ? [...withAge, ...items.filter((i) => !i.since)] : items).slice(0, 60),
    };
  } catch {
    return { checked: false, reason: "the checkout could not be read" };
  }
}

/** The files of the checkout, as Git tracks them. */
export function trackedFiles(root) {
  try {
    return git(root, ["ls-files"]).split("\n").filter(Boolean);
  } catch {
    return null;
  }
}

/** Every path at a commit from GitHub's tree API, one request; `truncated` when GitHub cut a very large tree. */
export async function remoteFiles(client, fullName, sha) {
  try {
    const tree = await client.get(`/repos/${fullName}/git/trees/${sha}`, { recursive: 1 });
    return { paths: tree.tree.filter((t) => t.type === "blob").map((t) => t.path), truncated: Boolean(tree.truncated) };
  } catch {
    return null;
  }
}

/** Google Play's 16 KB page size rule, as Android's docs state it (read December 13, 2026). */
export const PLAY_16KB = {
  quote: "Starting February 1, 2027, if your app updates don't support 16 KB memory page sizes, you won't be able to release these updates.",
  rule: "All apps targeting Android 15 (API level 35) and higher must support 16 KB memory page sizes on 64-bit devices on Google Play.",
  url: "https://developer.android.com/guide/practices/page-sizes",
};

/**
 * Signs that the repository builds Android native code, the code the 16 KB rule is about: its own C or C++ build, prebuilt
 * `.so` libraries, or a React Native or Flutter app (both ship native libraries). A pointer, never a grade: whether a
 * build already supports 16 KB pages takes a build to tell.
 */
/** Example and sample apps a repository keeps beside its code: not what it ships, so not a 16 KB pointer. */
const EXAMPLE = /(^|\/)(examples?|samples?|demos?)\//;

export function androidSignals(paths) {
  if (!paths?.length) return [];
  const own = paths.filter((p) => !EXAMPLE.test(p));
  const all = new Set(own);
  const has = (re) => own.find((p) => re.test(p));
  const signals = [];
  const cmake = has(/(^|\/)(android|src\/main|app)\/.*(CMakeLists\.txt|Android\.mk)$|(^|\/)src\/main\/(cpp|jni)\//);
  if (cmake) signals.push({ kind: "native build", path: cmake });
  const so = has(/(^|\/)(jniLibs|libs)\/(arm64-v8a|x86_64|armeabi-v7a)\/[^/]+\.so$/);
  if (so) signals.push({ kind: "prebuilt .so", path: so });
  // An app is Flutter or React Native by what sits beside its android folder, not by a file anywhere in the repository.
  for (const app of own.filter((p) => /(^|\/)android\/app\/build\.gradle(\.kts)?$/.test(p))) {
    const root = app.replace(/android\/app\/build\.gradle(\.kts)?$/, "");
    if (all.has(`${root}pubspec.yaml`)) {
      signals.push({ kind: "Flutter app", path: app });
      break;
    }
    if (all.has(`${root}package.json`) && all.has(`${root}ios/Podfile`)) {
      signals.push({ kind: "React Native app", path: app });
      break;
    }
  }
  return signals;
}
