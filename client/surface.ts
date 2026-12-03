import { field, isLayout } from "./diff";

export const ROOT = '[data-testid="git-diff-canvas-root"]';
export const SCROLL = '[data-testid="git-diff-scroll"]';

// The owner of this canvas keeps its current layout in a React ref across relayouts.
export function bindSurface(root: HTMLElement) {
  const key = Object.keys(root).find((name) => name.startsWith("__reactFiber$"));
  let fiber = key && field(root, key);
  for (let depth = 0; fiber && depth < 48; ++depth, fiber = field(fiber, "return")) {
    const props = field(fiber, "memoizedProps");
    const toggle = field(props, "onToggleFile");
    if (!field(props, "displayPreferences") || !field(props, "palette") || typeof toggle !== "function")
      continue;
    let ownsRoot = false;
    let ref: unknown;
    for (let hook = field(fiber, "memoizedState"); hook; hook = field(hook, "next")) {
      const state = field(hook, "memoizedState");
      const current = field(state, "current");
      if (current === root) ownsRoot = true;
      if (!ref && isLayout(current)) ref = state;
      if (ownsRoot && ref)
        return {
          current: () => field(ref, "current"),
          palette: field(props, "palette"),
          scope: field(field(props, "mode"), "workspaceFileDragScope"),
        };
    }
  }
  return undefined;
}

export function color(palette: unknown, key: string, fallback: string) {
  const value = field(palette, key);
  return typeof value === "string" ? value : fallback;
}

export function visible(el: HTMLElement) {
  return el.isConnected && el.getBoundingClientRect().height > 0 && el.checkVisibility?.() !== false;
}
