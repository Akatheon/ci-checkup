import { readFileSync } from "node:fs";

/**
 * How a repository's pull-request wait compares with popular public projects', measured by this same tool on the day
 * the file names (`npm run benchmark` writes it). The file holds every project's wait as an unnamed, sorted list, the
 * list of projects read, and by name only the quick ones: nobody is held up as slow.
 */
const FILE = new URL("../../assets/benchmark.json", import.meta.url);

export const BENCHMARK_FORMAT = "ci-checkup-benchmark-1";

/** Fewer measured pushes than this, and neither side of a comparison is steady enough to rank. */
export const MIN_COMPARE_PUSHES = 5;

let cached;
export function loadBenchmark(file = FILE) {
  if (cached !== undefined && file === FILE) return cached;
  let data = null;
  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    if (read.format === BENCHMARK_FORMAT && read.medians.length >= 10) data = read;
  } catch {
    // No list in this copy: the report leaves the comparison out.
  }
  if (file === FILE) cached = data;
  return data;
}

/** `list` without the entry nearest to `value`: a project in the list is compared with the others, not with itself. */
function without(list, value) {
  const at = list.reduce((best, x, i) => (Math.abs(x - value) < Math.abs(list[best] - value) ? i : best), 0);
  return list.filter((_, i) => i !== at);
}

const middle = (sorted) => (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2);

/**
 * Where this repository's median wait falls among them: `slowerThan` is how many of the `n` projects answer sooner.
 * Null when there is too little to compare: under five pushes, or no step recognised as a test.
 */
export function compareWithPublic(summary, benchmark = loadBenchmark()) {
  const { median, n, basis } = summary.wait;
  if (!benchmark || median === null || n < MIN_COMPARE_PUSHES || basis !== "pushes that ran tests") return null;
  const own = benchmark.projects.some((p) => p.toLowerCase() === summary.repo.name.toLowerCase());
  const medians = own ? without(benchmark.medians, median) : benchmark.medians;
  const slowerThan = medians.filter((m) => m < median).length;
  return {
    measuredAt: benchmark.measuredAt,
    n: medians.length,
    slowerThan,
    quickerThan: medians.length - slowerThan,
    typical: middle(medians),
    medians,
    quick: benchmark.quick.filter((q) => q.name.toLowerCase() !== summary.repo.name.toLowerCase()),
  };
}
