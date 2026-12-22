import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMMANDS, HELP } from "../src/cli/help.mjs";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const plugin = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));
const market = JSON.parse(readFileSync(new URL("../.claude-plugin/marketplace.json", import.meta.url), "utf8"));

test("every command the README shows is one the command line takes, with options its help lists", () => {
  const uses = [...readme.matchAll(/(?:npx (?:-y )?)?ci-checkup(?:@latest)? ([^\s`|]+)((?: [^`\n|]*)?)/g)];
  assert.ok(uses.length >= 5);
  for (const [, word, tail] of uses) {
    const isRepo = word.includes("/") || word.startsWith("-") || word === "<command>";
    assert.ok(isRepo || COMMANDS.includes(word), `README runs an unknown command: ci-checkup ${word}`);
    for (const [option] of `${word} ${tail}`.matchAll(/--[a-z][a-z-]*/g)) {
      if (option === "--marketplace" || option === "--skill") continue; // the plugin and skill install lines, not this command line
      assert.ok(HELP.includes(option), `README uses ${option}, which --help does not list`);
    }
  }
});

test("one name everywhere: the package, its commands, the plugin and the marketplace entry", () => {
  assert.equal(pkg.name, "ci-checkup");
  assert.deepEqual(Object.keys(pkg.bin).sort(), ["ci-checkup", "ci-checkup-mcp"]);
  assert.equal(plugin.name, "ci-checkup");
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].version, plugin.version);
  assert.equal(plugin.version, pkg.version);
  const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
  const server = read("server.json");
  for (const x of [server, server.packages[0], read("plugin.json"), read("gemini-extension.json")]) assert.equal(x.version, pkg.version);
  assert.equal(server.name, pkg.mcpName, "the MCP Registry checks the package names the server");
  assert.ok(server.description.length <= 100);
  assert.match(HELP, new RegExp(pkg.version.replaceAll(".", "\\.")));
  assert.equal(market.renames["turbo-ci"], "ci-checkup");
  assert.equal(plugin.mcpServers, undefined, "the plugin starts no server by default");
});

test("the package ships the faces its reports embed, with their licences", async () => {
  const { existsSync } = await import("node:fs");
  assert.ok(pkg.files.includes("assets"));
  for (const file of ["Fraunces-Variable.woff2", "Fraunces-Italic-Variable.woff2", "Geist-Variable.woff2", "GeistMono-Variable.woff2", "OFL-Fraunces.txt", "OFL-Geist.txt"]) {
    assert.ok(existsSync(new URL(`../assets/fonts/${file}`, import.meta.url)), `assets/fonts/${file} is missing`);
  }
});

test("every Action the kit shows is pinned by its full commit SHA, with the version in a comment", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files = ["README.md", "examples/every-test-ran.yml", ...readdirSync(new URL("../skills/", import.meta.url)).map((d) => `skills/${d}/SKILL.md`)];
  let seen = 0;
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    for (const [line] of text.matchAll(/uses: (?:akatheon\/turbo|Akatheon\/ci-checkup\/actions\/[\w-]+)@\S+.*/gi)) {
      seen++;
      assert.match(line, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${file}: ${line}`);
    }
    assert.doesNotMatch(text, /Akatheon\/ci-kit\b/, `${file} still names the old repository`);
  }
  assert.ok(seen >= 6);
});

test("the Discord invite is one address wherever the kit prints it", async () => {
  const { readdirSync } = await import("node:fs");
  const { KIT } = await import("../src/config.mjs");
  assert.match(KIT.discord, /^https:\/\/discord\.gg\/[A-Za-z0-9-]{2,32}$/);
  assert.ok(readme.includes(KIT.discord), "README");
  assert.ok(HELP.includes(KIT.discord), "--help");
  const files = ["README.md", ...readdirSync(new URL("../skills/", import.meta.url)).map((d) => `skills/${d}/SKILL.md`)];
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    for (const [link] of text.matchAll(/https:\/\/discord\.(?:gg|com\/invite)\/[A-Za-z0-9-]+/g)) assert.equal(link, KIT.discord, file);
  }
});
