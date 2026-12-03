import { field } from "./diff";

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
