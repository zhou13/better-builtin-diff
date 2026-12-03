import type { FileDiff } from "./context";
import { field } from "./diff";

interface Snapshot {
  files: FileDiff[];
}
interface Query {
  queryKey: readonly unknown[];
  state: { data?: Snapshot };
}
interface CacheClient {
  getQueryCache(): { findAll(filters: { queryKey: readonly string[] }): Query[] };
  setQueryData(key: readonly unknown[], update: (value?: Snapshot) => Snapshot | undefined): unknown;
}

function isCacheClient(value: unknown): value is CacheClient {
  return (
    typeof field(value, "getQueryCache") === "function" &&
    typeof field(value, "setQueryData") === "function"
  );
}

// The working diff subscribes to this provider. The plugin's own query client has a separate cache.
export function checkoutCache(root: HTMLElement) {
  const key = Object.keys(root).find((key) => key.startsWith("__reactFiber$"));
  for (let node = key && field(root, key); node; node = field(node, "return")) {
    const value = field(field(node, "memoizedProps"), "value");
    if (isCacheClient(value)) return value;
  }
}

export function findCheckout(client: CacheClient, serverId: string, hunks: readonly unknown[]) {
  for (const query of client.getQueryCache().findAll({ queryKey: ["checkoutDiff", serverId] })) {
    const mode = query.queryKey[3];
    if (mode !== "all" && mode !== "base" && mode !== "uncommitted") continue;
    const baseRef = mode === "uncommitted" ? null : query.queryKey[4];
    if (mode !== "uncommitted" && (typeof baseRef !== "string" || !baseRef)) continue;
    const file = query.state.data?.files.find((candidate) => candidate.hunks === hunks);
    if (file && !file.isNew && !file.isDeleted && (!file.status || file.status === "ok")) {
      return {
        query,
        file,
        baseRef: typeof baseRef === "string" ? baseRef : null,
        ignoreWhitespace: query.queryKey[5] === true,
        source: mode === "base" ? ("HEAD" as const) : ("worktree" as const),
      };
    }
  }
}

export function replaceFile(client: CacheClient, query: Query, file: FileDiff, next: FileDiff) {
  const snapshot = query.state.data;
  if (!snapshot?.files.includes(file)) return false;
  client.setQueryData(query.queryKey, (current) =>
    current === snapshot
      ? {
          ...snapshot,
          files: snapshot.files.map((candidate) => (candidate === file ? next : candidate)),
        }
      : undefined
  );
  return query.state.data?.files.includes(next) === true;
}
