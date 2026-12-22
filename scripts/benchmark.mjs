#!/usr/bin/env node
/**
 * Measures the projects in `scripts/benchmark-projects.txt` and writes `assets/benchmark.json`, the list a report
 * compares a repository with. Read-only, one project at a time, and it always leaves some of the hour's requests for
 * other work under the same login. Each project's checkup is kept in the folder given, so a stopped scan carries on.
 *
 *   node scripts/benchmark.mjs <work folder> [--write-only]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BENCHMARK_FORMAT } from "../src/core/benchmark.mjs";
import { createClient, resolveToken } from "../src/core/github.mjs";
import { KIT } from "../src/config.mjs";
import { measureRepository } from "../src/report/generate.mjs";

const RUNS = 150;
/** Requests one project may take, and the requests always left to others. */
const PER_PROJECT = 700;
const LEAVE = 1100;
/** Fewer measured pushes than this, and a project's median is not steady enough to be in the list. */
const MIN_PUSHES = 8;

const work = process.argv[2];
if (!work) throw new Error("Name a work folder: node scripts/benchmark.mjs <folder>");
mkdirSync(work, { recursive: true });
const projects = readFileSync(new URL("./benchmark-projects.txt", import.meta.url), "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
const fileOf = (name) => join(work, `${name.replace("/", "__")}.json`);

if (!process.argv.includes("--write-only")) {
  const client = createClient({ token: await resolveToken() });
  /** Waits until the hour has room for one more project. The figures come from a real answer's headers: /rate_limit disagrees. */
  const room = async (name) => {
    for (;;) {
      let left = 0;
      try {
        await client.get(`/repos/${name}`);
        left = client.stats().remaining ?? 0;
      } catch (error) {
        if (error.status !== 403 && error.status !== 429) throw error;
      }
      if (left > LEAVE + PER_PROJECT) return;
      const seconds = Math.max(60, (client.stats().resetAt ?? 0) - Date.now() / 1000 + 15);
      console.log(`${new Date().toISOString()} waiting ${Math.round(seconds)}s for the hourly limit (${left} left)`);
      await new Promise((ok) => setTimeout(ok, seconds * 1000));
    }
  };
  for (const name of projects) {
    if (existsSync(fileOf(name))) continue;
    try {
      await room(name);
      const { summary: s } = await measureRepository(name, { days: 30, maxRuns: RUNS, checks: true, prs: 0, client, cwd: "/" });
      writeFileSync(fileOf(name), JSON.stringify({ ...s, readAt: new Date().toISOString() }));
      console.log(`${name}: ${s.grade.graded ? `${s.grade.letter} ${s.grade.score}` : s.grade.reason} median ${Math.round(s.wait.median ?? 0)}s over ${s.wait.n}, replaced runs ${s.superseded.runs} (${Math.round(s.superseded.minutes)} min), ${client.stats().remaining} left`);
    } catch (error) {
      console.log(`${name}: ${error.message}`);
    }
  }
}

const read = readdirSync(work).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(work, f), "utf8")));
const listed = read.filter((s) => s.wait.n >= MIN_PUSHES && s.wait.basis === "pushes that ran tests");
const ascending = (a, b) => a - b;
const medians = listed.map((s) => Math.round(s.wait.median)).sort(ascending);
const half = medians[Math.floor(medians.length / 2)];
// By name, only projects that are quick and graded A: the ones worth pointing at.
const quick = listed
  .filter((s) => s.grade.letter === "A" && s.wait.median < half)
  .sort((a, b) => a.wait.median - b.wait.median)
  .map((s) => ({ name: s.repo.name, median: Math.round(s.wait.median), url: s.wait.medianPush.url }));
const dates = listed.map((s) => s.readAt.slice(0, 10)).sort();
const out = {
  format: BENCHMARK_FORMAT,
  measuredAt: dates.at(-1),
  tool: `${KIT.package} ${KIT.version}`,
  method: `The newest ${RUNS} pull-request runs of the last 30 days of each project, read once. Listed: projects with ${MIN_PUSHES} or more measured pushes that ran tests. Waits in seconds, sorted, not tied to a name.`,
  projects: listed.map((s) => s.repo.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())),
  medians,
  quick,
};
writeFileSync(new URL("../assets/benchmark.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(`${listed.length} of ${read.length} projects listed`);
