/**
 * Progress on stderr while a checkup reads GitHub, so nobody, person or agent, takes a minute of silence for a hang. At a
 * terminal: one line that fills up. Anywhere else (an agent, a log): a plain line at the start and each quarter.
 */
const NAMES = { runs: "runs", prs: "pull requests", files: "workflow files" };

export function createProgress(stream = process.stderr) {
  const state = {};
  let quarter = -1;
  const share = () => {
    const all = Object.values(state);
    const total = all.reduce((a, s) => a + s.total, 0);
    return total ? all.reduce((a, s) => a + s.done, 0) / total : 0;
  };
  const words = () =>
    Object.entries(NAMES)
      .filter(([k]) => state[k])
      .map(([k, name]) => `${state[k].done}/${state[k].total} ${name}`)
      .join(", ");
  return {
    start(what) {
      if (!stream.isTTY) stream.write(`Reading ${what} from GitHub (read-only, about a minute)\n`);
    },
    update(phase, done, total) {
      state[phase] = { done, total };
      if (stream.isTTY) {
        const width = 24;
        const full = Math.round(share() * width);
        stream.write(`\r\x1b[2K${"\u2588".repeat(full)}${"\u2591".repeat(width - full)} ${words()}`);
        return;
      }
      const q = Math.floor(share() * 4);
      // The share can dip when a phase learns its size late: only ever report forward.
      // The runs are the bulk of the read, so nothing is said until their number is known, and the end says itself.
      if (state.runs && q > quarter && q > 0 && q < 4) {
        quarter = q;
        stream.write(`${q * 25}%: ${words()} read\n`);
      }
    },
    end() {
      if (stream.isTTY && Object.keys(state).length) stream.write("\r\x1b[2K");
    },
  };
}
