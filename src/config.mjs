/** The names and addresses this kit prints, in one place. */
export const KIT = {
  name: "CI checkup by Akatheon Turbo",
  package: "ci-checkup",
  version: "0.2.0",
  repository: "Akatheon/ci-kit",
  site: "https://turbo.akatheon.com",
  start: "https://turbo.akatheon.com/start",
  verify: "https://turbo.akatheon.com/verify",
  contact: "hello@akatheon.com",
  /** The free shadow audit's length, as turbo.akatheon.com/start offers it. */
  shadowDays: 14,
};

/** The next step after a report: different for public and private repositories, and never a forecast. */
export function nextStep(isPrivate) {
  return isPrivate
    ? `Run Turbo in shadow mode for ${KIT.shadowDays} days with a trial key (${KIT.start}). Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`
    : `Add Turbo to your test job in shadow mode: public repositories need no key (${KIT.start}). Every test still runs; each job's summary shows what would have been skipped and whether skipping it would have missed a failure.`;
}
