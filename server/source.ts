import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { setImmediate } from "node:timers/promises";
import {
  highlightCodeWithBudget,
  HIGHLIGHT_MAX_SOURCE_BYTES,
  isLanguageSupported,
} from "@getpaseo/highlight";
import type { RpcInput } from "@getpaseo/plugin";
import type { contextRpc } from "../shared/context";

const git = promisify(execFile);
const maxBytes = 16 * 1024 * 1024;
const sizeError = "Context requires a text file of 16 MiB or less.";
const staleError = "File changed. Retry after the diff refreshes.";
type Request = RpcInput<typeof contextRpc>;

function resolvePath(workspace: string, repo: string, path: string) {
  if (
    isAbsolute(path) ||
    path.includes("\0") ||
    path
      .split(sep === "/" ? "/" : /[\\/]/)
      .some((part) => !part || [".", "..", ".git"].includes(part.toLowerCase()))
  )
    throw new Error("Invalid diff path.");
  const target = resolve(repo, path);
  const local = relative(workspace, target);
  if (!local || isAbsolute(local) || local === ".." || local.startsWith(".." + sep))
    throw new Error("File is outside this workspace.");
  return target;
}

async function worktreeBytes(target: string) {
  if ((await realpath(target)) !== target) throw new Error("Context is unavailable for symbolic links.");
  const file = await open(
    target,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error(sizeError);
    const buffer = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size !== stat.size) throw new Error(staleError);
    return buffer.subarray(0, size);
  } finally {
    await file.close();
  }
}

async function baseCommit(cwd: string, ref: string | null) {
  if (ref === null) return "HEAD";
  const commit = (
    await git("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], { cwd })
  ).stdout.trim();
  try {
    return (await git("git", ["merge-base", commit, "HEAD"], { cwd })).stdout.trim();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 1) return commit;
    throw error;
  }
}

async function blob(cwd: string, rev: string, path: string) {
  try {
    return (
      await git("git", ["cat-file", "blob", rev + ":" + path], {
        cwd,
        encoding: "buffer",
        maxBuffer: maxBytes,
      })
    ).stdout;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
      throw new Error(sizeError);
    throw new Error("Could not read the Git version of this file. Refresh the diff and retry.");
  }
}

// Count all LF-delimited lines, but decode only the requested page and its nearby anchor.
function excerpt(bytes: Buffer, start: number, count: number, anchorStart = 0, anchorCount = 0) {
  if (bytes.includes(0)) throw new Error("Context is unavailable for binary files.");
  const lines: string[] = [],
    anchor: string[] = [];
  let total = 0;
  let byteStart = bytes.length;
  let byteEnd = bytes.length;
  for (let at = 0; at < bytes.length; total++) {
    const lf = bytes.indexOf(10, at);
    const end = lf < 0 ? bytes.length : lf;
    const inPage = total >= start && total < start + count,
      inAnchor = total >= anchorStart && total < anchorStart + anchorCount;
    if (inPage || inAnchor) {
      const line = bytes.toString(
        "utf8",
        at,
        lf >= 0 && end > at && bytes[end - 1] === 13 ? end - 1 : end
      );
      if (inPage) {
        if (!lines.length) byteStart = at;
        byteEnd = lf < 0 ? bytes.length : lf + 1;
        lines.push(line);
      }
      if (inAnchor) anchor.push(line);
    }
    at = end + 1;
  }
  return { lines, anchor, total, byteStart, byteEnd };
}

let lastParse: { key: string; tokens: ReturnType<typeof highlightCodeWithBudget> } | undefined;

async function syntaxForPage(
  bytes: Buffer,
  path: string,
  revision: string,
  start: number,
  page: ReturnType<typeof excerpt>
) {
  const budget = HIGHLIGHT_MAX_SOURCE_BYTES;
  if (!page.lines.length || !isLanguageSupported(path) || page.byteEnd - page.byteStart > budget) return;

  // Keep the start of the file whenever it fits so strings and comments retain their opening delimiter.
  let from = Math.max(0, page.byteEnd - budget);
  if (from > 0) from = bytes.indexOf(10, from - 1) + 1;
  let to = Math.min(bytes.length, from + budget);
  if (to < bytes.length) to = bytes.lastIndexOf(10, to - 1) + 1;
  const key = JSON.stringify([path, revision, from, to]);
  if (lastParse?.key !== key) {
    const code = bytes.toString("utf8", from, to).replace(/\r\n/g, "\n");
    lastParse = { key, tokens: highlightCodeWithBudget(code, path, { yieldToEventLoop: setImmediate }) };
  }
  const highlighted = await lastParse.tokens;
  if (!highlighted) return;
  let first = start;
  if (from) {
    first = 0;
    for (let i = from; i < page.byteStart; i++) if (bytes[i] === 10) first++;
  }
  return highlighted.slice(first, first + page.lines.length);
}

export async function readContext(directory: string, request: Request) {
  const workspace = await realpath(directory);
  const repo = (await git("git", ["rev-parse", "--show-toplevel"], { cwd: workspace })).stdout.replace(
    /\r?\n$/,
    ""
  );
  const target = resolvePath(workspace, repo, request.path);
  resolvePath(workspace, repo, request.oldPath);
  const base = await baseCommit(repo, request.baseRef);
  const before = await blob(repo, base, request.oldPath);
  const after =
    request.source === "HEAD" ? await blob(repo, "HEAD", request.path) : await worktreeBytes(target);
  const revision = createHash("sha256")
    .update(String(before.length) + ":")
    .update(before)
    .update(after)
    .digest("hex");
  const page = excerpt(after, request.start, request.count, request.anchorStart, request.anchor.length);
  const original = excerpt(before, request.oldStart, request.count);
  const normalize = (line: string) =>
    request.ignoreWhitespace ? line.replace(/[ \t\r\f\v]/g, "") : line;
  if (
    (request.revision && revision !== request.revision) ||
    request.anchor.length !== page.anchor.length ||
    request.anchor.some(
      (line, i) => normalize(page.anchor[i].replace(/\r$/, "")) !== normalize(line.replace(/\r$/, ""))
    ) ||
    original.lines.length !== page.lines.length ||
    original.lines.some((line, i) => normalize(line) !== normalize(page.lines[i]))
  )
    throw new Error(staleError);
  const tokens = await syntaxForPage(after, request.path, revision, request.start, page);
  return { lines: page.lines, tokens, total: page.total, revision };
}
