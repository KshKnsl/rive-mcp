import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyProviderSelectionKey,
  applyProviderSelectionInput,
  renderProviderMenu,
} from "../mcp-server/setup-prompt.mjs";

const providers = [
  { id: "cursor", editor: "Cursor" },
  { id: "codex", editor: "Codex / ChatGPT desktop" },
];

test("renderProviderMenu shows numbered checklist rows", () => {
  const menu = renderProviderMenu(providers, new Set(["cursor"]), {
    mcpRootHint: "/tmp/project",
    activeIndex: 0,
  });
  assert.match(menu, />\s+\[x\]\s+1\.\s+Cursor/);
  assert.match(menu, /\[ \]\s+2\.\s+Codex/);
  assert.match(menu, /Space toggle/);
  assert.match(menu, /RIVE_MCP_ROOT/);
});

test("keyboard selection supports navigation, toggling, and confirmation", () => {
  const selected = new Set();
  const state = { activeIndex: 0, pendingInput: "", message: "" };

  assert.equal(
    applyProviderSelectionKey(providers, selected, state, { name: "down" }).action,
    "updated"
  );
  assert.equal(state.activeIndex, 1);
  assert.equal(
    applyProviderSelectionKey(providers, selected, state, { name: "space" }).action,
    "updated"
  );
  assert.deepEqual([...selected], ["codex"]);
  assert.equal(
    applyProviderSelectionKey(providers, selected, state, { name: "return" }).action,
    "confirm"
  );
});

test("keyboard selection preserves numbered entry and cancel behavior", () => {
  const selected = new Set();
  const state = { activeIndex: 0, pendingInput: "", message: "" };

  applyProviderSelectionKey(providers, selected, state, { name: "1", sequence: "1" });
  const submit = applyProviderSelectionKey(providers, selected, state, {
    name: "return",
  });
  assert.deepEqual(submit, { action: "submit", input: "1" });
  assert.equal(
    applyProviderSelectionKey(providers, selected, state, { name: "q", sequence: "q" })
      .action,
    "cancel"
  );
});

test("applyProviderSelectionInput toggles by number and supports all/clear", () => {
  const selected = new Set();
  assert.equal(applyProviderSelectionInput(providers, selected, "1").action, "updated");
  assert.deepEqual([...selected], ["cursor"]);
  assert.equal(applyProviderSelectionInput(providers, selected, "1").action, "updated");
  assert.equal(selected.size, 0);
  assert.equal(applyProviderSelectionInput(providers, selected, "all").action, "updated");
  assert.equal(selected.size, 2);
  assert.equal(applyProviderSelectionInput(providers, selected, "c").action, "updated");
  assert.equal(selected.size, 0);
});

test("applyProviderSelectionInput rejects out of range numbers", () => {
  const selected = new Set();
  assert.throws(
    () => applyProviderSelectionInput(providers, selected, "9"),
    /No option 9/
  );
});