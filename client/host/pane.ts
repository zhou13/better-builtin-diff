import { field } from "../field.ts";
import { ownerProps, ownerStores } from "./react.ts";

interface Workspace {
  serverId: string;
  workspaceId: string;
}

export function workspaceRef(value: unknown): Workspace | undefined {
  const serverId = field(value, "serverId");
  const workspaceId = field(value, "workspaceId");
  if (typeof serverId === "string" && typeof workspaceId === "string") return { serverId, workspaceId };
}

function pane(workspace: Workspace, value: unknown, target: unknown) {
  const commands = field(value, "commands") ?? value;
  const open = field(commands, "openPreferredTarget");
  return {
    ...workspace,
    kind: field(target, "kind"),
    path: field(target, "path"),
    lineStart: field(target, "lineStart"),
    focusRequestId: field(target, "focusRequestId"),
    openFile:
      typeof open === "function"
        ? (path: string, request: number) => {
            open.call(
              commands,
              { kind: "working_diff", focusPath: path, focusRequestId: request },
              "diffs"
            );
          }
        : undefined,
    openSource:
      typeof open === "function"
        ? (path: string, line: number) => {
            open.call(commands, { kind: "file", path, lineStart: line, lineEnd: line }, "diffFiles");
          }
        : undefined,
  };
}

export function readPane(element: HTMLElement) {
  let pending: { workspace: Workspace; value: unknown } | undefined;
  for (const props of ownerProps(element)) {
    const value = field(props, "value");
    // The split PaneProvider passes the target alongside the exact same context value.
    if (pending && pending.value !== value) continue;
    const workspace = workspaceRef(field(value, "workspace") ?? value);
    if (!workspace) continue;
    const target = field(value, "target") ?? field(props, "target");
    if (typeof field(target, "kind") === "string") return pane(workspace, value, target);
    if (typeof field(value, "tabId") === "string") pending = { workspace, value };
  }
  if (pending) return pane(pending.workspace, pending.value, undefined);
}

function layoutTabs(client: unknown, workspaceId: string): readonly unknown[] | undefined {
  const layout = field(client, "workspaceLayout");
  if (typeof layout !== "function") return;
  try {
    const handle: unknown = layout.call(client, workspaceId);
    const get = field(handle, "get");
    if (typeof get !== "function") return [];
    const tabs = field(get.call(handle), "tabs");
    return Array.isArray(tabs) ? tabs : [];
  } catch {
    return [];
  }
}

function legacyTabs(frame: HTMLElement, key: string): readonly unknown[] {
  for (const { getState } of ownerStores(frame)) {
    const getTabs = field(getState(), "getWorkspaceTabs");
    if (typeof getTabs !== "function") continue;
    const tabs: unknown = getTabs(key);
    if (Array.isArray(tabs)) return tabs;
  }
  return [];
}

export function openAgentIds(
  client: unknown,
  frame: HTMLElement,
  serverId: string,
  workspaceId: string
) {
  // Only fall back on hosts without the public layout API. An empty workspace has no recipients.
  const tabs = layoutTabs(client, workspaceId);
  const ids = new Set<string>();
  for (const tab of tabs ?? legacyTabs(frame, serverId + ":" + workspaceId)) {
    const target = field(tab, "target");
    const isAgent = tabs ? field(tab, "panelId") === "paseo/agent" : field(target, "kind") === "agent";
    const id = field(tabs ? field(tab, "params") : target, "agentId");
    if (isAgent && typeof id === "string") ids.add(id);
  }
  return [...ids];
}
