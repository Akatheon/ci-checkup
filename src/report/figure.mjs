import { duration, percent } from "../core/format.mjs";
import { C, T, capsule, chip, flange, gate, handwheel, ids, kicker, Pen, pipe, seal, sheet, stop, tank, tee, textWidth, valveMark, HEAVY, MEDIUM, GROUND } from "./brand.mjs";

/**
 * The report's lead drawing: a pull request's slowest path as a run of pipe, in the site's article idiom. Pull requests
 * come in at the left; each station on the line carries its measured share of the wait (waiting for a machine, the steps
 * before the tests, the test steps, the jobs that ran no tests) and the line ends at the last check with the median wait.
 * A dashed teal path shows where Akatheon Turbo sits: it carries no figure of this repository's, because nothing about
 * it has been measured here. The drawing prints no repository, job or step name, so no name can overrun it.
 */

/** A share as the drawing prints it: a whole percent, or "under 1%" for a sliver that would round to nothing. */
const pct = (share) => (share > 0 && share < 0.005 ? "under 1%" : percent(share));

/** The figures the drawing prints, from the summary. */
export function figureNumbers(summary) {
  const total = Object.values(summary.path).reduce((a, b) => a + b, 0) || 1;
  const share = (k) => (summary.path[k] ?? 0) / total;
  return {
    pushes: summary.wait.n,
    machine: pct(share("machine")),
    setup: pct(share("setup")),
    tests: pct(share("tests")),
    nontest: pct(share("nontest")),
    median: duration(summary.wait.median),
  };
}

const LABEL = { size: 30, weight: 600, fill: C.ink };

function wide(n, uid) {
  const y = 600;
  const parts = [];
  parts.push(kicker(96, 112, "Where a pull request waits"));
  parts.push(T({ x: 96, y: 182, size: 48, weight: 400, font: "serif", fill: C.ink, tracking: -0.02 }, "Every push measured, along its slowest path"));

  // Pull requests in, through a header block, onto the line.
  parts.push(T({ x: 96, y: 438, size: 32, weight: 600, fill: C.ink }, "Pull requests"));
  parts.push(chip(96, 476, `${n.pushes} ${n.pushes === 1 ? "push" : "pushes"} measured`, { size: 20 }));
  for (let i = 0; i < 6; i++) {
    const yy = 530 + i * 28;
    parts.push(pipe({ uid, pts: [[96, yy], [232, yy]], w: 14 }));
    parts.push(capsule(122 + ((i * 47) % 92), yy));
  }
  parts.push(`<path d="${new Pen().rect(232, 514, 50, 172).d}" ${HEAVY} fill="${GROUND}"/><path d="${new Pen().rect(232, 514, 50, 172).d}" fill="url(#${ids(uid).hatch})" opacity=".7"/>`);

  // The jobs that ran no tests: a bundle that leaves the line, runs overhead and comes back before the last check.
  parts.push(pipe({ uid, pts: [[390, y], [390, 330], [1640, 330], [1640, y]], radii: [44, 44], w: 28, bundle: 5 }));
  parts.push(T({ x: 470, y: 296, ...LABEL }, "Jobs that ran no tests"));
  parts.push(chip(470 + textWidth("Jobs that ran no tests", 30) + 22, 286, n.nontest, { size: 20 }));

  // The Turbo path: dashed, teal, round the test steps through the gate to the seal. No figure on it.
  parts.push(pipe({ uid, pts: [[950, y], [950, 880], [1590, 880]], radii: [44], w: 28, tone: "teal", dashed: true, flow: true }));
  parts.push(pipe({ uid, pts: [[1640, 830], [1640, y]], w: 24, tone: "teal", dashed: true, flow: true }));

  // The line itself.
  parts.push(pipe({ uid, pts: [[282, y], [1756, y]], w: 34 }));
  parts.push(tee(390, y));
  parts.push(tee(950, y, 24));
  parts.push(tee(1640, y));

  // Waiting for a machine: a valve, its brass handwheel.
  parts.push(`<path d="M540 ${y - 22}V532" ${MEDIUM}/>`);
  parts.push(handwheel(540, 512, 22));
  parts.push(valveMark(540, y, 22, { tone: C.ember }));
  parts.push(T({ x: 540, y: 676, anchor: "middle", lines: ["Waiting for", "a machine"], leading: 1.2, ...LABEL }));
  parts.push(chip(540, 764, `${n.machine} of the wait`, { tone: "ember", size: 20, anchor: "middle" }));

  // The steps before the tests: a flanged spool.
  parts.push(flange(740, y, 34), flange(860, y, 34));
  parts.push(T({ x: 800, y: 676, anchor: "middle", lines: ["Steps before", "the tests"], leading: 1.2, ...LABEL }));
  parts.push(chip(800, 764, n.setup, { size: 20, anchor: "middle" }));

  // The test steps: a vessel cut open, every cell hatched.
  parts.push(tank({ x: 1000, y: 510, w: 500, h: 180, uid, cols: 13, rows: 4 }));
  parts.push(T({ x: 1000, y: 470, ...LABEL }, "Test steps"));
  parts.push(chip(1000 + textWidth("Test steps", 30) + 22, 460, `${n.tests} of the wait`, { size: 20 }));

  // The last check, and the median wait to reach it.
  parts.push(stop(1790, y));
  parts.push(T({ x: 1850, y: 676, anchor: "end", ...LABEL }, "Last check"));
  parts.push(chip(1850, 722, `${n.median} median`, { tone: "ember", size: 20, anchor: "end" }));

  // Akatheon Turbo on the dashed path.
  parts.push(gate(1420, 880, uid, 0.9));
  parts.push(seal(1640, 880, 50));
  parts.push(T({ x: 990, y: 834, ...LABEL }, "With Akatheon Turbo"));
  parts.push(chip(990, 952, "Only the tests a change can reach", { tone: "teal", size: 20 }));
  parts.push(T({ x: 1640, y: 968, size: 26, weight: 600, fill: C.verified, anchor: "middle" }, "Signed receipt"));
  return parts.join("");
}

function tall(n, uid) {
  const x = 540;
  const parts = [];
  parts.push(kicker(72, 104, "Where a pull request waits", 24));
  parts.push(T({ x: 72, y: 172, size: 50, weight: 400, font: "serif", fill: C.ink, tracking: -0.02, lines: ["Every push measured,", "along its slowest path"], leading: 1.12 }));

  // Pull requests in at the top.
  for (let i = 0; i < 6; i++) {
    const xx = 470 + i * 28;
    parts.push(pipe({ uid, pts: [[xx, 300], [xx, 372]], w: 14 }));
    parts.push(capsule(xx, 316 + ((i * 37) % 44), { vertical: true }));
  }
  parts.push(`<path d="${new Pen().rect(452, 372, 176, 44).d}" ${HEAVY} fill="${GROUND}"/><path d="${new Pen().rect(452, 372, 176, 44).d}" fill="url(#${ids(uid).hatch})" opacity=".7"/>`);
  parts.push(T({ x: 420, y: 340, size: 34, weight: 600, fill: C.ink, anchor: "end" }, "Pull requests"));
  parts.push(chip(420, 384, `${n.pushes} ${n.pushes === 1 ? "push" : "pushes"}`, { size: 24, anchor: "end" }));

  // The jobs that ran no tests: a bundle down the left.
  parts.push(pipe({ uid, pts: [[x, 470], [180, 470], [180, 1250], [x, 1250]], radii: [44, 44], w: 28, bundle: 5 }));
  parts.push(T({ x: 222, y: 548, lines: ["Jobs that ran", "no tests"], leading: 1.2, ...LABEL }));
  parts.push(chip(222, 636, n.nontest, { size: 24 }));

  // The Turbo path: dashed, teal, round the right.
  parts.push(pipe({ uid, pts: [[x, 880], [1000, 880], [1000, 1320], [x, 1320]], radii: [44, 44], w: 28, tone: "teal", dashed: true, flow: true }));

  // The line itself.
  parts.push(pipe({ uid, pts: [[x, 416], [x, 1366]], w: 34 }));
  parts.push(tee(x, 470), tee(x, 880, 24), tee(x, 1250), tee(x, 1320, 24));

  // Waiting for a machine.
  parts.push(`<path d="M${x + 22} 580H618" ${MEDIUM}/>`);
  parts.push(handwheel(640, 580, 22));
  parts.push(valveMark(x, 580, 22, { tone: C.ember, vertical: true }));
  parts.push(T({ x: 690, y: 566, lines: ["Waiting for", "a machine"], leading: 1.2, ...LABEL }));
  parts.push(chip(690, 654, `${n.machine} of the wait`, { tone: "ember", size: 24 }));

  // The steps before the tests.
  parts.push(flange(x, 730, 34, true), flange(x, 820, 34, true));
  parts.push(T({ x: 222, y: 760, lines: ["Steps before", "the tests"], leading: 1.2, ...LABEL }));
  parts.push(chip(222, 848, n.setup, { size: 24 }));

  // Akatheon Turbo, above its path.
  parts.push(T({ x: 1030, y: 790, anchor: "end", ...LABEL }, "With Akatheon Turbo"));
  parts.push(chip(1030, 836, "Only the tests a change can reach", { tone: "teal", size: 20, anchor: "end" }));

  // The test steps.
  parts.push(tank({ x: 450, y: 930, w: 180, h: 270, uid, cols: 4, rows: 7, vertical: true }));
  parts.push(T({ x: 680, y: 990, ...LABEL }, "Test steps"));
  parts.push(chip(680, 1036, `${n.tests} of the wait`, { size: 22 }));

  // The gate and the seal on the Turbo path.
  parts.push(valveMark(1000, 1110, 20, { tone: C.teal, vertical: true }));
  parts.push(`<path d="M978 1110H952" ${MEDIUM}/>`);
  parts.push(handwheel(932, 1110, 20));
  parts.push(seal(790, 1320, 46));
  parts.push(T({ x: 790, y: 1408, size: 28, weight: 600, fill: C.verified, anchor: "middle" }, "Signed receipt"));

  // The last check.
  parts.push(stop(x, 1400));
  parts.push(T({ x: 486, y: 1392, anchor: "end", ...LABEL }, "Last check"));
  parts.push(chip(486, 1438, `${n.median} median`, { tone: "ember", size: 24, anchor: "end" }));
  return parts.join("");
}

/** Both sheets, the wide one for screens from a small tablet up and the tall one for a phone. */
export function pathFigure(summary) {
  const n = figureNumbers(summary);
  const title = "Where a pull request waits, along the slowest path of every push measured";
  const desc = `${n.pushes} pushes measured. Of the wait on their slowest paths, ${n.machine} was waiting for a machine, ${n.setup} the steps before the tests, ${n.tests} the test steps, and ${n.nontest} jobs that ran no tests. The median wait to the last check was ${n.median}. A dashed path shows Akatheon Turbo: only the tests a change can reach run, with a signed receipt.`;
  return `<div class="fig-wide">${sheet({ uid: "fw", w: 1920, h: 1040, title, desc }, wide(n, "fw"))}</div><div class="fig-tall">${sheet({ uid: "ft", w: 1080, h: 1520, title, desc }, tall(n, "ft"))}</div>`;
}

/* Small engraved marks for the findings, one per kind, 64 units square. */
const G = (body) => `<svg class="glyph" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" fill="none">${body}</svg>`;
const W = `stroke="${C.ink}" stroke-opacity=".75" stroke-width="1.8"`;
export const GLYPHS = {
  tail: G(`<path d="M4 22H60M4 42H60" ${W}/><path d="M4 26H60M4 38H60" stroke="${C.ink}" stroke-opacity=".25"/>${[16, 32, 48].map((cx) => `<rect x="${cx - 7}" y="27" width="14" height="10" rx="5" stroke="${C.ember}" stroke-width="1.8" fill="${C.sheet}"/>`).join("")}`),
  tests: G(`<path d="M18 14H46A14 14 0 0 1 46 50H18A14 14 0 0 1 18 14Z" ${W} fill="${C.sheet}"/>${[0, 1, 2].map((c) => [0, 1].map((r) => `<rect x="${20 + c * 9}" y="${23 + r * 10}" width="7" height="8" stroke="${C.ink}" stroke-opacity=".5" stroke-width="1.2"/>`).join("")).join("")}`),
  machines: G(`<path d="M32 30V16" ${W}/><circle cx="32" cy="12" r="8" stroke="${C.brass}" stroke-width="2"/><path d="M4 38H20M44 38H60" ${W}/><path d="M18 28L32 38L18 48ZM46 28L32 38L46 48Z" stroke="${C.ember}" stroke-width="2" stroke-linejoin="round" fill="${C.sheet}"/>`),
  failures: G(`<path d="M4 24H24L27 30L23 36L26 40H4M60 24H40L37 29L41 34L38 40H60" ${W} stroke-linejoin="round"/><path d="M29 18L32 24M35 46L32 52M28 50L30 47" stroke="${C.crimson}" stroke-width="2" stroke-linecap="round"/>`),
  reruns: G(`<path d="M8 20H40A14 14 0 0 1 40 48H22" ${W}/><path d="M8 28H40A6 6 0 0 1 40 40H22" stroke="${C.ink}" stroke-opacity=".35"/><path d="M26 36L18 44L26 52" stroke="${C.ember}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`),
  nontest: G(`<path d="M4 20H60M4 44H60" ${W}/><path d="M4 26H60M4 32H60M4 38H60" stroke="${C.ink}" stroke-opacity=".4"/>`),
  // A gauge reading green over a pipe that leaks: the check passes while the test fails.
  falsegreen: G(`<path d="M4 46H60" ${W}/><path d="M4 52H60" stroke="${C.ink}" stroke-opacity=".3"/><circle cx="32" cy="24" r="16" ${W} fill="${C.sheet}"/><path d="M32 24L42 16" stroke="${C.verified}" stroke-width="2.2" stroke-linecap="round"/><path d="M22 34A14 14 0 0 1 20 22" stroke="${C.ink}" stroke-opacity=".3"/><path d="M38 54V60M44 52L47 58M32 55V61" stroke="${C.crimson}" stroke-width="2" stroke-linecap="round"/>`),
  // A test capsule breaks before the joint, and the line after it reads green.
  piped: G(`<path d="M4 32H12M28 32H36M44 32H60" ${W}/><rect x="10" y="22" width="20" height="20" rx="10" stroke="${C.crimson}" stroke-width="1.8" fill="${C.sheet}"/><path d="M16 28L24 36M24 28L16 36" stroke="${C.crimson}" stroke-width="1.8" stroke-linecap="round"/><path d="M36 24V40M44 24V40" ${W}/><path d="M50 20L54 24L60 15" stroke="${C.verified}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M36 48H44" stroke="${C.ink}" stroke-opacity=".35"/>`),
  // A gate left open toward the inside.
  prtarget: G(`<path d="M4 32H22M42 32H60" ${W}/><path d="M22 16V48M42 16V48" ${W}/><path d="M22 18L36 10V40L22 48" stroke="${C.crimson}" stroke-width="2" stroke-linejoin="round" fill="${C.sheet}"/>`),
  // The same capsule twice: one stopped, one through.
  flaky: G(`<path d="M4 20H60M4 44H60" stroke="${C.ink}" stroke-opacity=".35"/><rect x="8" y="12" width="20" height="16" rx="8" stroke="${C.crimson}" stroke-width="1.8" fill="${C.sheet}"/><path d="M14 16L22 24M22 16L14 24" stroke="${C.crimson}" stroke-width="1.8" stroke-linecap="round"/><rect x="36" y="36" width="20" height="16" rx="8" stroke="${C.verified}" stroke-width="1.8" fill="${C.sheet}"/><path d="M41 44L45 48L51 40" stroke="${C.verified}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M30 22C40 22 32 44 34 44" stroke="${C.ink}" stroke-opacity=".5" stroke-dasharray="3 3"/>`),
  // A change goes round the test tank through an open bypass.
  untested: G(`<path d="M4 44H20M44 44H60" ${W}/><rect x="20" y="36" width="24" height="18" rx="9" ${W} fill="${C.sheet}"/><path d="M27 41V49M32 41V49M37 41V49" stroke="${C.ink}" stroke-opacity=".4"/><path d="M12 44V26A8 8 0 0 1 20 18H44A8 8 0 0 1 52 26V44" stroke="${C.crimson}" stroke-width="2" stroke-dasharray="4 3"/><path d="M28 13L34 18L28 23" stroke="${C.crimson}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`),
  // A sieve in the line, and one bead that fell through.
  selector: G(`<path d="M4 24H60M4 40H60" ${W}/><path d="M32 18V46" stroke="${C.brass}" stroke-width="2.2" stroke-dasharray="4 3"/><circle cx="18" cy="32" r="5" stroke="${C.verified}" stroke-width="1.8" fill="${C.sheet}"/><circle cx="46" cy="32" r="5" stroke="${C.verified}" stroke-width="1.8" fill="${C.sheet}"/><path d="M32 46V52" stroke="${C.crimson}" stroke-width="1.8"/><circle cx="32" cy="57" r="4.5" stroke="${C.crimson}" stroke-width="1.8" fill="${C.sheet}"/>`),
  // A section taken out of the pipe, its flanges left open.
  removed: G(`<path d="M4 26H20M4 40H20M44 26H60M44 40H60" ${W}/><path d="M20 20V46M44 20V46" ${W}/><path d="M24 26H40M24 40H40" stroke="${C.ember}" stroke-width="1.8" stroke-dasharray="3 3"/><path d="M27 54H37" stroke="${C.ember}" stroke-width="2.2" stroke-linecap="round"/>`),
  // A valve shut and tagged out.
  skips: G(`<path d="M4 40H20M44 40H60" ${W}/><path d="M20 30L32 40L20 50ZM44 30L32 40L44 50Z" ${W} stroke-linejoin="round" fill="${C.sheet}"/><path d="M32 40V22" ${W}/><path d="M22 22H42" stroke="${C.brass}" stroke-width="2.4" stroke-linecap="round"/><path d="M42 22L50 14" stroke="${C.ink}" stroke-opacity=".5"/><rect x="46" y="4" width="12" height="13" rx="2" stroke="${C.ember}" stroke-width="1.8" fill="${C.sheet}"/>`),
  // One wide pipe that takes most of the flow beside a narrow one.
  macos: G(`<path d="M4 14H60M4 38H60" ${W}/><path d="M12 26H50" stroke="${C.ember}" stroke-width="2" stroke-linecap="round"/><path d="M44 20L51 26L44 32" stroke="${C.ember}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 48H60M4 54H60" stroke="${C.ink}" stroke-opacity=".45" stroke-width="1.4"/>`),
  // A gauge against its limit mark.
  play16k: G(`<circle cx="32" cy="34" r="22" ${W} fill="${C.sheet}"/>${[210, 240, 270, 300, 330].map((d) => { const a = (d * Math.PI) / 180; return `<path d="M${(32 + Math.cos(a) * 18).toFixed(1)} ${(34 + Math.sin(a) * 18).toFixed(1)}L${(32 + Math.cos(a) * 14).toFixed(1)} ${(34 + Math.sin(a) * 14).toFixed(1)}" stroke="${C.ink}" stroke-opacity=".5"/>`; }).join("")}<path d="M32 34L45 27" stroke="${C.ember}" stroke-width="2.2" stroke-linecap="round"/><path d="M47.6 25L53 22" stroke="${C.crimson}" stroke-width="2.6" stroke-linecap="round"/><circle cx="32" cy="34" r="3" fill="${C.ink}"/>`),
  // The older capsule still running behind the one that replaced it.
  superseded: G(`<path d="M4 18H60M4 46H60" ${W}/><rect x="34" y="24" width="22" height="16" rx="8" stroke="${C.verified}" stroke-width="1.8" fill="${C.sheet}"/><rect x="8" y="24" width="22" height="16" rx="8" stroke="${C.ember}" stroke-width="1.8" stroke-dasharray="4 3" fill="${C.sheet}"/><path d="M14 54H46M41 50L46 54L41 58" stroke="${C.ember}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  // A tag on a loose bolt.
  unpinned: G(`<path d="M12 14H38L54 30L38 46H12Z" ${W} stroke-linejoin="round" fill="${C.sheet}"/><circle cx="22" cy="30" r="5" stroke="${C.brass}" stroke-width="2"/><path d="M27 30H34" stroke="${C.ink}" stroke-opacity=".4"/><path d="M50 50L58 58" stroke="${C.ember}" stroke-width="2" stroke-linecap="round"/>`),
};
