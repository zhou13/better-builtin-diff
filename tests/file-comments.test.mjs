import assert from "node:assert/strict";
import test from "node:test";
import { fileComment, fileLocation } from "../shared/file-comments.ts";

test("a file comment preserves the displayed source and exact path", () => {
  const path = "docs/长 #1:%20.txt";
  const comment = fileComment(path, "/checkout/" + path, 42, "First\nsecond", "  value();");
  assert.deepEqual(fileLocation(comment.identifier), { path, line: 42 });
  assert.equal(decodeURIComponent(new URL(comment.url).pathname), "/checkout/" + path);
  assert.equal(new URL(comment.url).hash, "#L42");
  assert.equal(comment.text, path + ":42\n>   value();\n\nFirst\nsecond");
  assert.notEqual(fileComment(path, "/checkout/" + path, 42, "First\nsecond").id, comment.id);
});

test("file URLs handle Windows drive and network paths and POSIX backslashes", () => {
  assert.equal(fileComment("a.ts", "C:\\a.ts", 1, "x").url, "file:///C:/a.ts#L1");
  assert.equal(fileComment("a.ts", "\\\\server\\share\\a.ts", 1, "x").url, "file://server/share/a.ts#L1");
  assert.equal(fileComment("a\\b.ts", "/a\\b.ts", 1, "x").url, "file:///a%5Cb.ts#L1");
  for (const ref of ["a:0", "a:-1", "a:1.5", "a:9007199254740992"])
    assert.equal(fileLocation(ref), undefined);
});
