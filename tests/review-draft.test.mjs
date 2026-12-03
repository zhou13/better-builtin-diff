import assert from "node:assert/strict";
import test from "node:test";
import { draftRemovals } from "../client/review-draft.ts";

const comment = { filePath: "src/index.ts", side: "new", lineNumber: 8, body: "Check this." };

function draftWith(entries) {
  let saved = entries;
  return {
    comments: () => saved,
    remove: (id) => {
      saved = saved.filter((entry) => entry.id !== id);
    },
  };
}

test("each identical comment has its own delete action, including after a sibling was removed", () => {
  const other = { ...comment, side: "old", id: "other" };
  const draft = draftWith([other, { ...comment, id: "first" }, { ...comment, id: "second" }]);
  const [first, second] = draftRemovals(draft, [comment, comment]);
  assert.equal(second(), true);
  assert.deepEqual(
    draft.comments().map((entry) => entry.id),
    ["other", "first"]
  );
  assert.equal(second(), false);
  assert.equal(first(), true);
  assert.deepEqual(draft.comments(), [other]);
});

test("a stale card cannot delete an edited comment or a replacement at the same line", () => {
  const saved = [{ ...comment, id: "old" }];
  const draft = draftWith(saved);
  const [remove] = draftRemovals(draft, [comment]);
  saved[0] = { ...comment, id: "old", body: "An edit" };
  assert.equal(remove(), false);
  saved[0] = { ...comment, id: "replacement" };
  assert.equal(remove(), false);
  assert.equal(draft.comments()[0].id, "replacement");
});

test("a stale attachment cannot bind the wrong duplicate while Changes is updating", () => {
  const draft = draftWith([{ ...comment, id: "second" }]);
  assert.deepEqual(draftRemovals(draft, [comment, comment]), []);
  assert.equal(draft.comments()[0].id, "second");
});
