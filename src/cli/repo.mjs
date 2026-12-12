import { execFile } from "node:child_process";
import { parseRepo } from "../core/github.mjs";

/** The GitHub repository of the folder the command runs in, from its `origin` remote, or null. */
export async function repoFromGit(cwd = process.cwd()) {
  const url = await new Promise((resolve) => {
    execFile("git", ["remote", "get-url", "origin"], { cwd, timeout: 5_000 }, (error, stdout) => resolve(error ? "" : String(stdout).trim()));
  });
  return url ? parseRepo(url) : null;
}
