import { commandsIn } from "./shell.mjs";

/**
 * Whether a command runs tests, decided from the command itself: a test runner, a test task of a build tool or package
 * manager, or a script named for tests. An install, a build of test code, a listing or a message is not a test run.
 */

/** Runners whose name alone says it. */
const RUNNERS = new Set("pytest py.test jest vitest mocha ava karma jasmine rspec phpunit pest ctest tox nox bats prove nosetests nose2 stestr behave cucumber gotestsum ginkgo cargo-nextest web-test-runner wtr invoke-pester parallel_rspec testem gtestparallel".split(" "));

/** Tools whose first argument says it: `go test`, `playwright test`. */
const TASKS = {
  go: ["test"],
  cargo: ["test", "t", "nextest", "llvm-cov", "tarpaulin"],
  dotnet: ["test", "vstest"],
  mix: ["test"],
  swift: ["test"],
  dart: ["test"],
  flutter: ["test", "drive"],
  zig: ["test"],
  deno: ["test"],
  playwright: ["test"],
  cypress: ["run"],
  detox: ["test"],
  maestro: ["test"],
  wdio: ["run"],
  bazel: ["test"],
  bazelisk: ["test"],
  buck2: ["test"],
  forge: ["test"],
  hardhat: ["test"],
  anchor: ["test"],
  truffle: ["test"],
  terraform: ["test"],
  tofu: ["test"],
  helm: ["unittest"],
  stack: ["test"],
  cabal: ["test"],
  sbt: ["test"],
  lein: ["test"],
  meson: ["test"],
  ng: ["test", "e2e"],
  "react-scripts": ["test"],
  "vue-cli-service": ["test:unit", "test:e2e"],
  hatch: ["test"],
  rails: ["test", "test:system", "test:all"],
};

/** Tools that run a named task or script: the name has to be a test's. */
const TARGETS = new Set("make gmake just task mage rake invoke inv composer melos mise moon poe lerna turbo nx ant nx-cloud pdm rye pixi".split(" "));

/** Commands that run the command after them, with the options of theirs that take a value. */
const WRAPPERS = {
  sudo: "-u -g -E",
  time: "",
  nohup: "",
  exec: "",
  command: "",
  env: "-u -C",
  "xvfb-run": "-s -n -e -f -w",
  "dbus-run-session": "",
  nice: "-n",
  ionice: "-c -n",
  stdbuf: "",
  timeout: "-k -s",
  "cross-env": "",
  "cross-env-shell": "",
  dotenv: "-e -c -v -p",
  "env-cmd": "-f -e",
  npx: "-p --package",
  bunx: "-p --package",
  pnpx: "--package",
  uvx: "--from --with --python -p",
  xargs: "-n -P -I -L -d -s -a",
  arch: "",
  fvm: "",
  xcrun: "--sdk",
  catchsegv: "",
  retry: "-t -d -n",
  op: "--env-file",
  doppler: "-p -c",
};
/** Words a wrapper takes before the command it runs. */
const POSITIONAL = { timeout: 1 };
/** Tools whose `run` or `exec` runs the command after it, with the options that take a value. */
const RUN_EXEC = {
  uv: { verbs: ["run"], values: "--with --group --only-group --extra --package --project --directory --python -p --env-file --with-requirements --with-editable --no-group" },
  poetry: { verbs: ["run"], values: "-C -P" },
  pipenv: { verbs: ["run"], values: "" },
  pdm: { verbs: ["run"], values: "-p" },
  rye: { verbs: ["run"], values: "" },
  pixi: { verbs: ["run"], values: "-e --environment --manifest-path" },
  hatch: { verbs: ["run"], values: "-e" },
  conda: { verbs: ["run"], values: "-n -p --name --prefix --cwd" },
  micromamba: { verbs: ["run"], values: "-n -p" },
  bundle: { verbs: ["exec"], values: "" },
  mise: { verbs: ["exec", "x"], values: "" },
  coverage: { verbs: ["run"], values: "--source --omit --include --rcfile" },
  npm: { verbs: ["exec", "x"], values: "-p --package -w --workspace -c" },
  pnpm: { verbs: ["exec", "dlx"], values: "--filter -F --dir -C --package" },
  yarn: { verbs: ["exec", "dlx"], values: "-p --package" },
  bun: { verbs: ["x"], values: "" },
  op: { verbs: ["run"], values: "--env-file" },
  doppler: { verbs: ["run"], values: "-p -c" },
};
const DOCKER_VALUES = "-e --env -v --volume -w --workdir --name --network --net --env-file --entrypoint -u --user -p --publish --platform --mount --add-host --cap-add --cap-drop --memory -m --cpus --shm-size --gpus --label -l --hostname -h --ipc --pid --runtime --security-opt --tmpfs --ulimit --link --index";
const COMPOSE_VALUES = "-f --file -p --project-name --env-file --profile --project-directory --progress";

const TEST_WORD = /^(tests?|e2e|unittests?|runtests?|runtox|pytest|vitest|jest|playwright|cypress|rspec|phpunit)$/;
/** Words that say a test's surroundings are being made ready, built or read, not that tests run. */
const NOT_RUNNING =
  /^(build|rebuild|parallelize|assemble|compile|install|uninstall|setup|teardown|down|up|start|stop|restart|serve|lint|format|fmt|typecheck|type|types|typing|tsc|clean|prepare|deps|dependencies|fixtures?|generate|gen|codegen|update|upgrade|report|reports|reporter|upload|download|distribute|deploy|release|publish|list|harness|pull|push|init|seed|migrate|bundle|write|read|create|make|detect|comment|find|select|collect|shard|split|count|counts|compare|parse|merge|triage|summary|summarize|results?|env|image|images|containers?|docs?|open|watch|debug|copy|analy[sz]e|extract|fetch|get|set|check|validate|verify|add|remove|delete|cache|config|configure|plan|label|notify|post|send|server)$/;

/** Whether a script's, target's or lane's name says that running it runs tests: `test:unit`, `python-tests`, `runE2E`. */
export function isTestName(name) {
  const parts = String(name)
    .replace(/([a-z0-9])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  // "spec" on its own is as often an API description, so it counts only as the name's first word: `spec:unit`.
  const first = /^specs?$/.test(parts[0] ?? "") ? 0 : parts.findIndex((p) => TEST_WORD.test(p));
  if (first < 0) return false;
  // Before the test word, any such word is what the script does; after it, only the last one is ("test:e2e:install"),
  // since "test:build" or "test:server" names what is tested.
  if (parts.slice(0, first).some((p) => NOT_RUNNING.test(p))) return false;
  const last = parts.at(-1);
  return parts.length - 1 === first || !/^(install|setup|teardown|prepare|deps|dependencies|clean|update|report|reports|upload|lint|typecheck|watch|ui|open|debug|list|down|up|images?|containers?|seed|init|env|codegen|fixtures?|results?|summary|counts?|harness|matrix|reset)$/.test(last);
}

/** Flags that make a test tool list, describe or build itself instead of running. */
const NOT_A_RUN = /\s(--listTests|--list-tests|--list|--collect-only|--co|--version|--help|--no-run|--updateSnapshot|--setup-plan|--fixtures|--markers|--show-config)(\s|=|$)/;

const base = (w) => w.replace(/\\/g, "/").split("/").pop().replace(/\.(exe|cmd|bat)$/i, "");
const isAssignment = (w) => /^[A-Za-z_]\w*\+?=/.test(w);
/** The arguments that are not options, nor the value of one of `values`. */
function positionals(args, values = "") {
  const takes = new Set(values.split(" "));
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--") return [...out, ...args.slice(i + 1)];
    if (takes.has(args[i])) i += 1;
    else if (!args[i].startsWith("-") || args[i] === "-") out.push(args[i]);
  }
  return out;
}
/** What is left after a wrapper's own options, `skip` words and a `--`. */
function tail(args, values = "", skip = 0) {
  const takes = new Set(values.split(" "));
  let i = 0;
  let left = skip;
  for (; i < args.length; i += 1) {
    if (args[i] === "--") return args.slice(i + 1);
    if (takes.has(args[i])) i += 1;
    else if (args[i].startsWith("-") || isAssignment(args[i])) continue;
    else if (left > 0) left -= 1;
    else break;
  }
  return args.slice(i);
}

const nested = (script) => commandsIn([{ line: 0, text: script }]).some((c) => runs(c.words, 1));

/** Whether the command made of these words runs tests. */
function runs(input, depth = 0) {
  if (depth > 8) return false;
  let words = input;
  while (words.length && (/^(if|then|elif|else|do|while|until|!|\{|time)$/.test(words[0]) || isAssignment(words[0]))) words = words.slice(1);
  if (!words.length) return false;
  const [head, ...args] = words;
  const name = base(head).toLowerCase();
  const again = (w) => runs(w, depth + 1);
  // The words alone: a quoted argument with a space in it is a value, or a script that is judged command by command.
  const line = ` ${args.filter((a) => !/\s/.test(a)).join(" ")} `;
  // Whatever tool it is passed through, this lists the tests, or repairs files.
  if (/\s(--collect-only|--listTests|--list-tests|--fix)(\s|$)/.test(line)) return false;

  if (/^(bash|sh|zsh|dash|ash|pwsh|powershell)$/.test(name)) {
    const c = args.findIndex((a) => /^(-[a-z]*c|-command)$/i.test(a));
    if (c >= 0) return args[c + 1] ? nested(args[c + 1]) : false;
    const script = positionals(args, "-o -O")[0];
    return script ? isTestScript(script) : false;
  }
  if (name === "docker" || name === "podman" || name === "docker-compose") {
    const p = tail(args, name === "docker-compose" ? COMPOSE_VALUES : "");
    if (name !== "docker-compose" && p[0] !== "compose") {
      if (!/^(run|exec)$/.test(p[0] ?? "")) return false;
      // `--entrypoint bash image -c "..."` runs the entrypoint with what follows the image.
      const entry = p.find((w, i) => p[i - 1] === "--entrypoint") ?? p.find((w) => w.startsWith("--entrypoint="))?.slice(13);
      const rest = afterFirst(p.slice(1), DOCKER_VALUES);
      return again(entry ? [entry, ...rest] : rest);
    }
    const q = name === "docker-compose" ? p : tail(p.slice(1), COMPOSE_VALUES);
    return /^(run|exec)$/.test(q[0] ?? "") ? again(afterFirst(q.slice(1), DOCKER_VALUES)) : false;
  }
  if (RUNNERS.has(name)) {
    if (NOT_A_RUN.test(line) || args[0] === "list" || (name === "vitest" && args[0] === "bench") || (name === "jest" && args.includes("-u"))) return false;
    if (name === "tox" || name === "nox") {
      if (args.includes("-l")) return false;
      // An environment picked by name may be the linter's or the docs': `tox -e lint`.
      const picked = args.flatMap((a, i) => (/^(-e|-s|--session|--sessions|--env)$/.test(args[i - 1] ?? "") ? a.split(",") : /^(-e|-s)\w/.test(a) ? [a.slice(2)] : []));
      if (picked.length && picked.every((e) => /^(lint|docs?|format|fmt|mypy|typing|types?|typecheck|build|pre-?commit|flake8|ruff|black|pylint|release|publish)\b/i.test(e))) return false;
    }
    return true;
  }
  if (/^(python|pypy)[\d.]*$|^py$/.test(name)) {
    const m = args.indexOf("-m");
    const file = positionals(args, "-W -X -c")[0];
    if (m >= 0 && (!file || args.indexOf(file) > m)) {
      const mod = args[m + 1];
      if (/^(unittest|django|twisted\.trial)$/.test(mod ?? "")) return mod !== "django" || args.includes("test");
      return again([mod ?? "", ...args.slice(m + 2)]);
    }
    if (!file || args[0] === "-c") return false;
    if (/(^|\/)(manage|setup|runtests)\.py$/.test(file)) return /runtests/.test(file) || args.includes("test");
    return isTestScript(file);
  }
  if (name === "node" || name === "tsx" || name === "ts-node") {
    if (args.includes("--test")) return !NOT_A_RUN.test(line);
    const file = positionals(args, "-r --require --import --loader --env-file")[0];
    // Code given on the line prints a value: `node -p "require('./package.json').version"`. What comes after the script
    // is the script's own: `node scripts/run-tests.js -e staging`.
    const own = file ? args.slice(0, args.indexOf(file)) : args;
    if (own.some((a) => /^(-[pe]+|--print|--eval)$/.test(a))) return false;
    return Boolean(file) && isTestScript(file);
  }
  if (name === "npm" || name === "pnpm" || name === "yarn" || name === "bun") {
    // `-w` names a workspace for npm and is a switch for pnpm.
    const p = positionals(args, `--filter -F --prefix -C --dir --cwd --workspace --config${name === "npm" ? " -w" : ""}`);
    const exec = RUN_EXEC[name];
    if (exec.verbs.includes(p[0])) return again(tail(args.slice(args.indexOf(p[0]) + 1), exec.values));
    if (p[0] === "workspace" && name === "yarn") return again(["yarn", ...args.slice(args.indexOf(p[1]) + 1)]);
    if (p[0] === "workspaces" && name === "yarn") return p.includes("run") ? isTestName(p[p.indexOf("run") + 1] ?? "") : false;
    if (p[0] === "recursive" || p[0] === "multi") p.shift();
    if (/^(run|run-script|rum)$/.test(p[0] ?? "")) return isTestName(p[1] ?? "") || (name !== "npm" && RUNNERS.has(p[1] ?? "") && !NOT_A_RUN.test(line));
    if (p[0] === "test" || (name === "npm" && /^(t|tst|it|cit)$/.test(p[0] ?? ""))) return !NOT_A_RUN.test(line);
    if (name === "npm" || !p[0]) return false;
    if (/^(install|i|add|remove|rm|update|up|dedupe|publish|pack|link|store|config|why|list|ls|audit|import|cache|set|create|init|info|version|patch|deploy|rebuild|fetch|setup)$/.test(p[0])) return false;
    const own = args.slice(args.indexOf(p[0]));
    return RUNNERS.has(p[0]) || TASKS[p[0]] ? again(own) : isTestName(p[0]) || again(own);
  }
  if (name === "nx") {
    const t = args.flatMap((a, i) => (/^(-t|--target|--targets)$/.test(args[i - 1] ?? "") ? a.split(",") : /^(-t|--targets?)=/.test(a) ? a.split("=")[1].split(",") : []));
    const p = positionals(args, "-t --target --targets -p --projects --base --head --parallel --configuration -c --exclude");
    if (t.length) return t.some(isTestName);
    return /^(run-many|affected|graph|format:.*|release|report|reset)$/.test(p[0] ?? "") ? false : p[0] === "run" ? isTestName((p[1] ?? "").split(":").slice(1).join(":")) : isTestName(p[0] ?? "");
  }
  if (/^(gradle|gradlew|gw)$/.test(name)) return gradleTasks(args).some(isGradleTest);
  if (/^(mvn|mvnw|mvnd)$/.test(name)) {
    if (/\s-D(skipTests|maven\.test\.skip)(=true)?\s/.test(line)) return false;
    return positionals(args, "-f -pl -P -s -l -T -rf --file --projects").some((p) => /^(test|verify|integration-test|surefire:test|failsafe:(integration-test|verify))$/.test(p));
  }
  if (name === "fastlane") {
    const p = positionals(args, "--env").filter((a) => !a.includes(":"));
    const lane = /^(ios|android|mac)$/.test(p[0] ?? "") ? p[1] : p[0];
    return lane === "scan" || isTestName(lane ?? "");
  }
  if (name === "xcodebuild" || name === "xctool") return positionals(args, "-project -workspace -scheme -destination -sdk -configuration -testPlan -resultBundlePath -derivedDataPath -xctestrun -clonedSourcePackagesDirPath").some((p) => p === "test" || p === "test-without-building");
  if (name === "xctest") return true;
  if (name === "php") return args[0] === "artisan" ? args[1] === "test" : Boolean(args[0]) && again(args.slice(args.findIndex((a) => !a.startsWith("-"))));
  if (name === "ruby") return args.some((a) => /(_test|_spec|test_\w+)\.rb$/.test(a));
  if (name === "deno" && args[0] === "task") return isTestName(args[1] ?? "");
  if (name === "bun" && args[0] === "test") return true;
  if (name === "zig" && args[0] === "build") return args.slice(1).some(isTestName);
  if (name === "dart" && args[0] === "run") return /^(test|test:test)$/.test(args[1] ?? "") || isTestScript(args[1] ?? "");
  if (name === "dart" && /\.dart$/.test(args[0] ?? "")) return isTestScript(args[0]);
  if (name === "go" && args.some((a) => a === "-c" || a === "-list" || a.startsWith("-list="))) return false;
  if (name === "melos" && args[0] === "exec") return again(tail(args.slice(1), "--scope --ignore -c"));
  // Cargo's own wrappers: `cargo miri test`, `cargo hack test`.
  if (name === "cargo" && /^(miri|hack|insta|careful|xtask)$/.test(args[0] ?? "")) return again(["cargo", ...args.slice(1)]);
  if (TASKS[name]) {
    const p = positionals(args, "-C --manifest-path").filter((a) => !a.startsWith("+"));
    return TASKS[name].includes(p[0] ?? "") && !NOT_A_RUN.test(line) && !(p[0] === "nextest" && p[1] !== "run");
  }
  if (RUN_EXEC[name]) {
    const { verbs, values } = RUN_EXEC[name];
    const p = positionals(args, values);
    if (verbs.includes(p[0])) {
      const rest = tail(args.slice(args.indexOf(p[0]) + 1), values);
      // These also run scripts by name: `pdm run test`, `hatch run test:unit`.
      return again(rest) || (/^(hatch|pdm|rye|pixi|poetry|pipenv)$/.test(name) && isTestName(rest[0] ?? "") && !/[/.]/.test(rest[0]));
    }
    if (!TARGETS.has(name)) return false;
  }
  if (TARGETS.has(name)) return positionals(args, "-C -f -j -I -o -W --file --directory --filter -F --scope --concurrency --cwd").some((a) => !isAssignment(a) && a !== "run" && !/^\d+$/.test(a) && isTestName(a));
  if (name in WRAPPERS) return again(tail(args, WRAPPERS[name], POSITIONAL[name] ?? 0));
  // A script called by its path: `./run_tests android`, `e2e/cli/test-cli.sh`.
  return !head.includes("*") && (/[/\\]/.test(head) || /\.(sh|ps1|py|rb|pl)$/.test(head)) ? isTestScript(head) : false;
}

/** The words after the first one that is not an option: what `docker run IMAGE` or `docker exec NAME` runs. */
function afterFirst(args, values) {
  const rest = tail(args, values);
  return rest.slice(1);
}

/** A file whose own name says it runs tests: `run_tests.sh`, `test_api.py`, `release.test.mjs`. */
function isTestScript(path) {
  const file = base(path).replace(/\.(sh|bash|zsh|ps1|py|[cm]?[jt]s|rb|pl|php|dart)$/i, "");
  // `release.test.sh` is a test of the release script, whatever the first word says.
  return /\.tests?$/i.test(file) || isTestName(file.replace(/\$\{?\w+\}?|\*/g, ""));
}

function gradleTasks(args) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (/^(-x|--exclude-task|--tests|-p|--project-dir|-b|-c|-I|--init-script|-g|--console|--max-workers)$/.test(args[i])) i += 1;
    else if (!args[i].startsWith("-")) out.push(args[i].split(":").pop());
  }
  return out;
}
const isGradleTest = (task) =>
  /^(test|allTests|connectedCheck)$|^test[A-Z]\w*$|[a-z0-9]Tests?$/.test(task) &&
  !/^(compile|assemble|build|bundle|package|generate|process|lint|install|uninstall|publish|jar|kapt|ksp|clean|merge|jacoco|kover|pre)[A-Z]|^test(Classes|Fixtures\w*|Jar|Report\w*|SourcesJar)$/.test(task);

/** The commands of a script that run tests. */
export const testCommands = (commands) => commands.filter((c) => runs(c.words));
/** Whether a command names a test tool itself, and not only a script or target called after tests. */
export const usesRunner = ({ words }) => words.some((w) => RUNNERS.has(base(w)) || base(w) in TASKS || /^(gradlew?|mvnw?|xcodebuild|unittest|fastlane)$/.test(base(w)));
/** Whether one line of shell runs tests. */
export const runsTests = (text) => nested(String(text));

/**
 * Whether a command hands the choice to a variable, so its own words cannot say if it runs tests: `fastlane "$LANE"`.
 * With a step name that says so, that is reason enough to treat a workflow as one that tests, never to report a failure
 * as hidden.
 */
export const isOpenTask = ({ words }) => {
  const at = words.findIndex((w) => !isAssignment(w) && !/^(bundle|exec|sudo|npx|if|then|else|!)$/.test(w));
  return at >= 0 && (TARGETS.has(base(words[at])) || /^(fastlane|gradlew?|mvnw?|npm|pnpm|yarn|bun)$/.test(base(words[at]))) && words.slice(at + 1).some((w) => w.includes("$"));
};
