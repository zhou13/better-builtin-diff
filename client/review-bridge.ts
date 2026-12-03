import { field } from "./diff";
import { draftCommentsSchema } from "./review-target";

// Paseo 0.18.2 keeps attachment data and workspace navigation on the React owners of each pill.
export function currentFiber(element: HTMLElement) {
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
  const first = key && field(element, key);
  let root = first;
  while (field(root, "return")) root = field(root, "return");
  return field(field(root, "stateNode"), "current") === root
    ? first
    : field(first, "alternate") ?? first;
}

export function* ownerProps(element: HTMLElement) {
  for (let node = currentFiber(element); node; node = field(node, "return")) {
    yield field(node, "memoizedProps");
  }
}

export function reviewPane(element: HTMLElement) {
  for (const props of ownerProps(element)) {
    const value = field(props, "value");
    const open = field(value, "openPreferredTarget");
    const serverId = field(value, "serverId");
    const workspaceId = field(value, "workspaceId");
    if (
      typeof open === "function" &&
      typeof serverId === "string" &&
      typeof workspaceId === "string"
    ) {
      return {
        serverId,
        workspaceId,
        openFile(path: string, request: number) {
          open({ kind: "working_diff", focusPath: path, focusRequestId: request }, "diffs");
        },
        target: field(value, "target"),
      };
    }
  }
}

export function sentFrames(message: HTMLElement) {
  const frames = new Map<string, HTMLElement>();
  function visit(node: unknown) {
    for (; node; node = field(node, "sibling")) {
      const key = field(node, "key");
      if (typeof key === "string" && key.startsWith("review:")) {
        for (let child: unknown = node; child; child = field(child, "child")) {
          const element = field(child, "stateNode");
          if (element instanceof HTMLElement && message.contains(element)) {
            frames.set(key, element);
            break;
          }
        }
      } else {
        visit(field(node, "child"));
      }
    }
  }
  visit(field(currentFiber(message), "child"));
  return frames;
}

function closeCommentEditors(id: string) {
  const editors = document.querySelectorAll<HTMLElement>(
    '[data-testid="inline-review-editor"],[data-testid="review-comment-sheet"]'
  );
  for (const editor of editors) {
    for (const props of ownerProps(editor)) {
      const actions = field(props, "reviewActions");
      const editing = field(props, "editor") ?? field(actions, "editor");
      const cancel = field(actions, "onCancelEditor");
      if (field(editing, "commentId") === id && typeof cancel === "function") {
        cancel();
        break;
      }
    }
  }
}

export function reviewDraft(frame: HTMLElement, key: string) {
  // The composer subscribes to the native review store with Zustand's [api, selector] hook.
  for (let node = currentFiber(frame); node; node = field(node, "return")) {
    for (let hook = field(node, "memoizedState"); hook; hook = field(hook, "next")) {
      const memo = field(hook, "memoizedState");
      if (!Array.isArray(memo) || typeof memo[0] !== "function") continue;
      const deps = memo[1];
      if (!Array.isArray(deps) || deps.length !== 2 || typeof deps[1] !== "function") continue;
      const api = deps[0];
      const getState = field(api, "getState");
      if (
        typeof getState !== "function" ||
        typeof field(api, "subscribe") !== "function" ||
        typeof field(api, "getInitialState") !== "function"
      )
        continue;
      const state = getState();
      const remove = field(state, "deleteComment");
      if (
        typeof remove !== "function" ||
        typeof field(state, "clearReview") !== "function" ||
        !Array.isArray(field(field(state, "drafts"), key))
      )
        continue;
      return {
        comments: () =>
          draftCommentsSchema.safeParse(field(field(getState(), "drafts"), key)).data ?? [],
        remove(id: string) {
          closeCommentEditors(id);
          remove({ key, id });
        },
      };
    }
  }
}
