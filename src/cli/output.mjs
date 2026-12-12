import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Where a report goes when no `--out` is given: a folder of its own under the system's temporary directory, never the
 * folder the command runs in, so a report never lands inside someone's repository.
 */
export function defaultReportPath(kind, repoName, env = process.env) {
  const base = env.CI_CHECKUP_DIR || join(tmpdir(), "ci-checkup");
  return join(base, `${kind}-${String(repoName).replace(/[^\w.-]+/g, "-")}.html`);
}

export function writeFile(file, text) {
  const path = resolve(file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

/**
 * Whether to open a finished report in the browser: at a person's terminal or inside a coding agent on their machine,
 * never in CI, never when asked not to.
 */
export function shouldOpen({ noOpen = false, env = process.env, isTTY = Boolean(process.stdout.isTTY) } = {}) {
  if (noOpen || env.CI || env.CI_CHECKUP_NO_OPEN) return false;
  return isTTY || Boolean(env.CLAUDECODE);
}

/** Opens a file in the default browser. Failure is silent: the path is printed either way. */
export function openInBrowser(path, platform = process.platform) {
  const url = pathToFileURL(path).href;
  const [cmd, args] =
    platform === "darwin" ? ["open", [url]] : platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const child = execFile(cmd, args, { timeout: 10_000 }, () => {});
    child.unref?.();
  } catch {
    // No opener on this machine: the printed path is enough.
  }
}
