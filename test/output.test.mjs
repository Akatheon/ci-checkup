import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defaultReportPath, shouldOpen } from "../src/cli/output.mjs";

test("a report goes to a folder of its own, never the folder the command runs in", () => {
  const path = defaultReportPath("checkup", "fastapi/fastapi", {});
  assert.equal(path, join(tmpdir(), "ci-checkup", "checkup-fastapi-fastapi.html"));
  assert.ok(!path.startsWith(process.cwd()));
  assert.equal(defaultReportPath("bill", "o/r", { CI_CHECKUP_DIR: "/x" }), join("/x", "bill-o-r.html"));
});

test("a report opens at a terminal or inside a coding agent, never in CI or when asked not to", () => {
  assert.equal(shouldOpen({ env: {}, isTTY: true }), true);
  assert.equal(shouldOpen({ env: { CLAUDECODE: "1" }, isTTY: false }), true);
  assert.equal(shouldOpen({ env: {}, isTTY: false }), false);
  assert.equal(shouldOpen({ env: { CI: "true" }, isTTY: true }), false);
  assert.equal(shouldOpen({ noOpen: true, env: {}, isTTY: true }), false);
});
