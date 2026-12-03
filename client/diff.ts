import type { ReviewComment } from "./review-target";
import { z } from "zod";

// Paseo owns these objects. Read only the fields needed by the open viewer.
const items = z.custom<readonly unknown[]>(Array.isArray);
const section = z.object({
  path: z.string(),
  fileIndex: z.number(),
  top: z.number(),
  bottom: z.number(),
  gutterWidth: z.number(),
  headerHeight: z.number(),
  rowStart: z.number(),
  rowEnd: z.number(),
  isCollapsed: z.boolean(),
  file: z.object({ hunks: items }),
});
const layout = z.object({
  files: z.array(section),
  rows: items,
  lineHeight: z.number(),
  viewportWidth: z.number(),
  wrapLines: z.boolean(),
});
const hunk = z.object({ oldStart: z.number(), newStart: z.number(), lines: items });
const line = z.object({ type: z.enum(["header", "add", "remove", "context"]), content: z.string() });
const fragment = z.object({
  top: z.number(),
  start: z.number(),
  end: z.number(),
  graphemes: z.array(z.object({ start: z.number(), end: z.number(), width: z.number() })),
});
const identity = z.object({ hunkIndex: z.number(), lineIndex: z.number() });
const cell = z.object({ sourceIdentity: identity, fragments: items });
const row = z.object({ kind: z.literal("line"), top: z.number(), cells: items });
export type Layout = z.infer<typeof layout>;
export type Section = Layout["files"][number];

export interface Match {
  path: string;
  side: "old" | "new";
  lineNumber: number;
  hunk: number;
  line: number;
  start: number;
  end: number;
}

export const MATCH_LIMIT = 10_000;

export function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? Reflect.get(value, key)
    : undefined;
}

export function isLayout(value: unknown): boolean {
  return (
    Array.isArray(field(value, "rows")) &&
    Array.isArray(field(value, "files")) &&
    typeof field(value, "viewportWidth") === "number" &&
    typeof field(value, "lineHeight") === "number"
  );
}

export function readLayout(value: unknown): Layout | undefined {
  return layout.safeParse(value).data;
}

export function findMatches(files: Layout["files"], query: string): Match[] {
  if (!query) return [];
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const hits: Match[] = [];
  for (const file of files) {
    for (const [h, value] of file.file.hunks.entries()) {
      const parsed = hunk.safeParse(value).data;
      if (!parsed) continue;
      let oldLine = parsed.oldStart;
      let newLine = parsed.newStart;
      for (const [n, source] of parsed.lines.entries()) {
        const entry = line.safeParse(source).data;
        if (!entry || entry.type === "header") continue;
        const removed = entry.type === "remove";
        for (const match of entry.content.matchAll(expression)) {
          hits.push({
            path: file.path,
            side: removed ? "old" : "new",
            lineNumber: removed ? oldLine : newLine,
            hunk: h,
            line: n,
            start: match.index,
            end: match.index + match[0].length,
          });
          if (hits.length > MATCH_LIMIT) return hits;
        }
        if (!removed) newLine++;
        if (entry.type !== "add") oldLine++;
      }
    }
  }
  return hits;
}

export function activeMatchIndex(hits: Match[], previous?: Match) {
  if (!previous) return 0;
  const index = hits.findIndex(
    (hit) =>
      hit.path === previous.path &&
      hit.side === previous.side &&
      hit.lineNumber === previous.lineNumber &&
      hit.start === previous.start
  );
  return index >= 0 && index < MATCH_LIMIT ? index : 0;
}

export function locate(model: Layout, file: Section, match: Match) {
  for (let i = file.rowStart; i < file.rowEnd; ++i) {
    const cells = field(model.rows[i], "cells");
    if (!Array.isArray(cells)) continue;
    // In split view a context line occurs on both sides. Use its right-hand copy.
    for (let side = cells.length - 1; side >= 0; --side) {
      const id = field(cells[side], "sourceIdentity");
      if (field(id, "hunkIndex") !== match.hunk || field(id, "lineIndex") !== match.line) continue;
      const sourceRow = row.safeParse(model.rows[i]).data;
      const sourceCell = cell.safeParse(cells[side]).data;
      if (!sourceRow || !sourceCell) continue;
      const columnWidth = model.viewportWidth / cells.length;
      const textLeft = columnWidth * side + file.gutterWidth + 8;
      const right = columnWidth * (side + 1);
      const spans = [];
      for (const value of sourceCell.fragments) {
        if (Number(field(value, "end")) <= match.start || Number(field(value, "start")) >= match.end)
          continue;
        const part = fragment.safeParse(value).data;
        if (!part) continue;
        let x = textLeft;
        let width = 0;
        for (const glyph of part.graphemes) {
          if (glyph.start >= match.end) break;
          if (glyph.end <= match.start) x += glyph.width;
          else width += glyph.width;
        }
        if (width > 0) spans.push({ x, top: sourceRow.top + part.top, width });
      }
      return { top: sourceRow.top, textLeft, right, spans };
    }
  }
  return undefined;
}

export function locateComment(model: Layout, file: Section, comment: ReviewComment) {
  if (file.path !== comment.filePath) return;
  const lineKey = comment.side === "old" ? "oldLineNumber" : "newLineNumber";
  for (let i = file.rowStart; i < file.rowEnd; i++) {
    const row = model.rows[i];
    const cells = field(row, "cells");
    if (!Array.isArray(cells)) continue;
    for (const [column, cell] of cells.entries()) {
      const target = field(cell, "reviewTarget");
      if (cells.length > 1 && field(target, "side") !== comment.side) continue;
      if (
        field(target, lineKey) !== comment.lineNumber ||
        field(target, "lineType") !== comment.context.targetLine.type ||
        field(target, "content") !== comment.context.targetLine.content
      )
        continue;
      const top = field(row, "top");
      const height = field(row, "height");
      const reviewHeight = field(row, "reviewHeight");
      if (typeof top !== "number" || typeof height !== "number") continue;
      return {
        top,
        height: Math.max(model.lineHeight, height - Number(reviewHeight ?? 0)),
        column,
        columns: cells.length,
      };
    }
  }
}
