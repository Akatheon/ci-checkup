import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { repoFromRemote } from "./local.mjs";
import { LOCKFILE, checkWorkflow } from "./workflows.mjs";

const git = (cwd, args) => {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

/**
 * The workflow files as they are on disk now, uncommitted changes included, with the same checks the full checkup runs.
 * Offline: no login, no request, well under a second, so an agent can run it after every edit to a workflow. The shape
 * is `readWorkflowChecks`'s, with plain paths where that one has links.
 */
export function checkWorkspace(cwd = process.cwd()) {
  const root = git(cwd, ["rev-parse", "--show-toplevel"]) ?? cwd;
  const remote = git(root, ["remote", "get-url", "origin"]);
  const fullName = remote ? repoFromRemote(remote) : null;
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) return { root, fullName, workflows: { checked: false, reason: "no .github/workflows folder here" } };
  const names = readdirSync(dir).sort();
  const files = names.filter((n) => /\.ya?ml$/i.test(n));
  const owner = fullName?.split("/")[0];
  const hits = files.flatMap((n) => checkWorkflow(`.github/workflows/${n}`, readFileSync(join(dir, n), "utf8"), { owner }).map((h) => ({ ...h, url: null })));
  return {
    root,
    fullName,
    workflows: { checked: true, sha: null, files: files.length, total: files.length, lockfile: names.includes(LOCKFILE), hits },
  };
}
