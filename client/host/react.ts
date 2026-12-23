import { field } from "../field.ts";

function currentFiber(element: HTMLElement) {
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
  const first = key && field(element, key);
  let root = first;
  while (field(root, "return")) root = field(root, "return");
  return field(field(root, "stateNode"), "current") === root
    ? first
    : (field(first, "alternate") ?? first);
}

export function* owners(element: HTMLElement) {
  for (let node = currentFiber(element); node; node = field(node, "return")) yield node;
}

export function propsOf(node: unknown) {
  return field(node, "memoizedProps");
}

export function* ownerProps(element: HTMLElement) {
  for (const node of owners(element)) yield propsOf(node);
}

export function* hookValues(node: unknown) {
  for (let hook = field(node, "memoizedState"); hook; hook = field(hook, "next")) {
    yield field(hook, "memoizedState");
  }
}

// Paseo subscribes to Zustand stores with a hook whose dependencies are [api, selector].
export function* ownerStores(frame: HTMLElement) {
  for (const node of owners(frame)) {
    for (const memo of hookValues(node)) {
      if (!Array.isArray(memo) || typeof memo[0] !== "function") continue;
      const deps = memo[1];
      if (!Array.isArray(deps) || deps.length !== 2 || typeof deps[1] !== "function") continue;
      const api = deps[0];
      const getState = field(api, "getState");
      const subscribe = field(api, "subscribe");
      if (
        typeof getState !== "function" ||
        typeof subscribe !== "function" ||
        typeof field(api, "getInitialState") !== "function"
      )
        continue;
      yield { getState, subscribe };
    }
  }
}

export function attachmentFrames(container: HTMLElement) {
  const frames = new Map<string, HTMLElement>();
  function visit(node: unknown) {
    for (; node; node = field(node, "sibling")) {
      const key = field(node, "key");
      const entry = field(propsOf(node), "entry");
      if (
        typeof key === "string" &&
        !frames.has(key) &&
        (key === field(entry, "key") || key.startsWith("review:") || key.startsWith("text:"))
      ) {
        for (let child: unknown = node; child; child = field(child, "child")) {
          const element = field(child, "stateNode");
          if (element instanceof HTMLElement && container.contains(element)) {
            frames.set(key, element);
            break;
          }
        }
      } else {
        visit(field(node, "child"));
      }
    }
  }
  visit(field(currentFiber(container), "child"));
  return frames;
}
