/**
 * GitHub's list price per billed minute for its standard hosted runners, as published at
 * https://docs.github.com/en/billing/reference/actions-runner-pricing (read December 8, 2026).
 *
 * Used for private repositories only: standard hosted runners cost nothing in public repositories, so a dollar figure
 * there would be invented. Larger runners, ARM runners and anything this table does not know stay unpriced (minutes
 * only) rather than guessed. Negotiated contracts differ: every dollar figure is labelled as list price.
 */
export const LIST_PRICE_CHECKED = "December 8, 2026";
export const LIST_PRICE_SOURCE = "https://docs.github.com/en/billing/reference/actions-runner-pricing";

/** List price per minute of the standard hosted runners. */
export const PER_MINUTE = { Linux: 0.006, Windows: 0.01, macOS: 0.062 };

const STANDARD = [
  { os: "Linux", perMinute: PER_MINUTE.Linux, test: (l) => /^ubuntu-(latest|2\d\.04)$/.test(l) },
  { os: "Windows", perMinute: PER_MINUTE.Windows, test: (l) => /^windows-(latest|20\d\d)$/.test(l) },
  { os: "macOS", perMinute: PER_MINUTE.macOS, test: (l) => /^macos-(latest|1\d|2\d)$/.test(l) },
];

/** Runner minutes on macOS: the standard macOS labels, and larger or custom labels that name macOS or Xcode. */
export function macMinutes(minutes) {
  if (!minutes) return { minutes: 0, share: 0 };
  const extra = Object.entries(minutes.unpriced ?? {}).filter(([label]) => /mac|xcode/i.test(label)).reduce((t, [, m]) => t + m, 0);
  const total = (minutes.byOs?.macOS ?? 0) + extra;
  return { minutes: total, share: minutes.billed ? total / minutes.billed : 0 };
}

/**
 * What one job's runner costs a minute at list price, from its labels: `{ os, perMinute }`, `{ selfHosted: true }`
 * (GitHub bills no minutes for these), or `{ unknown: label }`.
 */
export function runnerPrice(labels = []) {
  const list = labels.map((l) => String(l).toLowerCase());
  if (list.includes("self-hosted")) return { selfHosted: true };
  for (const label of list) {
    const hit = STANDARD.find((s) => s.test(label));
    if (hit) return { os: hit.os, perMinute: hit.perMinute };
  }
  return { unknown: list.join(", ") || "no label" };
}
