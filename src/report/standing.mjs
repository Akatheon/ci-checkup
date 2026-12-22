import { duration, escapeHtml as e } from "../core/format.mjs";
import { compareDetail, compareLine, measuredOn } from "./compare.mjs";

/**
 * Where this repository's median wait falls among popular public projects: one mark per project on a scale that doubles
 * as it goes, this repository's flag above it. The marks carry no name; the quick projects are named underneath.
 */
const TICKS = [
  [30, "30s"],
  [60, "1m"],
  [120, "2m"],
  [300, "5m"],
  [600, "10m"],
  [1200, "20m"],
  [3600, "1h"],
  [7200, "2h"],
  [14400, "4h"],
];

export function standing(compare, median) {
  if (!compare) return "";
  const all = [...compare.medians, median].map((x) => Math.max(20, x));
  const lo = Math.log(Math.min(...all) * 0.8);
  const hi = Math.log(Math.max(...all) * 1.15);
  const at = (x) => (((Math.log(Math.max(20, x)) - lo) / (hi - lo)) * 100).toFixed(2);
  const you = Number(at(median));
  const side = you < 18 ? "start" : you > 82 ? "end" : "mid";
  const marks = compare.medians.map((m) => `<i style="left:${at(m)}%" title="${duration(m)}"></i>`).join("");
  const ticks = TICKS.filter(([s]) => Math.log(s) > lo && Math.log(s) < hi)
    .map(([s, label]) => `<span style="left:${at(s)}%">${label}</span>`)
    .join("");
  const quicker = compare.quick.filter((q) => q.median < median).slice(0, 4);
  const named = quicker.length
    ? `<p class="named">Quicker, and graded A: ${quicker.map((q) => `<span class="nowrap"><a href="${e(q.url)}">${e(q.name)}</a> ${duration(q.median)}</span>`).join(", ")}.</p>`
    : "";
  return `<section class="block standing" id="standing" aria-labelledby="standing-h"><h2 id="standing-h">${e(compareLine(compare))}.</h2><p class="lede">${e(compareDetail(compare, median))}</p>
<div class="rug" role="img" aria-label="${e(`${compareLine(compare)}. This repository: ${duration(median)}. The project in the middle: ${duration(compare.typical)}.`)}">
<div class="you ${side}" style="left:${you}%"><b>${duration(median)}</b><span>you</span></div>
<div class="track">${marks}<i class="mid" style="left:${at(compare.typical)}%"></i><i class="me" style="left:${you}%"></i></div>
<div class="scale" aria-hidden="true">${ticks}</div></div>
${named}<p class="fine">Each mark is one project's median pull-request wait, measured by this tool by ${e(measuredOn(compare))}, the newest 150 runs of each. The longer mark is the one in the middle. The scale widens for short waits.</p></section>`;
}
