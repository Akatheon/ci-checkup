import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { repoFromRemote } from "./local.mjs";
import { LOCKFILE, checkWorkflows, collectActions, otherCiIn } from "./workflows.mjs";

const git = (cwd, args) => {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

/** One of the repository's own action files, by its folder. Only a plain file inside the repository is read. */
function actionAt(root, folder) {
  const home = realpathSync(root);
  for (const name of ["action.yml", "action.yaml"]) {
    const path = join(home, folder, name);
    try {
      if (realpathSync(path).startsWith(home + sep) && statSync(path).isFile() && statSync(path).size < 1_000_000) return { path: `${folder}/${name}`, text: readFileSync(path, "utf8") };
    } catch {
      // Not there: the next name, or none.
    }
  }
  return null;
}

/**
 * The workflow files as they are on disk now, uncommitted changes included, with the same checks the full checkup runs.
 * Offline: no login, no request, well under a second, so an agent can run it after every edit to a workflow. The shape
 * is `readWorkflowChecks`'s, with plain paths where that one has links.
 */
export async function checkWorkspace(cwd = process.cwd()) {
  const root = git(cwd, ["rev-parse", "--show-toplevel"]) ?? cwd;
  const remote = git(root, ["remote", "get-url", "origin"]);
  const fullName = remote ? repoFromRemote(remote) : null;
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) return { root, fullName, workflows: { checked: false, reason: "no .github/workflows folder here" } };
  const names = readdirSync(dir).sort();
  const files = names.filter((n) => /\.ya?ml$/i.test(n));
  const owner = fullName?.split("/")[0];
  const texts = files.map((n) => ({ path: `.github/workflows/${n}`, text: readFileSync(join(dir, n), "utf8") }));
  const actions = await collectActions(texts, (folder) => actionAt(root, folder), { max: Infinity });
  const { hits, unread, seen } = checkWorkflows(texts, { owner, actions });
  return {
    root,
    fullName,
    workflows: { checked: true, sha: null, files: files.length, total: files.length, lockfile: names.includes(LOCKFILE), hits: hits.map((h) => ({ ...h, url: null })), unread, seen, testsSeen: seen.tests, otherCi: seen.tests ? [] : otherCiIn(readdirSync(root)) },
  };
}
