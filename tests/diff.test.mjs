import assert from "node:assert/strict";
import test from "node:test";
import { readReviewText } from "../client/review-target.ts";
import { activeMatchIndex, findMatches, locate, locateComment, MATCH_LIMIT, readLayout } from "../client/diff.ts";

const lines = [
  { type: "header", content: "@@ [s] @@" },
  { type: "remove", content: "A[S]e" },
  { type: "add", content: "xy[s]Z[s]" },
];
const source = { hunks: [{ oldStart: 20, newStart: 22, lines }] };
const file = {
  path: "one.txt",
  fileIndex: 0,
  top: 0,
  bottom: 70,
  gutterWidth: 20,
  headerHeight: 18,
  rowStart: 0,
  rowEnd: 1,
  isCollapsed: true,
  file: source,
};

test("finds case-insensitive literal occurrences in both sides of a collapsed file", () => {
  const hits = findMatches([file], "[s]");
  assert.deepEqual(
    hits.map((hit) => [hit.line, hit.start, hit.end]),
    [
      [1, 1, 4],
      [2, 2, 5],
      [2, 6, 9],
    ]
  );
  assert.deepEqual(findMatches([file], ""), []);
});

test("uses wrapped grapheme widths on the correct side of a split diff", () => {
  const hit = findMatches([file], "[s]")[1];
  const row = {
    kind: "line",
    top: 18,
    cells: [
      { sourceIdentity: { hunkIndex: 0, lineIndex: 1 }, fragments: [] },
      {
        sourceIdentity: { hunkIndex: 0, lineIndex: 2 },
        fragments: [
          {
            start: 0,
            end: 3,
            top: 0,
            graphemes: [
              { start: 0, end: 1, width: 6 },
              { start: 1, end: 2, width: 7 },
              { start: 2, end: 3, width: 5 },
            ],
          },
          {
            start: 3,
            end: 5,
            top: 18,
            graphemes: [
              { start: 3, end: 4, width: 8 },
              { start: 4, end: 5, width: 5 },
            ],
          },
        ],
      },
    ],
  };
  const layout = readLayout({
    files: [{ ...file, isCollapsed: false }],
    rows: [row],
    lineHeight: 18,
    viewportWidth: 400,
    wrapLines: true,
  });
  assert.ok(layout);
  const destination = locate(layout, layout.files[0], hit);
  assert.deepEqual(destination.spans, [
    { x: 241, top: 18, width: 5 },
    { x: 228, top: 36, width: 13 },
  ]);
});

test("keeps the selected occurrence on the same side and column when context is prepended", () => {
  const changed = ["header", "remove", "add"].map((type) => ({ type, content: "x x" }));
  const search = (oldStart, newStart, lines) =>
    findMatches([{ ...file, file: { hunks: [{ oldStart, newStart, lines }] } }], "x");
  const before = search(20, 20, changed);
  const after = search(19, 19, [changed[0], { type: "context", content: "x" }, ...changed.slice(1)]);
  assert.deepEqual(before.map((hit) => activeMatchIndex(after, hit)), [1, 2, 3, 4]);
});

test("keeps one extra result to distinguish the cap from an exact count", () => {
  const fileWithMatches = {
    ...file,
    file: { hunks: [{ oldStart: 0, newStart: 1, lines: [{ type: "add", content: "a".repeat(MATCH_LIMIT + 50) }] }] },
  };
  assert.equal(findMatches([fileWithMatches], "a").length, MATCH_LIMIT + 1);
});

test("review anchors distinguish split sides, unified context coordinates, and replaced text", () => {
  const target = { oldLineNumber: 4, newLineNumber: 5, content: "keep", lineType: "context" };
  const left = { reviewTarget: { ...target, side: "old" } };
  const right = { reviewTarget: { ...target, side: "new" } };
  const model = (cells) => ({
    lineHeight: 15,
    rows: [{ top: 48, height: 75, reviewHeight: 45, cells }],
  });
  const comment = {
    filePath: file.path,
    side: "old",
    lineNumber: 4,
    context: { targetLine: { content: "keep", type: "context" } },
  };
  assert.deepEqual(locateComment(model([right]), file, comment), {
    top: 48,
    height: 30,
    column: 0,
    columns: 1,
  });
  assert.deepEqual(
    locateComment(model([left, right]), file, { ...comment, side: "new", lineNumber: 5 }),
    { top: 48, height: 30, column: 1, columns: 2 }
  );
  assert.equal(
    locateComment(model([left, right]), file, { ...comment, filePath: "another.txt" }),
    undefined
  );
  assert.equal(
    locateComment(model([left, right]), file, {
      ...comment,
      context: { targetLine: { content: "changed", type: "context" } },
    }),
    undefined
  );
});

test("recovers provider-rendered reviews only when the excerpt identifies every target", () => {
  const text = [
    "Please review.",
    "Paseo review attachment (all)",
    "CWD: /work",
    "Base: main",
    "",
    "Comment 1: src/a.ts:old:2",
    "First line",
    "Second line",
    "@@ -1,2 +1,2 @@",
    "   1  1  same",
    ">  2  - -old",
    "",
    "Comment 2: src/b.ts:new:1",
    "Second comment",
    "@@ -0,0 +1 @@",
    ">  -  1 +  keep whitespace  ",
  ].join("\n");
  const parsed = readReviewText(text);
  assert.equal(parsed.prompt, "Please review.");
  assert.deepEqual(
    parsed.reviews[0].comments.map((c) => [
      c.filePath,
      c.side,
      c.body,
      c.context.targetLine.content,
    ]),
    [
      ["src/a.ts", "old", "First line\nSecond line", "old"],
      ["src/b.ts", "new", "Second comment", "  keep whitespace  "],
    ]
  );
  assert.equal(readReviewText(text + "\nThis is my own prose."), undefined);
  assert.equal(readReviewText(text.replace(":old:2", ":old:3")), undefined);
});
