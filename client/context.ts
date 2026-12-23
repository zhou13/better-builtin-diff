import type { ParsedDiffFile } from "@getpaseo/protocol/messages";

export type FileDiff = ParsedDiffFile;
export type Direction = "up" | "down";
type Hunk = FileDiff["hunks"][number];

export function samePatch(a: FileDiff, b: FileDiff) {
  return (
    a === b ||
    (a.path === b.path &&
      a.oldPath === b.oldPath &&
      a.status === b.status &&
      a.isNew === b.isNew &&
      a.isDeleted === b.isDeleted &&
      a.hunks.length === b.hunks.length &&
      a.hunks.every((h, i) => {
        const other = b.hunks[i];
        return (
          h === other ||
          (h.oldStart === other.oldStart &&
            h.newStart === other.newStart &&
            h.oldCount === other.oldCount &&
            h.newCount === other.newCount &&
            h.lines.length === other.lines.length &&
            h.lines.every(
              (line, j) =>
                line.type === other.lines[j].type && line.content === other.lines[j].content
            ))
        );
      }))
  );
}

function offset(start: number, count: number) {
  return count === 0 ? start : start - 1;
}

function gap(hunk: Hunk, previous?: Hunk) {
  const old =
    offset(hunk.oldStart, hunk.oldCount) -
    (previous ? offset(previous.oldStart, previous.oldCount) + previous.oldCount : 0);
  const next =
    offset(hunk.newStart, hunk.newCount) -
    (previous ? offset(previous.newStart, previous.newCount) + previous.newCount : 0);
  return old === next ? Math.max(0, next) : 0;
}

export function remaining(file: FileDiff, index: number, direction: Direction, total?: number) {
  const h = file.hunks[index];
  if (direction === "up") return gap(h, file.hunks[index - 1]);
  if (index + 1 < file.hunks.length) return gap(file.hunks[index + 1], h);
  if (total !== undefined) return Math.max(0, total - offset(h.newStart, h.newCount) - h.newCount);
  // With ordinary Git context a hunk ending in a change reaches EOF. Otherwise the tail is unknown.
  return h.lines.at(-1)?.type === "context" ? Infinity : 0;
}

export function gapActions(file: FileDiff, gapIndex: number, total?: number) {
  const actions: { hunkIndex: number; direction: Direction; available: number }[] = [];
  const previous = file.hunks[gapIndex - 1];
  const next = file.hunks[gapIndex];
  if (!previous && !next) return actions;
  const available = next ? gap(next, previous) : remaining(file, gapIndex - 1, "down", total);
  if (available <= 0) return actions;
  if (next) actions.push({ hunkIndex: gapIndex, direction: "up", available });
  if (previous) actions.push({ hunkIndex: gapIndex - 1, direction: "down", available });
  return actions;
}

export function contextRange(h: Hunk, direction: Direction, count: number) {
  const first = offset(h.newStart, h.newCount);
  const contents = h.lines
    .filter((line) => line.type === "context" || line.type === "add")
    .map((line) => line.content);
  const up = direction === "up";
  const anchor = up ? contents.slice(0, 3) : contents.slice(-3);
  const end = first + h.newCount;
  const old = offset(h.oldStart, h.oldCount);
  return {
    oldStart: up ? old - count : old + h.oldCount,
    start: up ? first - count : end,
    count,
    anchor,
    anchorStart: up ? first : end - anchor.length,
  };
}

export function expand(
  file: FileDiff,
  index: number,
  direction: Direction,
  text: string[],
  syntax?: Hunk["lines"][number]["tokens"][]
): FileDiff {
  if (!text.length) return file;
  const h = file.hunks[index];
  const up = direction === "up";
  const n = text.length;
  const oldStart = offset(h.oldStart, h.oldCount) + 1 - (up ? n : 0);
  const newStart = offset(h.newStart, h.newCount) + 1 - (up ? n : 0);
  const oldCount = h.oldCount + n;
  const newCount = h.newCount + n;
  const [header, ...body] = h.lines;
  const title = {
    ...header,
    content: header.content.replace(
      /^@@ .*? @@/,
      `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`
    ),
  };
  const extra = text.map((content, i) => ({
    type: "context" as const,
    content,
    ...(syntax?.[i] && { tokens: syntax[i] }),
  }));
  const lines = up ? [title, ...extra, ...body] : [title, ...body, ...extra];
  const hunks = file.hunks.slice();
  hunks[index] = { ...h, oldStart, newStart, oldCount, newCount, lines };
  return { ...file, hunks };
}
