/**
 * What an `if:` asks for before a job runs on pull_request_target, read as the expression it is: every way in has to
 * hold a check, so `label || anything` checks nothing, and "everyone except dependabot" is no check on who opened it.
 */

const LABEL = "a label";
const WHO = "who opened it";
const SAME = "that it comes from this repository";

/** The parts of an expression between an operator (`||` or `&&`) that is outside its brackets and quotes. */
function split(text, operator) {
  const parts = [];
  let depth = 0;
  let quoted = false;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth -= 1;
    else if (depth === 0 && text.startsWith(operator, i)) {
      parts.push(text.slice(from, i));
      from = i + operator.length;
      i = from - 1;
    }
  }
  return [...parts, text.slice(from)].map((p) => p.trim());
}

/** The inside of an expression that is one pair of brackets, or null. */
function bracketed(text) {
  if (!text.startsWith("(") || !text.endsWith(")")) return null;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "'") quoted = !quoted;
    if (quoted) continue;
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") depth -= 1;
    if (depth === 0 && i < text.length - 1) return null;
  }
  return text.slice(1, -1).trim();
}

const PERSON = /author_association|user\.login|user\.type|github\.actor|github\.triggering_actor/g;

/** What one comparison or call checks. What it leaves out ("not this one") checks nothing. */
function one(text) {
  if (/^!\s*github\.event\.pull_request\.head\.repo\.fork$/.test(text)) return [SAME];
  if (text.startsWith("!") || text.includes("!=")) return [];
  const picks = text.includes("==") || /^(contains|startsWith|endsWith)\s*\(/.test(text);
  if (!picks) return [];
  if (/\.head\.repo\.(full_name\s*==|fork\s*==\s*false)|==\s*github\.event\.pull_request\.head\.repo\.full_name/.test(text)) return [SAME];
  if (/\blabels?\b/.test(text) || /github\.event\.action\s*==\s*'labeled'/.test(text)) return [LABEL];
  // `user.login == github.actor` compares a person with themselves, `type == 'User'` is everyone, and a newcomer is no one known.
  if ((text.match(PERSON) ?? []).length === 1 && !/user\.type\s*==\s*'User'|'(NONE|FIRST_TIME\w*)'/.test(text)) return [WHO];
  return [];
}

/** The checks of an expression, or null where it cannot hold on pull_request_target, which starts with no inputs. */
function read(text, called) {
  const ways = split(text, "||");
  if (ways.length > 1) {
    const taken = ways.map((w) => read(w, called)).filter(Boolean);
    if (!taken.length) return null;
    return taken.every((w) => w.length) ? taken.flat() : [];
  }
  const all = split(text, "&&");
  if (all.length > 1) {
    const each = all.map((w) => read(w, called));
    return each.includes(null) ? null : each.flat();
  }
  const inner = bracketed(text);
  if (inner !== null) return read(inner, called);
  const event = text.match(/^github\.event_name\s*(==|!=)\s*'(\w+)'$/);
  if (event) return (event[1] === "==") === (event[2] === "pull_request_target") ? [] : null;
  if (/^github\.event\.inputs\.[\w-]+$/.test(text) || (!called && /^inputs\.[\w-]+$/.test(text))) return null;
  return one(text);
}

/** What a condition checks. `called`: another workflow may call this one, and then its inputs can be set. */
export const checksFirst = (condition, { called = false } = {}) => [...new Set(read(String(condition ?? "").replace(/\$\{\{|\}\}/g, " ").trim(), called) ?? [])];

/** Whether a job with this `if:` runs even when a job it needs was skipped, and does not ask how that one ended. */
export const ignoresNeeds = (condition) => /\b(always|failure|cancelled)\s*\(/.test(condition ?? "") && !/\bneeds\.[^&|]*==/.test(condition);
