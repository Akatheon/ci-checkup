import { duration } from "../core/format.mjs";

const long = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export const measuredOn = (c) => long(c.measuredAt);

/** The comparison in one line: from whichever side is the larger, so it reads as it is. */
export function compareLine(c) {
  if (c.slowerThan === 0) return `A shorter wait than all ${c.n} popular public projects we measured`;
  if (c.quickerThan === 0) return `A longer wait than all ${c.n} popular public projects we measured`;
  return c.slowerThan >= c.quickerThan
    ? `A longer wait than ${c.slowerThan} of the ${c.n} popular public projects we measured`
    : `A shorter wait than ${c.quickerThan} of the ${c.n} popular public projects we measured`;
}

/** The headline's second half: which side of the field this repository is on, and by how much against the middle one. */
export function compareDetail(c, median) {
  const gap = Math.abs(median - c.typical);
  const side = median > c.typical ? "longer" : "shorter";
  return gap < 15 ? `The project in the middle waits ${duration(c.typical)}, about the same.` : `The project in the middle waits ${duration(c.typical)}: yours is ${duration(gap)} ${side}.`;
}
