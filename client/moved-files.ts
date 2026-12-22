import { field } from "./diff";
import { ownerProps } from "./review-bridge";

const TREE = '[data-testid="changes-file-tree"]';
const HEADER = '[data-testid^="diff-tree-file-"][data-testid$="-header-content"]';
const css = `
[data-bbd-move-row] { display:grid !important; grid-template-columns:minmax(0, 1fr) auto; align-items:center }
.bbd-move-detail { grid-column:1 / -1; min-width:0; margin-inline-start:24px; color:var(--colors-foreground-muted,GrayText); font:normal 0.75rem/1.4 system-ui,sans-serif; white-space:pre-wrap; overflow-wrap:anywhere }
.bbd-move-detail bdi { display:inline-block; max-width:100%; vertical-align:top }
`;

function treeFiles(tree: HTMLElement, serverId: string): readonly unknown[] | undefined {
  for (const props of ownerProps(tree)) {
    const files: unknown = field(props, "files");
    if (!Array.isArray(files) || typeof field(props, "onCollapsedFolderPathsChange") !== "function") continue;
    const scope = field(field(props, "mode"), "workspaceFileDragScope");
    if (field(scope, "serverId") === serverId) return files;
    return;
  }
}

function decorate(header: HTMLElement, file: unknown, serverId: string) {
  const from = field(file, "oldPath");
  const to = field(file, "path");
  const detail = header.querySelector<HTMLElement>(":scope > .bbd-move-detail");
  if (typeof from !== "string" || !from || typeof to !== "string" || !to || from === to) {
    if (header.dataset.bbdMoveRow === serverId) {
      detail?.remove();
      delete header.dataset.bbdMoveRow;
    }
    return;
  }
  if (header.dataset.bbdMoveRow === serverId && detail?.dataset.from === from && detail.dataset.to === to)
    return;
  const before = document.createElement("bdi");
  const after = document.createElement("bdi");
  const oldDir = from.slice(0, from.lastIndexOf("/") + 1);
  const newDir = to.slice(0, to.lastIndexOf("/") + 1);
  const sameName = from.slice(oldDir.length) === to.slice(newDir.length);
  before.textContent = sameName ? oldDir || "./" : from;
  after.textContent = sameName ? newDir || "./" : to;
  const next = detail ?? document.createElement("span");
  next.className = "bbd-move-detail";
  next.dir = "ltr";
  next.dataset.from = from;
  next.dataset.to = to;
  next.title = from + " → " + to;
  next.replaceChildren(before, " → ", after);
  header.dataset.bbdMoveRow = serverId;
  if (!detail) header.append(next);
}

export function installMovedFiles(serverId: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const trees = new Map<HTMLElement, readonly unknown[] | undefined>();

  function sync(tree: HTMLElement, rowsChanged: boolean) {
    if (!tree.isConnected) {
      trees.delete(tree);
      return;
    }
    const files = treeFiles(tree, serverId);
    if (!rowsChanged && files === trees.get(tree)) return;
    trees.set(tree, files);
    for (const header of tree.querySelectorAll<HTMLElement>(HEADER)) {
      const match = /^diff-tree-file-(\d+)-header-content$/.exec(header.dataset.testid ?? "");
      if (match) decorate(header, files?.[Number(match[1])], serverId);
    }
  }
  const observer = new MutationObserver((records) => {
    const dirty = new Set<HTMLElement>();
    for (const record of records) {
      if (!(record.target instanceof Element)) continue;
      const tree = record.target.closest<HTMLElement>(TREE);
      if (tree) {
        dirty.add(tree);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(TREE)) dirty.add(node);
        else if (node.childElementCount)
          node.querySelectorAll<HTMLElement>(TREE).forEach((t) => dirty.add(t));
      }
    }
    for (const tree of dirty) sync(tree, true);
  });
  observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-testid"] });
  document.querySelectorAll<HTMLElement>(TREE).forEach((tree) => sync(tree, true));
  // A new comparison can change only oldPath, leaving the native row's DOM untouched.
  const timer = window.setInterval(() => {
    for (const tree of trees.keys()) sync(tree, false);
  }, 500);
  return () => {
    clearInterval(timer);
    observer.disconnect();
    for (const header of document.querySelectorAll<HTMLElement>(
      '[data-bbd-move-row="' + CSS.escape(serverId) + '"]',
    )) {
      decorate(header, undefined, serverId);
    }
    style.remove();
  };
}
