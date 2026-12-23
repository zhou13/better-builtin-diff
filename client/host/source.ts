import { ownerProps } from "./react";
import { field } from "../field.ts";

export const SOURCE = '[data-testid="file-source-editor"]';

export function filePath(host: HTMLElement) {
  for (const props of ownerProps(host)) {
    const path = field(field(props, "file"), "path");
    if (typeof path === "string") return path;
  }
}

function sourceView(host: HTMLElement) {
  const tile = field(host.querySelector(".cm-content"), "cmTile");
  return field(field(tile, "root"), "view");
}

function documentLine(view: unknown, number: number) {
  const doc = field(field(view, "state"), "doc");
  const count = field(doc, "lines");
  const getLine = field(doc, "line");
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    typeof count !== "number" ||
    number > count ||
    typeof getLine !== "function"
  )
    return;
  return getLine.call(doc, number);
}

export function sourceLineText(host: HTMLElement, number: number) {
  const text = field(documentLine(sourceView(host), number), "text");
  return typeof text === "string" ? text : undefined;
}

// CodeMirror owns the document and maps wrapped and virtualized rows to logical source lines.
export function lineUnderPointer(host: HTMLElement, target: Element, y: number) {
  const bounds = host.getBoundingClientRect();
  const gutterLine = target.closest(".cm-lineNumbers .cm-gutterElement");
  if (gutterLine && /^[1-9]\d*$/.test(gutterLine.textContent ?? "")) {
    return {
      number: Number(gutterLine.textContent),
      top: Math.max(0, gutterLine.getBoundingClientRect().top - bounds.top)
    };
  }
  const view = sourceView(host);
  const doc = field(field(view, "state"), "doc");
  const documentTop = field(view, "documentTop");
  const blockAt = field(view, "lineBlockAtHeight");
  const lineAt = field(doc, "lineAt");
  if (typeof documentTop !== "number" || typeof blockAt !== "function" || typeof lineAt !== "function")
    return;
  const height = y - documentTop;
  const block = blockAt.call(view, height);
  const top = field(block, "top");
  const bottom = field(block, "bottom");
  if (typeof top !== "number" || typeof bottom !== "number" || height < top || height >= bottom) return;
  const from = field(block, "from");
  if (typeof from !== "number") return;
  const line = lineAt.call(doc, from);
  const number = field(line, "number");
  if (typeof number === "number") return { number, top: Math.max(0, documentTop + top - bounds.top) };
}

export function renderedSourceLine(host: HTMLElement, number: number) {
  const view = sourceView(host);
  const domAt = field(view, "domAtPos");
  if (typeof domAt !== "function") return;
  const from = field(documentLine(view, number), "from");
  const ranges = field(view, "visibleRanges");
  if (
    typeof from !== "number" ||
    !Array.isArray(ranges) ||
    !ranges.some((range) => range.from <= from && from <= range.to)
  )
    return;
  const node = field(domAt.call(view, from), "node");
  const element = node instanceof HTMLElement ? node : node instanceof Text ? node.parentElement : null;
  return element?.closest<HTMLElement>(".cm-line");
}
