import { readFileSync } from "node:fs";

/**
 * Akatheon Turbo's look, for the pages this kit writes: the site's paper ground, its faces (Fraunces, Geist, Geist Mono,
 * embedded so a report opens offline) and the engraved drawing parts of its articles (pipes, flanges, the seal, the brass
 * handwheel). Every page and drawing here takes its colours from this file.
 */

/* The site's paper colours (turbo.akatheon.com in its light ground). */
export const C = {
  head: "#0a0c0f",
  paper: "#f5f1e8",
  sheet: "#fcfaf4",
  band: "#efe9dc",
  sunken: "#ece7da",
  hair: "#e0d9c8",
  ink: "#13122a",
  ink2: "#26243c",
  mute: "#4a4762",
  faint: "#5d5a72",
  verified: "#0a6b57",
  teal: "#0c7d66",
  ember: "#a4441a",
  crimson: "#b3261e",
  brass: "#8a6208",
  signal: "#4b3bb8",
  metal1: "#d9d1bf",
  metalEdge: "#8f846c",
};

const FONT_DIR = new URL("../../assets/fonts/", import.meta.url);
let faces = null;

/** The three faces as data, so the page loads nothing from the network. A missing file falls back to the system face. */
export function fontFaces() {
  if (faces !== null) return faces;
  const face = (family, file, style, weight) => {
    try {
      const data = readFileSync(new URL(file, FONT_DIR)).toString("base64");
      return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${data}) format("woff2");font-style:${style};font-weight:${weight};font-display:block}`;
    } catch {
      return "";
    }
  };
  faces = [
    face("Fraunces", "Fraunces-Variable.woff2", "normal", "300 500"),
    face("Fraunces", "Fraunces-Italic-Variable.woff2", "italic", "300 500"),
    face("Geist", "Geist-Variable.woff2", "normal", "400 700"),
    face("Geist Mono", "GeistMono-Variable.woff2", "normal", "400 600"),
  ].join("\n");
  return faces;
}

export const FONT = {
  serif: `"Fraunces",Georgia,serif`,
  sans: `"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`,
  mono: `"Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`,
};

/** The page's base: tokens, faces, the paper, the brand bar, kickers, buttons and the drafting grid. */
export function baseCss() {
  return `${fontFaces()}
:root{color-scheme:light;--head:${C.head};--paper:${C.paper};--sheet:${C.sheet};--band:${C.band};--sunken:${C.sunken};--hair:${C.hair};--ink:${C.ink};--ink2:${C.ink2};--mute:${C.mute};--faint:${C.faint};--verified:${C.verified};--teal:${C.teal};--ember:${C.ember};--crimson:${C.crimson};--brass:${C.brass};--signal:${C.signal};--metal1:${C.metal1};--metal-edge:${C.metalEdge};--line:rgb(19 18 42/.1);--rule:rgb(19 18 42/.18);--blueprint:rgb(19 18 42/.055);--shadow:rgb(70 58 24/.14);--serif:${FONT.serif};--sans:${FONT.sans};--mono:${FONT.mono}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink2);font:16px/1.6 var(--sans);font-feature-settings:"kern"}
::selection{background:rgb(12 125 102/.22);color:var(--ink)}
a{color:var(--verified);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.2em}
a:hover{color:var(--ink)}
:focus-visible{outline:2px solid var(--teal);outline-offset:3px;border-radius:4px}
h1,h2,h3{font-family:var(--serif);color:var(--ink);font-optical-sizing:auto;font-feature-settings:"kern","liga";margin:0}
h1,h2{font-weight:380;letter-spacing:-.026em}
h3{font-weight:440;letter-spacing:-.012em}
.lit{font-family:var(--serif);font-style:italic;color:var(--verified);letter-spacing:-.02em}
.lit-ember{font-family:var(--serif);font-style:italic;color:var(--ember);letter-spacing:-.02em}
.kicker{display:flex;align-items:center;gap:10px;margin:0;font:500 12px/1.3 var(--mono);letter-spacing:.2em;text-transform:uppercase;color:var(--verified)}
.kicker.brass{color:var(--brass)}
.bolt{position:relative;display:inline-grid;place-items:center;width:12px;height:12px;flex:none;border-radius:999px;border:1px solid var(--metal-edge);background:var(--metal1)}
.bolt::after{content:"";width:6px;height:1px;background:var(--metal-edge)}
.grid-bg{background-image:linear-gradient(to right,var(--blueprint) 1px,transparent 1px),linear-gradient(to bottom,var(--blueprint) 1px,transparent 1px),linear-gradient(to right,rgb(19 18 42/.025) 1px,transparent 1px),linear-gradient(to bottom,rgb(19 18 42/.025) 1px,transparent 1px);background-size:64px 64px,64px 64px,16px 16px,16px 16px}
.bar-top{background:var(--head);color:#d7dce4}
.bar-top .in{display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px}
.brand{display:inline-flex;align-items:center;gap:12px;color:#fff;text-decoration:none}
.brand:hover{color:#fff}
.brand svg{display:block}
.brand .tag{font:500 10.5px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:#d7dce4;border:1px solid rgb(255 255 255/.28);border-radius:5px;padding:5px 7px}
.bar-top .ro{font-size:13px;color:#aeb6c2;text-align:right}
.btn{display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 22px;border-radius:999px;font:500 15px/1 var(--sans);letter-spacing:-.01em;text-decoration:none;white-space:nowrap}
.btn svg{flex:none}
.btn-primary{background:var(--ink);color:var(--sheet);box-shadow:0 10px 30px -14px rgb(19 18 42/.18)}
.btn-primary:hover{background:#2c2a52;color:var(--sheet);box-shadow:0 12px 32px -12px rgb(19 18 42/.18),0 0 0 4px rgb(12 125 102/.14)}
.btn-glass{border:1px solid rgb(19 18 42/.24);color:var(--ink);background:transparent}
.btn-glass:hover{background:rgb(19 18 42/.045);border-color:rgb(19 18 42/.48);color:var(--ink)}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--rule);border-radius:999px;padding:3px 10px;font:500 12.5px/1.4 var(--mono);color:var(--ink2);background:transparent;white-space:nowrap}
.chip.ok{border-color:rgb(12 125 102/.45);background:rgb(12 125 102/.07);color:var(--verified)}
.chip.bad{border-color:rgb(179 38 30/.4);background:rgb(179 38 30/.06);color:var(--crimson)}
.chip.held{border-color:rgb(164 68 26/.42);background:rgb(164 68 26/.06);color:var(--ember)}`;
}

/** An arrow for a button, drawn inline. */
export const ARROW = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h9.5M8.5 4l4 4-4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* Akatheon's logo (the brand kit's Swift seal and the outlined word), so it needs no font and no file. */
const AURORA = ["#c4b5ff", "#7cc4ff", "#4ef0c8"];
const SEAL_PATHS = {
  swoosh: "M18.4 27.9C22.8 25.6 28.6 24.6 34.6 20.9 31.4 25.9 26.4 28.2 20.8 28.9 19.8 29 19 28.7 18.4 27.9Z",
  left: "M14.6 31.4C18.6 27.2 21.8 21.4 24 13.8 24.8 19 23.6 24.6 20.2 29.6 18.8 31.6 16.6 32.2 14.6 31.4Z",
  right: "M24 13.8C25.8 19.8 28.4 25.8 32.8 30.6 30.2 31.4 27.6 30.4 26.2 28 24.6 25.2 24 19.8 24 13.8Z",
};
const TICKS = Array.from({ length: 24 }, (_, i) => i * 15);
export const WORD_PATH =
  "M44.36 25.8 49.33 11.2H53.97L59.1 25.8H56.17L51.84 13.14L52.85 13.58H50.35L51.4 13.14L47.2 25.8ZM47.84 21.93 48.73 19.53H54.65L55.54 21.93ZM68.24 25.8 64.6 20.73H62.98L67.59 14.94H70.5L66.23 20.28L66.3 18.89L71.38 25.8ZM60.64 25.8V11.2H63.42V25.8ZM78.99 25.8V22.58H78.53V19Q78.53 18.07 78.07 17.61Q77.61 17.14 76.66 17.14Q76.16 17.14 75.46 17.16Q74.76 17.18 74.05 17.21Q73.34 17.24 72.78 17.28V14.92Q73.24 14.88 73.81 14.85Q74.39 14.81 75 14.8Q75.62 14.78 76.16 14.78Q77.83 14.78 78.94 15.23Q80.06 15.67 80.62 16.61Q81.19 17.55 81.19 19.07V25.8ZM75.49 26.08Q74.31 26.08 73.43 25.67Q72.54 25.25 72.05 24.47Q71.56 23.68 71.56 22.58Q71.56 21.39 72.15 20.63Q72.73 19.86 73.8 19.49Q74.87 19.11 76.31 19.11H78.83V20.77H76.27Q75.32 20.77 74.81 21.24Q74.3 21.7 74.3 22.45Q74.3 23.19 74.81 23.65Q75.32 24.1 76.27 24.1Q76.85 24.1 77.34 23.89Q77.84 23.68 78.17 23.18Q78.49 22.67 78.53 21.78L79.21 22.56Q79.11 23.7 78.66 24.48Q78.21 25.26 77.42 25.67Q76.63 26.08 75.49 26.08ZM88.49 25.94Q86.99 25.94 86.02 25.55Q85.05 25.16 84.58 24.24Q84.1 23.31 84.1 21.73L84.11 11.88H86.71L86.7 21.9Q86.7 22.7 87.13 23.13Q87.56 23.56 88.36 23.56H90.06V25.94ZM82.38 16.98V14.94H90.06V16.98ZM92 25.8V11.2H94.78V19.72H94.3Q94.3 18.09 94.72 16.95Q95.13 15.8 95.97 15.2Q96.8 14.6 98.07 14.6H98.19Q100.05 14.6 101.02 15.89Q101.98 17.17 101.98 19.61V25.8H99.2V19.34Q99.2 18.31 98.61 17.71Q98.01 17.1 97.05 17.1Q96.03 17.1 95.41 17.77Q94.78 18.44 94.78 19.53V25.8ZM109.42 26.18Q108.02 26.18 106.97 25.7Q105.92 25.22 105.23 24.42Q104.54 23.61 104.19 22.61Q103.84 21.61 103.84 20.56V20.18Q103.84 19.1 104.19 18.1Q104.54 17.09 105.23 16.3Q105.91 15.5 106.94 15.03Q107.96 14.56 109.3 14.56Q111.06 14.56 112.25 15.34Q113.43 16.11 114.03 17.36Q114.64 18.6 114.64 20.04V21.05H105.02V19.35H112.89L112.04 20.18Q112.04 19.14 111.74 18.4Q111.43 17.66 110.83 17.26Q110.22 16.86 109.3 16.86Q108.37 16.86 107.73 17.29Q107.09 17.71 106.77 18.5Q106.44 19.28 106.44 20.38Q106.44 21.41 106.75 22.2Q107.07 22.99 107.73 23.44Q108.39 23.88 109.42 23.88Q110.43 23.88 111.07 23.47Q111.71 23.06 111.89 22.47H114.45Q114.22 23.58 113.53 24.42Q112.85 25.26 111.81 25.72Q110.76 26.18 109.42 26.18ZM121.77 26.18Q120.34 26.18 119.24 25.72Q118.14 25.26 117.38 24.48Q116.62 23.69 116.23 22.69Q115.84 21.69 115.84 20.6V20.18Q115.84 19.07 116.25 18.06Q116.65 17.04 117.42 16.26Q118.19 15.47 119.29 15.02Q120.39 14.56 121.77 14.56Q123.16 14.56 124.25 15.02Q125.35 15.47 126.12 16.26Q126.89 17.04 127.3 18.06Q127.7 19.07 127.7 20.18V20.6Q127.7 21.69 127.31 22.69Q126.92 23.69 126.16 24.48Q125.4 25.26 124.3 25.72Q123.2 26.18 121.77 26.18ZM121.77 23.8Q122.79 23.8 123.49 23.36Q124.19 22.91 124.56 22.14Q124.92 21.36 124.92 20.39Q124.92 19.39 124.55 18.62Q124.17 17.84 123.47 17.39Q122.76 16.94 121.77 16.94Q120.79 16.94 120.08 17.39Q119.37 17.84 119 18.62Q118.62 19.39 118.62 20.39Q118.62 21.36 118.99 22.14Q119.35 22.91 120.06 23.36Q120.76 23.8 121.77 23.8ZM129.74 25.8V14.94H131.94V19.6H131.74Q131.74 17.95 132.18 16.84Q132.61 15.73 133.48 15.17Q134.36 14.6 135.65 14.6H135.77Q137.72 14.6 138.72 15.86Q139.72 17.11 139.72 19.59V25.8H136.94V19.34Q136.94 18.34 136.37 17.72Q135.79 17.1 134.79 17.1Q133.77 17.1 133.15 17.74Q132.52 18.37 132.52 19.42V25.8Z";

/** The whole logo, seal and word, `height` pixels tall, its A and word in `ink`. `id` keeps its gradient apart from others. */
export function logo({ ink = "#ffffff", height = 30, id = "au" } = {}) {
  const width = Math.round((height * 145.12) / 38);
  const ticks = TICKS.map((deg) => `<line x1="24" y1="3.6" x2="24" y2="6.4" stroke="url(#${id})" stroke-width="1.3" stroke-linecap="round" transform="rotate(${deg} 24 24)"/>`).join("");
  return `<svg width="${width}" height="${height}" viewBox="0 0 145.12 38" fill="none" role="img" aria-label="Akatheon"><defs><linearGradient id="${id}" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse"><stop stop-color="${AURORA[0]}"/><stop offset=".5" stop-color="${AURORA[1]}"/><stop offset="1" stop-color="${AURORA[2]}"/></linearGradient></defs><g transform="translate(4 4) scale(.625)"><circle cx="24" cy="24" r="22.25" stroke="url(#${id})" stroke-width="1.6"/>${ticks}<circle cx="24" cy="24" r="15.5" fill="url(#${id})" fill-opacity=".14" stroke="url(#${id})" stroke-width="1.6"/><path d="${SEAL_PATHS.swoosh}" fill="url(#${id})"/><path d="${SEAL_PATHS.left}" fill="${ink}"/><path d="${SEAL_PATHS.right}" fill="${ink}"/></g><path d="${WORD_PATH}" fill="${ink}"/></svg>`;
}

/** The brand bar across the top of a page: the logo, the tool's name in a chip, and a line on the right. */
export function brandBar({ site, tag, right }) {
  return `<header class="bar-top"><div class="wrap in"><a class="brand" href="${site}">${logo({ height: 30, id: "au-top" })}<span class="tag">${tag}</span></a><div class="ro">${right}</div></div></header>`;
}

/* ------------------------------------------------------------------------------------------------------------------
 * The drawing parts: engraved section drawings in the site's article idiom. Line work in ink at three weights, hatching
 * where a pipe or a wall is cut, brass only on what turns, teal only on work that is verified, ember only on what is held.
 * ---------------------------------------------------------------------------------------------------------------- */

const INK = C.ink;
const TEAL = C.teal;
const BRASS = C.brass;
const EMBER = C.ember;
export const GROUND = C.sheet;

export const HEAVY = `stroke="${INK}" stroke-opacity=".8" stroke-width="2.4"`;
export const MEDIUM = `stroke="${INK}" stroke-opacity=".6" stroke-width="1.5"`;
export const FINE = `stroke="${INK}" stroke-opacity=".42" stroke-width="1"`;

/** Two decimals, so every render draws the same digits. */
export const f = (n) => String(Math.round(n * 100) / 100);

/** A path builder: rectangles, lines and ticks into one `d`. */
export class Pen {
  constructor() {
    this.parts = [];
  }
  rect(x, y, w, h) {
    this.parts.push(`M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`);
    return this;
  }
  line(x1, y1, x2, y2) {
    this.parts.push(`M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`);
    return this;
  }
  h(x, y, len) {
    this.parts.push(`M${f(x)} ${f(y)}h${f(len)}`);
    return this;
  }
  v(x, y, len) {
    this.parts.push(`M${f(x)} ${f(y)}v${f(len)}`);
    return this;
  }
  get d() {
    return this.parts.join("");
  }
}

/**
 * A pipe's line, offset sideways by `d` (positive is to the left of travel), through axis-aligned runs joined by round
 * bends of the given radii. Offset lines of the same route stay parallel through every bend.
 */
export function route(pts, radii, d) {
  const dirs = pts.slice(1).map((p, i) => {
    const dx = p[0] - pts[i][0];
    const dy = p[1] - pts[i][1];
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  });
  const normal = (v) => [v[1], -v[0]];
  const off = (p, v) => [p[0] + d * normal(v)[0], p[1] + d * normal(v)[1]];
  const start = off(pts[0], dirs[0]);
  let path = `M${f(start[0])} ${f(start[1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = dirs[i - 1];
    const b = dirs[i];
    const r = radii[i - 1] ?? 0;
    const left = a[0] * b[1] - a[1] * b[0] < 0;
    const rr = left ? r - d : r + d;
    const t1 = off([pts[i][0] - a[0] * r, pts[i][1] - a[1] * r], a);
    const t2 = off([pts[i][0] + b[0] * r, pts[i][1] + b[1] * r], b);
    path += `L${f(t1[0])} ${f(t1[1])}A${f(rr)} ${f(rr)} 0 0 ${left ? 0 : 1} ${f(t2[0])} ${f(t2[1])}`;
  }
  const end = off(pts[pts.length - 1], dirs[dirs.length - 1]);
  return `${path}L${f(end[0])} ${f(end[1])}`;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One line of text, or several (`lines`) at a fixed leading. */
export function T({ x, y, size = 28, weight = 500, font = "sans", fill = INK, anchor = "start", tracking, italic, upper, lines, leading = 1.25, rotate }, text = "") {
  const style = [`font-family:${FONT[font].replace(/"/g, "'")}`, tracking ? `letter-spacing:${tracking}em` : "", upper ? "text-transform:uppercase" : ""].filter(Boolean).join(";");
  const body = lines ? lines.map((line, i) => `<tspan x="${f(x)}" dy="${i === 0 ? 0 : f(size * leading)}">${esc(line)}</tspan>`).join("") : esc(text);
  return `<text x="${f(x)}" y="${f(y)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}"${italic ? ` font-style="italic"` : ""}${rotate ? ` transform="rotate(${rotate} ${f(x)} ${f(y)})"` : ""} style="${style}">${body}</text>`;
}

/** Roughly how wide a line of text sets, for laying out chips and labels: Geist and Geist Mono at a given size. */
export const textWidth = (text, size, font = "sans") => String(text).length * size * (font === "mono" ? 0.6 : 0.54);

/** Pattern ids for one sheet. */
export function ids(uid) {
  return { hatch: `${uid}-hatch`, hatchDense: `${uid}-hatch-dense`, ember: `${uid}-hatch-ember`, teal: `${uid}-hatch-teal`, mark: `${uid}-mark`, title: `${uid}-title`, desc: `${uid}-desc` };
}

/** One watermark: the seal (its rings, ticks and A, in ink alone) and the word beside it, 40 units tall. */
function mark(x, y) {
  const seal = 40 / 48;
  const word = 17 / 15.4;
  const ticks = TICKS.map((deg) => `<line x1="24" y1="3.6" x2="24" y2="6.4" stroke-width="1.3" stroke-linecap="round" transform="rotate(${deg} 24 24)"/>`).join("");
  return `<g transform="translate(${x} ${y})"><g transform="scale(${f(seal)})" stroke="${INK}" fill="none"><circle cx="24" cy="24" r="22.25" stroke-width="1.6"/>${ticks}<circle cx="24" cy="24" r="15.5" stroke-width="1.6"/><path d="${SEAL_PATHS.swoosh}${SEAL_PATHS.left}${SEAL_PATHS.right}" fill="${INK}" stroke="none"/></g><path d="${WORD_PATH}" fill="${INK}" transform="translate(52 11.5) scale(${f(word)}) translate(-44.2 -11)"/></g>`;
}

/**
 * The sheet: the ground, a tilted watermark at a few percent, a drafting border with registration corners, and the
 * drawing. `title` and `desc` are what a screen reader hears: the figure's data in words.
 */
export function sheet({ uid, w, h, title, desc, cls = "" }, body) {
  const id = ids(uid);
  const m = 28;
  const c = 34;
  const corners = new Pen().h(m, m, c).v(m, m, c).h(w - m - c, m, c).v(w - m, m, c).h(m, h - m, c).v(m, h - m - c, c).h(w - m - c, h - m, c).v(w - m, h - m - c, c);
  return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="${id.title} ${id.desc}" fill="none"><title id="${id.title}">${esc(title)}</title><desc id="${id.desc}">${esc(desc)}</desc><defs><pattern id="${id.hatch}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" stroke="${INK}" stroke-opacity=".3" stroke-width="1.1"/></pattern><pattern id="${id.hatchDense}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="${INK}" stroke-opacity=".5" stroke-width="1"/></pattern><pattern id="${id.ember}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${EMBER}" stroke-opacity=".55" stroke-width="1.4"/></pattern><pattern id="${id.teal}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${TEAL}" stroke-opacity=".45" stroke-width="1.4"/></pattern><pattern id="${id.mark}" width="600" height="320" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">${mark(24, 30)}${mark(324, 190)}</pattern></defs><rect width="${w}" height="${h}" fill="${GROUND}"/><rect width="${w}" height="${h}" fill="url(#${id.mark})" opacity=".03"/><rect x="${m + 10}" y="${m + 10}" width="${w - 2 * (m + 10)}" height="${h - 2 * (m + 10)}" ${FINE} stroke-opacity=".16"/><path d="${corners.d}" ${MEDIUM} stroke-opacity=".5"/>${body}</svg>`;
}

/** The sheet's kicker: mono caps in the verified colour, with the small machined bolt the site's kickers carry. */
export function kicker(x, y, text, size = 22) {
  return `<g><circle cx="${f(x + size * 0.32)}" cy="${f(y - size * 0.36)}" r="${f(size * 0.32)}" fill="${C.metal1}" stroke="${C.metalEdge}" stroke-width="1.4"/><path d="M${f(x + size * 0.14)} ${f(y - size * 0.36)}h${f(size * 0.36)}" stroke="${C.metalEdge}" stroke-width="1.4"/>${T({ x: x + size * 1.05, y, size, weight: 500, font: "mono", fill: C.verified, tracking: 0.13, upper: true }, text)}</g>`;
}

/**
 * A pipe along a route of axis-aligned runs: the ground inside, two walls, a fine inner wall, and its centre line.
 * `tone` fills the bore: teal for verified work, ember hatching for held work, ink hatching for work that runs.
 * `bundle` draws that many fine lines in the bore instead of the centre line: a bundle of work.
 */
export function pipe({ pts, radii = [], w = 26, tone = "none", uid, dashed = false, bundle = 0, flow = false }) {
  const id = ids(uid);
  const center = route(pts, radii, 0);
  const walls = `${route(pts, radii, w / 2)}${route(pts, radii, -w / 2)}`;
  const inner = `${route(pts, radii, w / 2 - 4)}${route(pts, radii, -w / 2 + 4)}`;
  const bore = tone === "teal" ? TEAL : tone === "ember" ? `url(#${id.ember})` : tone === "ink" ? `url(#${id.hatch})` : null;
  let core;
  if (tone === "teal") core = `<path d="${center}" stroke="${TEAL}" stroke-width="2.6" stroke-opacity=".9"/>${flow ? `<path d="${center}" stroke="${TEAL}" stroke-width="6" class="fig-flow"/>` : ""}`;
  else if (bundle > 0)
    core = `<path d="${Array.from({ length: bundle }, (_, i) => route(pts, radii, (i - (bundle - 1) / 2) * ((w - 10) / Math.max(1, bundle - 1)))).join("")}" ${FINE} stroke-opacity=".55"/>`;
  else core = `<path d="${center}" ${FINE} stroke-dasharray="14 4 2.5 4" stroke-opacity="${tone === "none" ? 0.32 : 0.5}"/>`;
  return `<g><path d="${center}" stroke="${GROUND}" stroke-width="${w}"/>${bore ? `<path d="${center}" stroke="${bore}" stroke-opacity="${tone === "teal" ? 0.16 : 1}" stroke-width="${w - 8}"/>` : ""}<path d="${walls}" ${HEAVY}${dashed ? ` stroke-dasharray="10 7"` : ""}/><path d="${inner}" ${FINE} stroke-opacity=".3"/>${core}</g>`;
}

/** A flange across a pipe: a straight run's joint, `w` the pipe's bore. */
export function flange(x, y, w = 26, vertical = false) {
  const d = vertical ? new Pen().rect(x - w / 2 - 6, y - 4, w + 12, 8) : new Pen().rect(x - 4, y - w / 2 - 6, 8, w + 12);
  const bolts = vertical ? new Pen().h(x - w / 2 - 3, y, 2).h(x + w / 2 + 1, y, 2) : new Pen().v(x, y - w / 2 - 3, 2).v(x, y + w / 2 + 1, 2);
  return `<g><path d="${d.d}" ${MEDIUM} fill="${GROUND}"/><path d="${bolts.d}" ${FINE} stroke-opacity=".7"/></g>`;
}

/** A tee where two pipes meet: a round body with an inner ring. */
export const tee = (cx, cy, r = 28) => `<g><circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" ${HEAVY} fill="${GROUND}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${r - 10}" ${FINE}/></g>`;

/** The seal a signed receipt stamps: a ring of ticks, an inner ring, and the teal diamond. */
export function seal(cx, cy, r) {
  const ticks = new Pen();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const long = i % 5 === 0;
    ticks.line(cx + (r - (long ? 11 : 7)) * Math.cos(a), cy + (r - (long ? 11 : 7)) * Math.sin(a), cx + (r - 2) * Math.cos(a), cy + (r - 2) * Math.sin(a));
  }
  const k = r * 0.38;
  return `<g><circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" ${HEAVY} fill="${GROUND}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${r - 14}" ${MEDIUM}/><path d="${ticks.d}" ${FINE} stroke-opacity=".6"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.56)}" ${FINE}/><path d="M${f(cx)} ${f(cy - k)}L${f(cx + k)} ${f(cy)}L${f(cx)} ${f(cy + k)}L${f(cx - k)} ${f(cy)}Z" stroke="${TEAL}" stroke-width="2.4" fill="${TEAL}" fill-opacity=".12"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.07)}" fill="${TEAL}"/></g>`;
}

/** A valve's handwheel seen face on, in brass: rim, hub and spokes. */
export function handwheel(cx, cy, r) {
  const spokes = new Pen();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    spokes.line(cx + r * 0.22 * Math.cos(a), cy + r * 0.22 * Math.sin(a), cx + (r - 3) * Math.cos(a), cy + (r - 3) * Math.sin(a));
  }
  return `<g><circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" stroke="${BRASS}" stroke-width="3" fill="${GROUND}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${r - 6}" stroke="${BRASS}" stroke-opacity=".5" stroke-width="1"/><path d="${spokes.d}" stroke="${BRASS}" stroke-width="2.2" stroke-linecap="round"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.22)}" stroke="${BRASS}" stroke-width="2" fill="${GROUND}"/></g>`;
}

/** A valve in a line, as a schematic shows it: two triangles point to point, filled when shut. */
export function valveMark(cx, cy, s = 18, { tone = INK, shut = false, vertical = false } = {}) {
  const d = vertical
    ? `M${f(cx - s * 0.7)} ${f(cy - s)}L${f(cx)} ${f(cy)}L${f(cx + s * 0.7)} ${f(cy - s)}ZM${f(cx - s * 0.7)} ${f(cy + s)}L${f(cx)} ${f(cy)}L${f(cx + s * 0.7)} ${f(cy + s)}Z`
    : `M${f(cx - s)} ${f(cy - s * 0.7)}L${f(cx)} ${f(cy)}L${f(cx - s)} ${f(cy + s * 0.7)}ZM${f(cx + s)} ${f(cy - s * 0.7)}L${f(cx)} ${f(cy)}L${f(cx + s)} ${f(cy + s * 0.7)}Z`;
  return `<path d="${d}" stroke="${tone}" stroke-width="2.2" stroke-linejoin="round" fill="${shut ? tone : GROUND}" fill-opacity="${shut ? 0.85 : 1}"/>`;
}

/** A small chip of text on the drawing: a rounded box with a mono label, in ink, teal or ember. */
export function chip(x, y, text, { tone = "ink", size = 20, anchor = "start" } = {}) {
  const width = textWidth(text, size, "mono") + size * 1.3;
  const height = size * 1.9;
  const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
  const stroke = tone === "teal" ? TEAL : tone === "ember" ? EMBER : INK;
  const fill = tone === "teal" ? C.verified : tone === "ember" ? EMBER : C.ink2;
  return `<g><rect x="${f(left)}" y="${f(y - height / 2)}" width="${f(width)}" height="${f(height)}" rx="${f(height / 2)}" stroke="${stroke}" stroke-opacity=".55" stroke-width="1.6" fill="${GROUND}"/><rect x="${f(left)}" y="${f(y - height / 2)}" width="${f(width)}" height="${f(height)}" rx="${f(height / 2)}" fill="${stroke}" fill-opacity=".07"/>${T({ x: left + width / 2, y: y + size * 0.36, size, font: "mono", weight: 500, fill, anchor: "middle" }, text)}</g>`;
}

/** A pull request on its way in: a small capsule. */
export function capsule(x, y, { vertical = false, tone = INK } = {}) {
  const w = vertical ? 14 : 30;
  const h = vertical ? 30 : 14;
  return `<g><rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${w}" height="${h}" rx="7" stroke="${tone}" stroke-opacity=".75" stroke-width="1.6" fill="${GROUND}"/><circle cx="${f(x)}" cy="${f(y)}" r="2.4" fill="${tone}" fill-opacity=".75"/></g>`;
}

/** A vessel cut open, its cells hatched: the test steps. Horizontal unless `vertical`. */
export function tank({ x, y, w, h, uid, cols, rows, vertical = false }) {
  const id = ids(uid);
  const cells = new Pen();
  let shell;
  let inner;
  let saddles;
  if (!vertical) {
    const r = h / 2;
    const cw = (w - 2 * r - 20) / cols;
    const ch = (h - 40) / rows;
    for (let c = 0; c < cols; c++) for (let k = 0; k < rows; k++) cells.rect(x + r + 10 + c * cw + 2, y + 20 + k * ch + 2, cw - 4, ch - 4);
    shell = `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`;
    inner = `M${f(x + r)} ${f(y + 9)}H${f(x + w - r)}A${f(r - 9)} ${f(r - 9)} 0 0 1 ${f(x + w - r)} ${f(y + h - 9)}H${f(x + r)}A${f(r - 9)} ${f(r - 9)} 0 0 1 ${f(x + r)} ${f(y + 9)}Z`;
    saddles = new Pen().rect(x + r * 0.9, y + h, 18, 18).rect(x + w - r * 0.9 - 18, y + h, 18, 18).h(x + r * 0.9 - 14, y + h + 18, 46).h(x + w - r * 0.9 - 32, y + h + 18, 46);
  } else {
    const r = w / 2;
    const cw = (w - 40) / cols;
    const ch = (h - 2 * r - 20) / rows;
    for (let c = 0; c < cols; c++) for (let k = 0; k < rows; k++) cells.rect(x + 20 + c * cw + 2, y + r + 10 + k * ch + 2, cw - 4, ch - 4);
    shell = `M${f(x)} ${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}Z`;
    inner = `M${f(x + 9)} ${f(y + r)}A${f(r - 9)} ${f(r - 9)} 0 0 1 ${f(x + w - 9)} ${f(y + r)}V${f(y + h - r)}A${f(r - 9)} ${f(r - 9)} 0 0 1 ${f(x + 9)} ${f(y + h - r)}Z`;
    saddles = new Pen().rect(x - 18, y + r * 0.9, 18, 18).rect(x - 18, y + h - r * 0.9 - 18, 18, 18).v(x - 18, y + r * 0.9 - 14, 46).v(x - 18, y + h - r * 0.9 - 32, 46);
  }
  return `<g><path d="${saddles.d}" ${MEDIUM} fill="${GROUND}"/><path d="${shell}" ${HEAVY} fill="${GROUND}"/><path d="${shell}${inner}" fill="url(#${id.hatchDense})" fill-rule="evenodd" opacity=".5"/><path d="${inner}" ${MEDIUM}/><path d="${cells.d}" fill="url(#${id.hatch})"/><path d="${cells.d}" stroke="${INK}" stroke-opacity=".45" stroke-width="1.1"/></g>`;
}

/** The gate: a valve body in section, its bonnet, and its brass handwheel face on. */
export function gate(cx, cy, uid, s = 1) {
  const id = ids(uid);
  const a = 80 * s;
  const b = 55 * s;
  const body = `M${f(cx - a)} ${f(cy - b + 15 * s)}Q${f(cx - a)} ${f(cy - b)} ${f(cx - a + 18 * s)} ${f(cy - b)}H${f(cx + a - 18 * s)}Q${f(cx + a)} ${f(cy - b)} ${f(cx + a)} ${f(cy - b + 15 * s)}V${f(cy + b - 15 * s)}Q${f(cx + a)} ${f(cy + b)} ${f(cx + a - 18 * s)} ${f(cy + b)}H${f(cx - a + 18 * s)}Q${f(cx - a)} ${f(cy + b)} ${f(cx - a)} ${f(cy + b - 15 * s)}Z`;
  return `<g><path d="${new Pen().rect(cx - 30 * s, cy - b - 23 * s, 60 * s, 23 * s).d}" ${MEDIUM} fill="${GROUND}"/><path d="${new Pen().rect(cx - 44 * s, cy - b - 29 * s, 88 * s, 8 * s).d}" ${MEDIUM} fill="${GROUND}"/><path d="${body}" ${HEAVY} fill="${GROUND}"/><path d="${body}" fill="url(#${id.hatch})" opacity=".6"/>${handwheel(cx, cy, 38 * s)}</g>`;
}

/** The end of the line: a round stop with a check cut into it. */
export function stop(cx, cy, r = 34) {
  return `<g><circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" ${HEAVY} fill="${GROUND}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${r - 9}" ${FINE}/><path d="M${f(cx - r * 0.36)} ${f(cy + r * 0.02)}L${f(cx - r * 0.08)} ${f(cy + r * 0.3)}L${f(cx + r * 0.4)} ${f(cy - r * 0.3)}" stroke="${INK}" stroke-opacity=".8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>`;
}
