/** The names and addresses this kit prints, in one place. */
export const KIT = {
  name: "CI checkup by Akatheon Turbo",
  package: "ci-checkup",
  version: "0.2.0",
  repository: "Akatheon/ci-checkup",
  site: "https://turbo.akatheon.com",
  start: "https://turbo.akatheon.com/start",
  verify: "https://turbo.akatheon.com/verify",
  contact: "hello@akatheon.com",
  /** The free shadow audit's length, as turbo.akatheon.com/start offers it. */
  shadowDays: 14,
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
