/**
 * A small reader for the YAML that workflow files are written in: block and flow maps and lists, plain, quoted and block
 * text, comments, anchors and aliases. Every value keeps the line it sits on, which is what the checks report. No
 * dependency, and nothing in a file is run. What it cannot read it refuses with a line number, so a file that was not
 * understood is said to be unread and never passes as clean.
 *
 * Nodes: `{ kind: "map", line, end, entries: [{ key, line, value }] }`, `{ kind: "list", line, end, items }` and
 * `{ kind: "text", line, value, style, lines? }`, with lines counted from 0. `lines` holds a block text's own lines.
 */

export class YamlError extends Error {
  constructor(message, line) {
    super(`${message} (line ${line + 1})`);
    this.name = "YamlError";
    this.line = line;
  }
}

const indentOf = (l) => l.match(/^ */)[0].length;
const isBlank = (l) => /^\s*(#.*)?$/.test(l);
const isDash = (l) => /^ *-(\s|$)/.test(l);
/** A key and what follows its colon: quoted, or plain up to the first colon with a space or the line's end after it. */
const KEY = /^( *)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\[\]{},&*!|>%@`](?:[^\n#]|(?<!\s)#)*?)\s*:(?=\s|$)(.*)$/;

const unquote = (s) =>
  s.startsWith('"')
    ? s.slice(1, -1).replace(/\\(?:U([0-9a-fA-F]{8})|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(.))/g, (_, w, u, x, c) => (w || u || x ? String.fromCodePoint(parseInt(w ?? u ?? x, 16)) : ({ n: "\n", t: "\t", r: "\r", 0: "\0" })[c] ?? c))
    : s.startsWith("'")
      ? s.slice(1, -1).replace(/''/g, "'")
      : s;

/** Where a comment starts in plain text: a `#` at the start or after a space. */
const withoutComment = (s) => s.replace(/(^|\s)#.*$/, "").trimEnd();

export function parseYaml(source) {
  const lines = String(source).replace(/^\uFEFF/, "").split(/\r?\n/);
  const anchors = new Map();
  let at = 0;
  let depth = 0;

  const text = (value, line, style = "plain", more = {}) => ({ kind: "text", line, value, style, ...more });
  const skip = () => {
    while (at < lines.length && isBlank(lines[at])) at += 1;
  };
  const over = () => at >= lines.length || /^(---|\.\.\.)(\s|$)/.test(lines[at]);

  /** The value that starts on the next filled line, if it is indented at least `min`. */
  function block(min) {
    skip();
    if (over()) return null;
    if (/^ *\t/.test(lines[at])) throw new YamlError("A tab is used for indentation", at);
    const col = indentOf(lines[at]);
    if (col < min) return null;
    if (++depth > 60) throw new YamlError("Nested too deeply", at);
    let node;
    if (isDash(lines[at])) node = list(col);
    else if (!/^ *[\[{]/.test(lines[at]) && KEY.test(lines[at])) node = map(col);
    else {
      const line = at;
      at += 1;
      node = value(lines[line].slice(col), line, col - 1, col);
    }
    depth -= 1;
    return node;
  }

  function map(col) {
    const node = { kind: "map", line: at, end: at, entries: [] };
    for (skip(); !over(); skip()) {
      const indent = indentOf(lines[at]);
      if (indent < col || (indent === col && isDash(lines[at]))) break;
      if (indent > col) throw new YamlError("Unexpected indentation", at);
      const m = lines[at].match(KEY);
      if (!m) throw new YamlError("Expected a key", at);
      const line = at;
      at += 1;
      node.entries.push({ key: unquote(m[2]), line, value: value(m[3].trimStart(), line, col, col, true) });
      node.end = at;
    }
    return node;
  }

  function list(col) {
    const node = { kind: "list", line: at, end: at, items: [] };
    for (skip(); !over(); skip()) {
      const indent = indentOf(lines[at]);
      if (indent < col || (indent === col && !isDash(lines[at]))) break;
      if (indent > col) throw new YamlError("Unexpected indentation", at);
      const line = at;
      const rest = lines[at].slice(col + 1);
      const inner = col + 1 + indentOf(rest);
      let body = rest.trimStart();
      // `- &name uses: x`: the anchor names the key beside it. The item is still a map, and starts where the anchor does.
      const named = body.match(/^&(\S+)\s+(?=\S)/);
      if (named && KEY.test(body.slice(named[0].length))) {
        body = body.slice(named[0].length);
        anchors.set(named[1], text(unquote(body.match(KEY)[2]), line));
      }
      let item;
      if (!body || body.startsWith("#")) {
        at += 1;
        item = block(col + 1);
      } else if (isDash(body) || (!/^[\[{&*!|>]/.test(body) && KEY.test(body))) {
        // The item's own map or list starts on the dash's line: read it as if the dash were a space.
        lines[at] = " ".repeat(inner) + body;
        item = block(col + 1);
      } else {
        at += 1;
        item = value(body, line, col, col);
      }
      node.items.push(item ? { ...item, line, end: at } : { ...text("", line), end: at });
      node.end = at;
    }
    return node;
  }

  /** What follows a key's colon or a list's dash. `col` is the parent's column: what belongs here is indented further. */
  function value(rest, line, col, own, inMap = false) {
    let anchor = null;
    let s = rest;
    for (let m = s.match(/^([&!])(\S*)\s*/); m; m = s.match(/^([&!])(\S*)\s*/)) {
      if (m[1] === "&") anchor = m[2];
      s = s.slice(m[0].length);
    }
    const node = read(s, line, col, own, inMap);
    if (anchor && node) anchors.set(anchor, node);
    return node;
  }

  function read(s, line, col, own, inMap) {
    if (!s || s.startsWith("#")) {
      // A list may sit in the same column as the key it belongs to.
      skip();
      if (inMap && !over() && indentOf(lines[at]) === own && isDash(lines[at])) return list(own);
      return block(col + 1) ?? text("", line);
    }
    if (s.startsWith("*")) {
      const name = withoutComment(s).slice(1).trim();
      if (!anchors.has(name)) throw new YamlError(`Unknown alias *${name}`, line);
      return anchors.get(name);
    }
    if (/^[|>][-+0-9]*\s*(#.*)?$/.test(s)) return blockText(s, line, col);
    if (/^["'\[{]/.test(s)) return flowValue(s, line);
    let out = withoutComment(s);
    if (inMap && /:(\s|$)/.test(out.replace(/\$\{\{.*?\}\}/g, "x"))) throw new YamlError("A second key on one line", line);
    // Plain text goes on over the lines indented further, joined by spaces.
    if (out === s.trimEnd()) {
      while (at < lines.length && !over() && !isBlank(lines[at]) && indentOf(lines[at]) > col) {
        const more = lines[at].trim();
        if (KEY.test(more) && !/^\S+:\/\//.test(more)) throw new YamlError("Unexpected indentation", at);
        out += ` ${withoutComment(more)}`;
        at += 1;
        if (withoutComment(more) !== more) break;
      }
    }
    return text(out, line);
  }

  function blockText(header, line, col) {
    const own = [];
    const digit = header.match(/^[|>][-+]?(\d)/)?.[1];
    let base = digit ? Math.max(col, 0) + Number(digit) : null;
    while (at < lines.length) {
      const l = lines[at];
      if (/^\s*$/.test(l)) own.push({ line: at, text: "" });
      else {
        const indent = indentOf(l);
        if (indent <= col || (base !== null && indent < base)) break;
        base ??= indent;
        own.push({ line: at, text: l.slice(base) });
      }
      at += 1;
    }
    while (own.length && !own.at(-1).text) own.pop();
    const folded = header.startsWith(">");
    return text(own.map((o) => o.text).join(folded ? " " : "\n"), line, folded ? "folded" : "literal", { lines: own });
  }

  /** Quoted text or a flow map or list, which may run over several lines. */
  function flowValue(s, line) {
    let buffer = s;
    let last = line;
    for (;;) {
      const reader = { s: buffer, i: 0 };
      const node = flow(reader, line);
      if (node) {
        const tail = buffer.slice(reader.i);
        if (!/^\s*(#.*)?$/.test(tail)) throw new YamlError("Unexpected text after a value", last);
        return node;
      }
      if (at >= lines.length) throw new YamlError("A quote or bracket is never closed", line);
      last = at;
      buffer += `\n${lines[at].trim()}`;
      at += 1;
    }
  }

  /** One flow value from `r`, or null when the text ends before it does. */
  function flow(r, line) {
    const here = () => line + (r.s.slice(0, r.i).match(/\n/g)?.length ?? 0);
    const space = () => {
      for (;;) {
        while (/\s/.test(r.s[r.i] ?? "")) r.i += 1;
        if (r.s[r.i] !== "#") return;
        while (r.i < r.s.length && r.s[r.i] !== "\n") r.i += 1;
      }
    };
    space();
    const c = r.s[r.i];
    if (c === undefined) return null;
    if (c === '"' || c === "'") {
      const m = r.s.slice(r.i).match(c === '"' ? /^"(?:[^"\\]|\\[^])*"/ : /^'(?:[^']|'')*'/);
      if (!m) return null;
      const node = text(unquote(m[0].replace(c === '"' ? /\\\n\s*/g : /(?!)/g, "").replace(/\s*\n\s*/g, " ")), here(), c === '"' ? "double" : "single");
      r.i += m[0].length;
      return node;
    }
    if (c === "[" || c === "{") {
      const close = c === "[" ? "]" : "}";
      const node = c === "[" ? { kind: "list", line: here(), end: here() + 1, items: [] } : { kind: "map", line: here(), end: here() + 1, entries: [] };
      r.i += 1;
      for (;;) {
        space();
        if (r.i >= r.s.length) return null;
        if (r.s[r.i] === close) break;
        if (r.s[r.i] === ",") {
          r.i += 1;
          continue;
        }
        const start = here();
        const item = flow(r, line);
        if (!item) return null;
        if (c === "[") {
          space();
          if (r.i >= r.s.length) return null;
          // `[cron: "0 9 * * *"]`: one pair with no braces around it is a map of its own.
          if (r.s[r.i] === ":" && item.kind === "text") {
            r.i += 1;
            space();
            if (r.i >= r.s.length) return null;
            const v = /[,\]]/.test(r.s[r.i]) ? text("", start) : flow(r, line);
            if (!v) return null;
            node.items.push({ kind: "map", line: start, end: start + 1, entries: [{ key: item.value ?? "", line: start, value: v }] });
          } else node.items.push(item);
        } else {
          space();
          let v = text("", start);
          if (r.s[r.i] === ":") {
            r.i += 1;
            space();
            if (r.i >= r.s.length) return null;
            if (!/[,}]/.test(r.s[r.i])) v = flow(r, line);
            if (!v) return null;
          }
          node.entries.push({ key: item.value ?? "", line: start, value: v });
        }
      }
      r.i += 1;
      return node;
    }
    // Plain text in a flow value ends at a comma, a bracket, or a colon with a space after it.
    const m = r.s.slice(r.i).match(/^(?:\$\{\{[^]*?\}\}|[^,\[\]{}\n:#]|:(?![\s,\]}]|$)|(?<!\s)#)+/);
    if (!m) throw new YamlError("Unexpected character", here());
    r.i += m[0].length;
    const plain = m[0].trim();
    if (plain.startsWith("*")) {
      if (!anchors.has(plain.slice(1))) throw new YamlError(`Unknown alias ${plain}`, here());
      return anchors.get(plain.slice(1));
    }
    return text(plain, here());
  }

  while (at < lines.length && (isBlank(lines[at]) || /^(%|---\s*(#.*)?$)/.test(lines[at]))) at += 1;
  const root = block(0);
  skip();
  if (!over()) throw new YamlError("Unexpected text", at);
  return root;
}

/** A map's entry for a key, `{ key, line, value }`, or null. The last one wins, as in YAML. */
export const entryOf = (node, key) => (node?.kind === "map" ? (node.entries.findLast((e) => e.key === key) ?? null) : null);
/** A map's value for a key, or null. */
export const childOf = (node, key) => entryOf(node, key)?.value ?? null;
/** A node's text, or null when it is a map, a list or missing. */
export const textOf = (node) => (node?.kind === "text" ? node.value : null);
/** A list of texts, from a list or from one text on its own. */
export const textsOf = (node) => (node?.kind === "list" ? node.items.map(textOf).filter((t) => t !== null) : textOf(node) ? [textOf(node)] : []);
