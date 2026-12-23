import { field } from "../field.ts";
import { isLayout } from "../diff.ts";
import { readPane, workspaceRef } from "./pane.ts";
import { hookValues, owners, propsOf } from "./react.ts";

export const WORKING_DIFF = '[data-testid="working-diff-panel"]';
export const ROOT = '[data-testid="git-diff-canvas-root"]';
export const SCROLL = '[data-testid="git-diff-scroll"]';

export function collapsedHeader(scroll: HTMLElement, index: number) {
  return scroll.querySelector<HTMLElement>(
    `[data-testid="diff-file-${index}-toggle"][aria-expanded="false"]`
  );
}

export function horizontalScroll(scroll: HTMLElement, index: number) {
  return scroll.querySelector<HTMLElement>(`[data-testid="diff-file-${index}-horizontal-scroll"]`);
}

// The owner of this canvas keeps its current layout in a React ref across relayouts.
export function bindSurface(root: HTMLElement) {
  for (const node of owners(root)) {
    let ownsRoot = false;
    let ref: unknown;
    for (const state of hookValues(node)) {
      const current = field(state, "current");
      if (current === root) ownsRoot = true;
      if (!ref && isLayout(current)) ref = state;
    }
    if (ownsRoot && ref) {
      const props = propsOf(node);
      return {
        current: () => field(ref, "current"),
        palette: field(props, "palette"),
        scope: diffWorkspace(root, props),
      };
    }
  }
}

export function diffWorkspace(element: HTMLElement, props: unknown) {
  const scope = field(field(props, "mode"), "workspaceFileDragScope");
  if (scope) return workspaceRef(scope);
  const pane = readPane(element);
  const kind = pane?.kind;
  if (kind === "working_diff" || kind === "changes_tree") return workspaceRef(pane);
}

export function color(palette: unknown, key: string, fallback: string) {
  const value = field(palette, key);
  return typeof value === "string" ? value : fallback;
}

export function visible(el: HTMLElement) {
  return el.isConnected && el.getBoundingClientRect().height > 0 && el.checkVisibility?.() !== false;
}
