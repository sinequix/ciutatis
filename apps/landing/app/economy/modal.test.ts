// The page behind a dialog: who keeps it still, and where the focus goes when what opened the dialog is gone.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/modal.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { backTo, holdStill, trailOf } from "./modal";

test("the page moves again when the last dialog closes, in whatever order they close", () => {
  for (const before of ["", "clip"]) {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [0, 2, 1]]) {
      const root = { style: { overflow: before } };
      const releases = [holdStill(root), holdStill(root), holdStill(root)];
      for (const [step, at] of order.entries()) {
        assert.equal(root.style.overflow, "hidden");
        releases[at]!();
        // Letting go twice counts once.
        releases[at]!();
        assert.equal(root.style.overflow, step === order.length - 1 ? before : "hidden");
      }
      // And the next one starts from there.
      const release = holdStill(root);
      assert.equal(root.style.overflow, "hidden");
      release();
      assert.equal(root.style.overflow, before);
    }
  }
});

interface Node {
  name: string;
  isConnected: boolean;
  parentElement: Node | null;
  closest: (selector: string) => unknown;
}
const node = (name: string, parentElement: Node | null, shut = false): Node => ({ name, isConnected: true, parentElement, closest: () => (shut ? {} : null) });

test("the focus goes back to what opened the dialog, or to the nearest thing around it that is still there", () => {
  const body = node("body", null);
  const main = node("main", body);
  const strip = node("strip", main);
  const button = node("button", strip);
  const trail = trailOf(button, body);
  assert.deepEqual(trail.map((item) => item.name), ["button", "strip", "main"]);
  assert.equal(backTo(trail), button);
  button.isConnected = false;
  assert.equal(backTo(trail), strip);
  strip.isConnected = false;
  assert.equal(backTo(trail), main);
  main.isConnected = false;
  assert.equal(backTo(trail), null);
  // Nothing had the focus: there is nothing to give it back to.
  assert.deepEqual(trailOf(body, body), []);
  assert.deepEqual(trailOf(null, body), []);
});

test("the focus does not go into a dialog that is closed", () => {
  const body = node("body", null);
  const page = node("page", body);
  const inside = node("inside", node("dialog", page, true), true);
  assert.equal(backTo(trailOf(inside, body)), page);
});
