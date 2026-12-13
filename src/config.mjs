/** The names and addresses this kit prints, in one place. */
export const KIT = {
  name: "CI checkup by Akatheon Turbo",
  package: "ci-checkup",
  version: "0.3.1",
  repository: "Akatheon/ci-checkup",
  site: "https://turbo.akatheon.com",
  start: "https://turbo.akatheon.com/start",
  verify: "https://turbo.akatheon.com/verify",
  contact: "hello@akatheon.com",
  /** The Akatheon Turbo community on Discord: questions about a report, a check to add, help with a setup. */
  discord: "https://discord.gg/vVTNN4ZYhU",
  /** The free shadow audit's length, as turbo.akatheon.com/start offers it. */
  shadowDays: 14,
};

/**
 * The offer, as turbo.akatheon.com/pricing and /terms say it (read December 12, 2026). Each line keeps the site's own
 * conditions: the free plan's pushes are for private repositories, and both guarantees are for paid plans only.
 */
export const OFFER = {
  checked: "December 12, 2026",
  pricing: "https://turbo.akatheon.com/pricing",
  terms: "https://turbo.akatheon.com/terms",
  public: "Public repositories: $0 for good, unlimited verified pushes, no card and no key.",
  private: "Free plan: 250 verified pushes a month on private repositories, no card, with unlimited shadow mode and the 14-day shadow audit.",
  guarantees: "On Team, Scale and Enterprise: 3\u00d7 ROI in 30 days or pay $0, and the Zero-Escape SLA for runs in enforce mode.",
};

/**
 * The next step after a report: different for public and private repositories, and never a forecast. `withLink` adds
 * the start page's address, for text with no button beside it (a terminal, an agent's answer).
 */
export function nextStep(isPrivate, { withLink = true } = {}) {
  const where = withLink ? ` (${KIT.start})` : "";
  return isPrivate
    ? `Run Turbo in shadow mode for ${KIT.shadowDays} days with a trial key${where}. Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`
    : `Add Turbo to your test job in shadow mode: public repositories need no key${where}. Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`;
}
