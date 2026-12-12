import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { duration, percent } from "../core/format.mjs";
import { gradeCheckup } from "../core/grade.mjs";
import { C, FONT, fontFaces, logo } from "./brand.mjs";

/**
 * The checkup on one card, 1200 by 630 (the size link previews use), in the report's look: the grade, the median wait,
 * three measured figures, and how to run your own. Standalone, it carries its own typefaces; inline in the report it
 * uses the page's. It names the repository, so it is the person's to share or not.
 */
export const CARD = { w: 1200, h: 630 };

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const toneOf = (letter) => (letter === "A" || letter === "B" ? C.verified : letter === "C" ? C.brass : C.ember);

/** The three figures under the headline: the slowest tenth, the test share, and the sharpest thing found. */
function figures(s, grade) {
  // Nothing measured: the card shows what the workflow files allow, the one thing read without a finished push.
  if (s.wait.n === 0) {
    const w = s.workflows;
    const out = [{ value: String(s.window?.runsRead ?? 0), label: ["pull-request runs", "read, none finished"] }];
    if (w?.checked) {
      out.push({ value: String(w.files), label: ["workflow files", "read"] });
      const pinned = new Set((w.lockfile ? [] : w.hits.filter((h) => h.kind === "unpinned")).map((h) => h.action)).size;
      if (grade.falseGreen > 0) out.push({ value: String(grade.falseGreen), label: ["test steps pass", "when tests fail"], ember: true });
      else out.push({ value: String(pinned), label: ["third-party actions", "pinned to a tag"], ember: pinned > 0 });
    }
    return out;
  }
  // Each label is two short lines, so three columns fit left of the seal at any figure's width.
  const out = [{ value: duration(s.wait.p90), label: ["the slowest 10%", "waited at least"] }];
  if (s.testShare !== null) out.push({ value: percent(s.testShare), label: ["of the wait was", "test steps"] });
  const flaky = s.flaky?.jobs?.length ?? 0;
  const falseGreen = grade.falseGreen ?? 0;
  const jobsToo = grade.jobsToo ?? false;
  if (falseGreen > 0) out.push({ value: String(falseGreen), label: [jobsToo ? (falseGreen === 1 ? "test job passes" : "test steps or jobs") : falseGreen === 1 ? "test step passes" : "test steps pass", jobsToo && falseGreen > 1 ? "pass when tests fail" : "when tests fail"], ember: true });
  else if (flaky > 0) out.push({ value: String(flaky), label: [flaky === 1 ? "test job failed, then" : "test jobs failed, then", "passed, same commit"], ember: true });
  else out.push({ value: String(s.wait.n), label: ["pushes", "measured"] });
  return out.slice(0, 3);
}

export function renderCard(summary, { embedFonts = false, grade = summary.grade ?? gradeCheckup(summary) } = {}) {
  const s = summary;
  const { w, h } = CARD;
  const serif = FONT.serif.replace(/"/g, "'");
  const sans = FONT.sans.replace(/"/g, "'");
  const mono = FONT.mono.replace(/"/g, "'");
  const repo = s.repo.name.length > 38 ? `${s.repo.name.slice(0, 36)}...` : s.repo.name;
  const falseGreen = (s.workflows?.hits ?? []).filter((x) => ["continue-step", "continue-job", "swallowed"].includes(x.kind)).length;
  const jobsToo = (s.workflows?.hits ?? []).some((x) => x.kind === "continue-job");
  const figs = figures(s, { falseGreen, jobsToo });
  const letter = grade.graded ? grade.letter : "?";
  const tone = grade.graded ? toneOf(letter) : C.faint;

  // Registration corners and the engraved pipe along the foot, as on the report's sheets.
  const corner = (x, y, dx, dy) => `<path d="M${x} ${y + dy * 26}V${y}H${x + dx * 26}" stroke="${C.ink}" stroke-opacity=".5" stroke-width="1.4"/>`;
  const pipeY = 548;
  const pipe = `<g><path d="M60 ${pipeY - 9}H1140M60 ${pipeY + 9}H1140" stroke="${C.ink}" stroke-opacity=".55" stroke-width="1.6"/><path d="M60 ${pipeY - 4}H1140M60 ${pipeY + 4}H1140" stroke="${C.ink}" stroke-opacity=".18"/>${[220, 520, 820]
    .map((x) => `<rect x="${x - 5}" y="${pipeY - 15}" width="10" height="30" rx="2" stroke="${C.ink}" stroke-opacity=".55" stroke-width="1.4" fill="${C.sheet}"/>`)
    .join("")}</g>`;

  const figBlocks = figs
    .map((fig, i) => {
      const x = 60 + i * 236;
      return `<g><text x="${x}" y="408" font-size="52" font-weight="320" fill="${fig.ember ? C.ember : C.ink}" style="font-family:${serif};letter-spacing:-.02em">${esc(fig.value)}</text><text x="${x}" y="440" font-size="17" fill="${C.mute}" style="font-family:${sans}"><tspan x="${x}">${esc(fig.label[0])}</tspan><tspan x="${x}" dy="22">${esc(fig.label[1])}</tspan></text>${i > 0 ? `<path d="M${x - 22} 362V470" stroke="${C.ink}" stroke-opacity=".14"/>` : ""}</g>`;
    })
    .join("");

  const ring = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    const r1 = 128;
    const r2 = i % 4 === 0 ? 116 : 121;
    return `<path d="M${(960 + Math.cos(a) * r1).toFixed(1)} ${(250 + Math.sin(a) * r1).toFixed(1)}L${(960 + Math.cos(a) * r2).toFixed(1)} ${(250 + Math.sin(a) * r2).toFixed(1)}" stroke="${C.ink}" stroke-opacity=".4" stroke-width="1.2"/>`;
  }).join("");

  const fonts = embedFonts ? `<style>${fontFaces()}</style>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" role="img" aria-label="CI checkup of ${esc(s.repo.name)}: grade ${esc(letter)}, median pull-request wait ${esc(duration(s.wait.median))}">${fonts}
<rect width="${w}" height="${h}" fill="${C.paper}"/>
<rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="18" fill="${C.sheet}" stroke="${C.ink}" stroke-opacity=".14"/>
${corner(40, 40, 1, 1)}${corner(w - 40, 40, -1, 1)}${corner(40, h - 40, 1, -1)}${corner(w - 40, h - 40, -1, -1)}
<circle cx="66" cy="86" r="6" fill="${C.metal1}" stroke="${C.metalEdge}"/>
<text x="82" y="92" font-size="17" font-weight="500" fill="${C.verified}" style="font-family:${mono};letter-spacing:.2em">CI CHECKUP</text>
<text x="60" y="150" font-size="30" font-weight="400" fill="${C.mute}" style="font-family:${mono}">${esc(repo)}</text>
${
   s.wait.n > 0
     ? `<text x="60" y="232" font-size="62" font-weight="380" fill="${C.ink}" style="font-family:${serif};letter-spacing:-.026em">Pull requests waited</text>
<text x="60" y="306" font-size="62" font-weight="380" fill="${C.ink}" style="font-family:${serif};letter-spacing:-.026em">a median <tspan fill="${C.ember}" font-style="italic">${esc(duration(s.wait.median))}</tspan> for CI.</text>`
     : `<text x="60" y="232" font-size="62" font-weight="380" fill="${C.ink}" style="font-family:${serif};letter-spacing:-.026em">No pull request finished</text>
<text x="60" y="306" font-size="62" font-weight="380" fill="${C.ink}" style="font-family:${serif};letter-spacing:-.026em">in the window <tspan fill="${C.ember}" font-style="italic">read</tspan>.</text>`
 }
${figBlocks}
<circle cx="960" cy="250" r="140" fill="${C.sheet}" stroke="${C.ink}" stroke-opacity=".7" stroke-width="2.2"/>${ring}
<circle cx="960" cy="250" r="104" stroke="${tone}" stroke-width="2.4"/>
<text x="960" y="304" text-anchor="middle" font-size="156" font-weight="360" fill="${tone}" style="font-family:${serif}">${esc(letter)}</text>
<text x="960" y="430" text-anchor="middle" font-size="16" font-weight="500" fill="${C.mute}" style="font-family:${mono};letter-spacing:.18em">${grade.graded ? `PIPELINE GRADE · ${grade.score}/100` : "NOT GRADED"}</text>
${pipe}
<g transform="translate(60 574)">${logo({ ink: C.ink, height: 26, id: "cardau" })}</g>
<text x="1140" y="594" text-anchor="end" font-size="19" font-weight="500" fill="${C.ink}" style="font-family:${mono}">npx ci-checkup</text>
</svg>`;
}

/** A local Chrome or Chromium, or null. */
export function findChrome(env = process.env) {
  const candidates = [
    env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

/** The card as a PNG at twice its size, drawn by a local Chrome. Returns false when there is none. */
export function cardPng(svgPath, pngPath, chrome = findChrome()) {
  if (!chrome) return false;
  // A throwaway profile, so the person's own Chrome, open or not, is never touched.
  const profile = mkdtempSync(join(tmpdir(), "ci-checkup-chrome-"));
  try {
    execFileSync(
      chrome,
      ["--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2", `--window-size=${CARD.w},${CARD.h}`, `--screenshot=${pngPath}`, pathToFileURL(svgPath).href],
      { stdio: "ignore", timeout: 30_000 },
    );
    return existsSync(pngPath);
  } catch {
    return false;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
