/**
 * The commands in a `run:` script, as text: where one ends and the next begins, with quotes, comments, line
 * continuations, here-documents and `${{ }}` expressions kept whole. Nothing is run. It exists so a check asks about a
 * command (`pytest`) and never about a word that happens to be in a message, an install line or a comment.
 */

const EXECUTES = /^(bash|sh|zsh|dash|ash|ssh|docker|podman|kubectl|su|sudo)$/;

/** The index just past the `)` that closes the `(` before `i`, quotes respected, or -1. */
function closing(s, i) {
  let depth = 1;
  for (; i < s.length; i += 1) {
    const c = s[i];
    if (c === "\\") i += 1;
    else if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (c === '"') {
      const end = quoteEnd(s, i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (c === "(") depth += 1;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

/** The index of the `"` that closes a quote opened before `i`, or -1. */
function quoteEnd(s, i) {
  for (; i < s.length; i += 1) {
    if (s[i] === "\\") i += 1;
    else if (s[i] === '"') return i;
    else if (s[i] === "$" && s[i + 1] === "(") {
      const end = closing(s, i + 2);
      if (end > 0) i = end - 1;
    }
  }
  return -1;
}

/**
 * Every command of a script, in order: `{ words, text, line, chain, after }`. `chain` numbers the commands joined by
 * `&&`, `||` and `|`; `after` is the operator before this command. `lines` is `[{ line, text }]`. `folded` is set for a
 * `>` block, whose lines YAML joins into one. Commands inside `$( )` are given too, in chains of their own.
 */
export function commandsIn(lines, { folded = false } = {}) {
  const at = [];
  let s = "";
  for (const l of lines) {
    if (s) {
      s += folded && l.text ? " " : "\n";
      at.push(l.line);
    }
    for (let i = 0; i < l.text.length; i += 1) at.push(l.line);
    s += l.text;
  }
  const state = { chain: 0 };
  return read(s, (i) => at[Math.min(i, at.length - 1)] ?? 0, state);
}

function read(s, lineAt, state, depth = 0) {
  const out = [];
  let words = [];
  let word = null;
  let start = -1;
  let after = null;
  let chain = ++state.chain;
  let heredocs = [];
  const add = (t, i) => {
    if (start < 0) start = i;
    word = (word ?? "") + t;
  };
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const inner = (text, i) => {
    if (depth < 5) out.push(...read(text, (k) => lineAt(i + k), state, depth + 1));
  };
  const endCommand = (op, i) => {
    endWord();
    if (words.length) out.push({ words, text: s.slice(start, i).trim(), line: lineAt(start), chain, after });
    const had = words.length > 0;
    words = [];
    start = -1;
    if (op === "&&" || op === "||" || op === "|") after = op;
    else if (op === "end") {
      // A line that ends on an operator goes on over the next.
      if (had || !after) {
        chain = ++state.chain;
        after = null;
      }
    }
  };

  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    const next = s[i + 1];
    if (c === "$" && next === "{" && s[i + 2] === "{") {
      const end = s.indexOf("}}", i);
      const stop = end < 0 ? s.length : end + 2;
      add(s.slice(i, stop), i);
      i = stop - 1;
    } else if ((c === "\\" || c === "`") && /^[ \t]*\n/.test(s.slice(i + 1, i + 40))) {
      endWord();
      i = s.indexOf("\n", i);
    } else if (c === "\\") {
      add(next ?? "", i);
      i += 1;
    } else if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) add("'", i);
      else {
        add(s.slice(i + 1, end), i);
        i = end;
      }
    } else if (c === '"') {
      const end = quoteEnd(s, i + 1);
      if (end < 0) add('"', i);
      else {
        const text = s.slice(i + 1, end);
        for (const m of text.matchAll(/\$\(/g)) {
          const close = closing(text, m.index + 2);
          if (close > 0) inner(text.slice(m.index + 2, close - 1), i + 1 + m.index + 2);
        }
        add(text, i);
        i = end;
      }
    } else if (c === "$" && next === "(") {
      const close = closing(s, i + 2);
      if (close < 0) add("$", i);
      else {
        if (s[i + 2] !== "(") inner(s.slice(i + 2, close - 1), i + 2);
        add(s.slice(i, close), i);
        i = close - 1;
      }
    } else if (c === "`") {
      const end = s.slice(i + 1).search(/[`\n]/);
      if (end >= 0 && s[i + 1 + end] === "`") {
        inner(s.slice(i + 1, i + 1 + end), i + 1);
        add(s.slice(i, i + 2 + end), i);
        i += 1 + end;
      } else add("`", i);
    } else if (c === "#" && word === null) {
      const end = s.indexOf("\n", i);
      i = (end < 0 ? s.length : end) - 1;
    } else if (c === "<" && next === "<" && s[i + 2] !== "<") {
      const m = s.slice(i).match(/^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/);
      if (m) {
        heredocs.push({ name: m[2], runs: EXECUTES.test(words[0] ?? "") });
        i += m[0].length - 1;
      } else add("<", i);
    } else if (c === "\n") {
      endCommand("end", i);
      for (const doc of heredocs) {
        const body = s.slice(i + 1);
        const end = body.match(new RegExp(`(^|\\n)[ \\t]*${doc.name}[ \\t]*(?=\\n|$)`));
        if (!end) break;
        if (doc.runs) inner(body.slice(0, end.index), i + 1);
        i += end.index + end[0].length;
      }
      heredocs = [];
    } else if (c === " " || c === "\t") endWord();
    else if (c === ";") {
      endCommand("end", i);
    } else if (c === "&" && next === "&") {
      endCommand("&&", i);
      i += 1;
    } else if (c === "|" && next === "|") {
      endCommand("||", i);
      i += 1;
    } else if (c === "|") {
      endCommand("|", i);
      if (next === "&") i += 1;
    } else if (c === "&" && (next === ">" || s[i - 1] === ">" || s[i - 1] === "<")) add("&", i);
    else if (c === "&") endCommand("end", i);
    else if (c === "(" && word !== null && /=$/.test(word)) {
      // An array: `ARGS=(--fast --only x)`.
      const close = closing(s, i + 1);
      add(close < 0 ? "(" : s.slice(i, close), i);
      if (close > 0) i = close - 1;
    } else if (c === "(" || c === ")") endCommand("group", i);
    else add(c, i);
  }
  endCommand("end", s.length);
  return out;
}

/** What prints or filters what a test tool says, and succeeds whatever that was. */
const PRINTS = /^(tee|xcbeautify|xcpretty|grep|egrep|rg|sed|cat|head|tail|awk|gawk)$/;
/** A search for a failure or a pass: with it, the script looks at the result itself. */
const LOOKS_FOR_RESULT = /\b(grep|egrep|rg|awk|gawk|sed)\b.*(fail|error|pass|success|succeed|\bok\b)/i;

/**
 * Whether a command's result is lost to the pipe it is in: `pytest | tee out.log` ends as `tee` does, unless the shell
 * runs with pipefail. `commands` are the script's own. Null when something later in the script reads the result: the
 * pipe's status, or a search of the log for a failure or a pass.
 */
export function pipedAway(command, commands) {
  const from = commands.indexOf(command);
  const pipe = [];
  for (let i = from + 1; i < commands.length && commands[i].chain === command.chain && commands[i].after === "|"; i += 1) pipe.push(commands[i]);
  const last = pipe.at(-1);
  if (!last || !PRINTS.test(toolOf(last))) return null;
  if (commands.slice(from + 1).some((c) => /pipestatus/i.test(c.text) || LOOKS_FOR_RESULT.test(c.text))) return null;
  return last;
}
/** The tool a command runs, past what starts it: `bundle exec xcpretty`, `mint run xcbeautify`. */
const toolOf = ({ words }) => (words.find((w) => !/^(bundle|exec|mint|run|npx|sudo|stdbuf)$/.test(w) && !w.startsWith("-") && !/^\w+=/.test(w)) ?? "").split("/").pop();

/** Whether a command's failure is dropped by what follows it in the same chain: `|| true`, `|| :` or `|| exit 0`. */
export function swallowedBy(command, commands) {
  const rest = commands.slice(commands.indexOf(command) + 1).filter((c) => c.chain === command.chain);
  return rest.find((c) => c.after === "||" && /^(true|:|exit 0)$/.test(c.words.join(" "))) ?? null;
}
