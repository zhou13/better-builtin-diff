import type { FileDiff } from "../context";
import { field } from "../field.ts";
import type { Review } from "../review-target";
import { ownerProps } from "./react.ts";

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
  for (const props of ownerProps(root)) {
    const value = field(props, "value");
    if (isCacheClient(value) && typeof value.getQueryCache()?.findAll === "function") return value;
  }
}

// Match the exact hunk array rendered on this canvas. The same path may be open in several comparisons.
function* comparisons(client: CacheClient, serverId: string, hunks: readonly unknown[]) {
  const queries = client.getQueryCache().findAll({ queryKey: ["checkoutDiff", serverId] });
  if (!Array.isArray(queries)) return;
  for (const query of queries) {
    if (!Array.isArray(query?.queryKey) || !Array.isArray(query.state?.data?.files)) continue;
    const [kind, host, cwd, mode, ref, ignoreWhitespace] = query.queryKey;
    if (kind !== "checkoutDiff" || host !== serverId || typeof cwd !== "string") continue;
    if (mode !== "all" && mode !== "base" && mode !== "uncommitted") continue;
    if (typeof ref !== "string" || typeof ignoreWhitespace !== "boolean") continue;
    const file = query.state.data.files.find((candidate) => candidate?.hunks === hunks);
    if (!file || typeof file.path !== "string") continue;
    const baseRef = mode === "uncommitted" ? null : ref || null;
    yield { query, file, cwd, mode, baseRef, ignoreWhitespace };
  }
}

export function matchesComparison(
  root: HTMLElement,
  serverId: string,
  review: Review,
  hunks: readonly unknown[]
) {
  const client = checkoutCache(root);
  if (!client) return false;
  for (const { cwd, mode, baseRef } of comparisons(client, serverId, hunks)) {
    if (
      cwd === review.cwd &&
      mode === review.mode &&
      (mode === "uncommitted" || baseRef === (review.baseRef || null))
    )
      return true;
  }
  return false;
}

// Hunk arrays are immutable. Validate each one once, outside the scroll path on later renders.
const expandable = new WeakMap<FileDiff["hunks"], boolean>();
function canExpand(file: FileDiff) {
  if (file.isNew || file.isDeleted || (file.status && file.status !== "ok")) return false;
  const { hunks } = file;
  if (!Array.isArray(hunks)) return false;
  const known = expandable.get(hunks);
  if (known !== undefined) return known;
  const valid =
    hunks.length > 0 &&
    hunks.every(
      (hunk) =>
        hunk &&
        [hunk.oldStart, hunk.newStart, hunk.oldCount, hunk.newCount].every(Number.isSafeInteger) &&
        Array.isArray(hunk.lines) &&
        hunk.lines[0]?.type === "header" &&
        hunk.lines.every((line) => typeof line?.content === "string" && typeof line.type === "string")
    );
  expandable.set(hunks, valid);
  return valid;
}

export function findCheckout(client: CacheClient, serverId: string, hunks: readonly unknown[]) {
  for (const { query, file, mode, baseRef, ignoreWhitespace } of comparisons(client, serverId, hunks)) {
    if (mode !== "uncommitted" && !baseRef) continue;
    if (!canExpand(file)) continue;
    return {
      query,
      file,
      baseRef,
      ignoreWhitespace,
      source: mode === "base" ? ("HEAD" as const) : ("worktree" as const),
    };
  }
}

export function currentFile(query: Query, path: string) {
  const files = query.state?.data?.files;
  const file = Array.isArray(files) && files.find((entry) => entry?.path === path);
  if (file && canExpand(file)) return file;
}

export function replaceFile(client: CacheClient, query: Query, file: FileDiff, next: FileDiff) {
  const snapshot = query.state?.data;
  if (!Array.isArray(snapshot?.files) || !snapshot.files.includes(file)) return false;
  client.setQueryData(query.queryKey, (current) =>
    current === snapshot
      ? {
          ...snapshot,
          files: snapshot.files.map((candidate) => (candidate === file ? next : candidate)),
        }
      : undefined
  );
  return currentFile(query, next.path) === next;
}
