import { YamlError, childOf, entryOf, parseYaml, textOf, textsOf } from "./yaml.mjs";

/**
 * One workflow or action file as the checks need it: its triggers, jobs and steps, each with the line it sits on
 * (counted from 0). A file that cannot be read is `{ error: { line, message } }`, so the checks can say so.
 */

const keyLine = (entry) => entry?.line ?? null;
/** `continue-on-error: true` as written, and the line of it. An expression depends on the run and is not counted. */
const alwaysContinues = (node) => {
  const e = entryOf(node, "continue-on-error");
  return textOf(e?.value) === "true" ? keyLine(e) : null;
};
/** A value that may be written over several lines: `{ line, value }` at its key's line. */
const at = (entry) => (entry ? { line: keyLine(entry), value: textOf(entry.value) ?? "" } : null);

/** A script's lines, as `[{ line, text }]`, and whether YAML folds them into one. */
export function scriptOf(entry) {
  const v = entry?.value;
  if (v?.kind !== "text") return { lines: [], folded: false };
  if (v.lines) return { lines: v.lines, folded: v.style === "folded" };
  return { lines: v.value ? [{ line: v.line, text: v.value }] : [], folded: false };
}

const OTHER_EVENT = /github\.event_name\s*==\s*['"](?!pull_request|merge_group)\w+['"]/;
const BRANCH_OR_TAG = /github\.ref\s*==\s*['"]refs\/(heads|tags)\/(?!gh-readonly-queue)|startsWith\(\s*github\.ref\s*,\s*['"]refs\/tags\//;

/**
 * Whether an `if:` keeps a job or step from ever running: `pr` on pull_request and in the merge queue, `target` on
 * pull_request_target. Each of its alternatives has to ask for another event, or, for `pr`, for a branch or tag:
 * neither of those runs on one, but pull_request_target does run on a branch.
 */
export function neverRunsOn(condition) {
  if (!condition || /!\s*\(/.test(condition)) return { pr: false, target: false };
  const parts = condition.split("||");
  return { pr: parts.every((p) => OTHER_EVENT.test(p) || BRANCH_OR_TAG.test(p)), target: parts.every((p) => OTHER_EVENT.test(p)) };
}

function envOf(node) {
  const env = {};
  for (const e of childOf(node, "env")?.entries ?? []) if (textOf(e.value)) env[e.key] = textOf(e.value);
  return env;
}

function stepOf(item) {
  const uses = at(entryOf(item, "uses"));
  const script = scriptOf(entryOf(item, "run"));
  const step = {
    start: item.line,
    end: item.end ?? item.line + 1,
    id: textOf(childOf(item, "id")),
    name: textOf(childOf(item, "name")),
    uses: uses && { line: uses.line, ref: uses.value },
    run: script.lines.filter((l) => !/^\s*(#.*)?$/.test(l.text)).map((l) => ({ line: l.line, text: l.text.trim() })),
    script,
    continueOnError: alwaysContinues(item),
    never: neverRunsOn(textOf(childOf(item, "if"))),
    with: {},
    withScripts: {},
    env: envOf(item),
  };
  for (const e of childOf(item, "with")?.entries ?? []) {
    step.with[e.key] = at(e);
    step.withScripts[e.key] = scriptOf(e);
  }
  return step;
}

const stepsOf = (node) => (childOf(node, "steps")?.items ?? []).filter((i) => i.kind === "map").map(stepOf);

/** `on:` as a map of event name to its settings (null when it has none), with the line it starts on. */
function triggersOf(root) {
  const entry = entryOf(root, "on") ?? entryOf(root, "true");
  const events = new Map();
  if (entry?.value?.kind === "map") for (const e of entry.value.entries) events.set(e.key, e.value);
  else for (const name of textsOf(entry?.value)) events.set(name, null);
  return { line: keyLine(entry) ?? 0, events };
}

const split = (text) => String(text).split(/\r?\n/);
function parsed(text) {
  try {
    return { root: parseYaml(text), error: null };
  } catch (error) {
    if (!(error instanceof YamlError)) throw error;
    return { root: null, error: { line: error.line, message: error.message } };
  }
}

/** A `concurrency` that cancels the run it replaces: `cancel-in-progress` set to anything but `false`. */
const cancels = (node) => {
  const v = textOf(childOf(childOf(node, "concurrency"), "cancel-in-progress"));
  return Boolean(v) && v !== "false";
};

/** Reads one workflow file. */
export function readWorkflow(text) {
  const lines = split(text);
  const { root, error } = parsed(text);
  if (error || root?.kind !== "map") {
    return { lines, name: null, on: { line: 0, events: new Map() }, env: {}, cancels: false, jobs: [], error: error ?? { line: 0, message: "Not a workflow file (line 1)" } };
  }
  const jobs = (childOf(root, "jobs")?.entries ?? []).map((e) => {
    const uses = at(entryOf(e.value, "uses"));
    return {
      id: e.key,
      name: textOf(childOf(e.value, "name")),
      start: e.line,
      end: e.value?.end ?? e.line + 1,
      steps: stepsOf(e.value),
      continueOnError: alwaysContinues(e.value),
      never: neverRunsOn(textOf(childOf(e.value, "if"))),
      uses: uses && { line: uses.line, ref: uses.value },
      env: envOf(e.value),
      cancels: cancels(e.value),
    };
  });
  return { lines, name: textOf(childOf(root, "name")), on: triggersOf(root), env: envOf(root), cancels: cancels(root), jobs, error: null };
}

/** Reads one local action file: its steps when it is a composite action, none otherwise. */
export function readAction(text) {
  const lines = split(text);
  const { root, error } = parsed(text);
  const runs = childOf(root, "runs");
  return { lines, name: textOf(childOf(root, "name")), composite: textOf(childOf(runs, "using")) === "composite", steps: stepsOf(runs), error };
}

/** The jobs and steps of one workflow file, with the lines they sit on. */
export function outline(text) {
  const { lines, jobs } = readWorkflow(text);
  return { lines, jobs };
}

/** Whether a workflow file starts on an event, in any of the forms `on:` takes. */
export const triggersOn = (text, event) => readWorkflow(text).on.events.has(event);

/** The `paths` and `paths-ignore` lists under the `pull_request` trigger, with the line the first one starts on, or null. */
export function filtersOf(workflow) {
  const pr = workflow.on.events.get("pull_request");
  const paths = entryOf(pr, "paths");
  const ignore = entryOf(pr, "paths-ignore");
  if (!paths && !ignore) return null;
  return {
    paths: paths ? textsOf(paths.value) : null,
    pathsIgnore: ignore ? textsOf(ignore.value) : null,
    line: Math.min(...[paths, ignore].filter(Boolean).map(keyLine)),
  };
}
export const pathFilters = (text) => filtersOf(readWorkflow(text));

/** Whether a new push to a pull request starts this workflow: its `types` are GitHub's defaults, or name `synchronize`. */
export function startsOnPush(workflow) {
  if (!workflow.on.events.has("pull_request")) return false;
  const types = entryOf(workflow.on.events.get("pull_request"), "types");
  return !types || textsOf(types.value).includes("synchronize");
}
