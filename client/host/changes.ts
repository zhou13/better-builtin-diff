import { field } from "../field.ts";
import type { Review } from "../review-target";
import { ownerProps } from "./react";
import { diffWorkspace } from "./surface";

export const SWITCHER = '[data-testid="changes-branch-switcher"]';

export function branchName(trigger: HTMLElement, serverId: string) {
  for (const props of ownerProps(trigger)) {
    if (field(props, "isGitCheckout") === true && field(props, "serverId") === serverId) {
      // Paseo truncates this label with CSS. Its text node contains the full checked-out name.
      return trigger.firstElementChild?.textContent || undefined;
    }
  }
}

export const TREE = '[data-testid="changes-file-tree"]';
export const HEADER = '[data-testid^="diff-tree-file-"][data-testid$="-header-content"]';

export function treeFiles(tree: HTMLElement, serverId: string): readonly unknown[] | undefined {
  for (const props of ownerProps(tree)) {
    const files: unknown = field(props, "files");
    if (!Array.isArray(files) || typeof field(props, "onCollapsedFolderPathsChange") !== "function")
      continue;
    if (diffWorkspace(tree, props)?.serverId === serverId) return files;
    return;
  }
}

export function selectComparison(panel: HTMLElement, review: Review) {
  const trigger = panel.querySelector<HTMLElement>('[data-testid$="-status-trigger"]');
  if (!trigger) return false;
  const action = { all: "onSelectAll", base: "onSelectBase", uncommitted: "onSelectUncommitted" }[
    review.mode
  ];
  for (const props of ownerProps(trigger)) {
    const select = field(props, action);
    if (typeof select !== "function") continue;
    if (field(props, "diffMode") === review.mode) return false;
    select();
    return true;
  }
  return false;
}
