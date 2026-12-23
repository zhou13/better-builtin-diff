import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { contextRange, expand, gapActions, remaining, samePatch } from "../client/context.ts";
import { readContext } from "../server/source.ts";

test("restoring expanded context requires the same file, hunk locations and changes", () => {
  const file = {
    path: "a.txt",
    hunks: [
      {
        oldStart: 12,
        newStart: 13,
        oldCount: 1,
        newCount: 1,
        lines: [{ type: "context", content: "first" }],
      },
    ],
  };
  const fresh = structuredClone(file);
  assert.equal(samePatch(file, fresh), true);
  assert.equal(samePatch(file, { ...fresh, path: "b.txt" }), false);
  assert.equal(samePatch(file, expand(fresh, 0, "down", ["extra"])), false);
  fresh.hunks[0].lines[0].content = "other";
  assert.equal(samePatch(file, fresh), false);
});

test("expansion from both sides of a gap meets without duplicating a line after an insertion", () => {
  const header = { type: "header", content: "@@ -1 +1 @@ function name" };
  const h = {
    oldStart: 1,
    oldCount: 1,
    newStart: 1,
    newCount: 2,
    lines: [header, { type: "context", content: "one" }, { type: "add", content: "extra" }],
  };
  const next = {
    oldStart: 39,
    oldCount: 1,
    newStart: 40,
    newCount: 1,
    lines: [header, { type: "context", content: "end" }],
  };
  const file = { hunks: [h, next] };
  assert.deepEqual(gapActions(file, 0), []);
  assert.deepEqual(gapActions(file, 1), [
    { hunkIndex: 1, direction: "up", available: 37 },
    { hunkIndex: 0, direction: "down", available: 37 },
  ]);
  assert.deepEqual(gapActions(file, 2, 44), [{ hunkIndex: 1, direction: "down", available: 4 }]);
  const page = Array.from({ length: 30 }, (_, i) => String(i + 2));
  const first = expand(file, 0, "down", page);
  assert.equal(remaining(first, 0, "down"), 7);
  assert.equal(remaining(first, 1, "up"), 7);
  assert.deepEqual(contextRange(next, "up", 7), {
    oldStart: 31,
    start: 32,
    count: 7,
    anchor: ["end"],
    anchorStart: 39,
  });
  const all = expand(
    first,
    1,
    "up",
    Array.from({ length: 7 }, (_, i) => String(i + 32))
  );
  assert.equal(remaining(all, 1, "up"), 0);
  assert.equal(remaining(all, 1, "down", 40), 0);
  assert.deepEqual(gapActions(all, 1), []);
  assert.deepEqual(gapActions(all, 2, 40), []);
  assert.equal(all.hunks[1].lines[0].content, "@@ -32,8 +33,8 @@ function name");
  assert.equal(all.hunks[1].lines.at(-1), next.lines.at(-1));
  assert.equal(h.lines.length, 3);
});

test("zero-length hunk ranges use the gap after the numbered line", () => {
  const h = {
    oldStart: 7,
    oldCount: 0,
    newStart: 8,
    newCount: 1,
    lines: [
      { type: "header", content: "@@ -7,0 +8 @@" },
      { type: "add", content: "eight" },
    ],
  };
  assert.equal(remaining({ hunks: [h] }, 0, "up"), 7);
  assert.deepEqual(gapActions({ hunks: [h] }, 0), [{ hunkIndex: 0, direction: "up", available: 7 }]);
  assert.equal(contextRange(h, "up", 7).oldStart, 0);
  const after = expand({ hunks: [h] }, 0, "down", ["nine"]).hunks[0];
  assert.equal(after.oldStart, 8);
  assert.equal(after.newStart, 8);
  assert.equal(after.lines[0].content, "@@ -8,1 +8,2 @@");
});

test("reads the selected Git comparison, validates both sides, and preserves blank lines and EOF", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "paseo-context-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "commit.gpgSign=false",
      "-C",
      dir,
      ...args,
    ]);
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  const path = "file with spaces.txt";
  await writeFile(join(dir, path), "original\r\n\r\ntail");
  git("add", "--", path);
  git("commit", "-qm", "Base");
  git("switch", "-qc", "topic");
  await writeFile(join(dir, path), "committed\r\n\r\ntail");
  git("commit", "-qam", "Edit first line");
  await writeFile(join(dir, path), "worktree\r\n\r\ntail");
  const request = {
    path,
    oldPath: path,
    baseRef: "refs/heads/main",
    source: "HEAD",
    oldStart: 1,
    start: 1,
    count: 30,
    anchorStart: 0,
    anchor: ["committed"],
    ignoreWhitespace: false,
  };
  assert.deepEqual((await readContext(dir, request)).lines, ["", "tail"]);
  await assert.rejects(readContext(dir, { ...request, source: "worktree" }), /File changed/);
  const work = { ...request, baseRef: null, source: "worktree", anchor: ["worktree"] };
  const result = await readContext(dir, work);
  assert.equal(result.total, 3);
  await assert.rejects(
    readContext(dir, { ...work, baseRef: "refs/heads/main", revision: result.revision }),
    /File changed/
  );
  await writeFile(join(dir, path), "worktree\r\n\r\nstale");
  await assert.rejects(readContext(dir, work), /File changed/);
  await writeFile(join(dir, path), "worktree\r\n\r\nt a i l");
  assert.deepEqual((await readContext(dir, { ...work, ignoreWhitespace: true })).lines, ["", "t a i l"]);
  await assert.rejects(
    readContext(dir, { ...work, ignoreWhitespace: true, revision: result.revision }),
    /File changed/
  );
  await assert.rejects(readContext(dir, { ...work, path: "../escape" }), /Invalid diff path/);
});

test("expanded context keeps native syntax tokens across page boundaries and revisions", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "paseo-syntax-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = "colors.ts";
  const source = ["/*", 'const s = "雪";', "*/", 'const s = "雪";', "", "void s;"];
  const write = () => writeFile(join(dir, path), source.join("\r\n"));
  await write();
  const git = (...args) =>
    execFileSync("git", [
      "-C",
      dir,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "commit.gpgSign=false",
      ...args,
    ]);
  git("init", "-q", "-b", "main");
  git("add", "--", path);
  git("commit", "-qm", "Base");
  const request = {
    path,
    oldPath: path,
    baseRef: null,
    source: "worktree",
    oldStart: 1,
    start: 1,
    count: 3,
    anchor: [],
    anchorStart: 0,
    ignoreWhitespace: false,
  };
  const page = await readContext(dir, request);
  assert.deepEqual(page.tokens[0], [{ text: source[1], style: "comment" }]);
  assert.ok(page.tokens[2].some((token) => token.text === '"雪"' && token.style === "string"));
  assert.deepEqual(
    page.tokens.map((tokens) => tokens.map((token) => token.text).join("")),
    page.lines
  );
  const hunk = {
    oldStart: 5,
    oldCount: 1,
    newStart: 5,
    newCount: 1,
    lines: [
      { type: "header", content: "@@ -5 +5 @@" },
      { type: "context", content: "" },
    ],
  };
  const file = expand({ hunks: [hunk] }, 0, "up", page.lines, page.tokens);
  assert.deepEqual(
    file.hunks[0].lines.slice(1, -1).map((line) => line.tokens),
    page.tokens
  );
  source[0] = "//";
  await write();
  const updated = await readContext(dir, request);
  assert.ok(updated.tokens[0].some((token) => token.style === "keyword"));
  const committed = await readContext(dir, { ...request, source: "HEAD" });
  assert.deepEqual(committed.tokens, page.tokens);

  source[0] = "/*";
  source.unshift("//" + "x".repeat(800 * 1024));
  await write();
  git("commit", "-qam", "Add a long prefix");
  const distant = await readContext(dir, { ...request, start: 2, oldStart: 2 });
  assert.deepEqual(distant.tokens, page.tokens);
});
