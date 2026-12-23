import assert from "node:assert/strict";
import test from "node:test";
import {
  checkoutCache,
  currentFile,
  findCheckout,
  matchesComparison,
  replaceFile,
} from "../client/host/checkout.ts";
import { features } from "../client/host/features.ts";
import { openAgentIds, readPane } from "../client/host/pane.ts";
import { bindSurface } from "../client/host/surface.ts";

const workspace = { serverId: "host", workspaceId: "project" };
const target = { kind: "file", path: "src/main.ts" };

function element(...owners) {
  const root = {};
  root.stateNode = { current: root };
  return {
    __reactFiber$test: owners.reduceRight(
      (parent, { props, hooks = [] }) => ({
        return: parent,
        memoizedProps: props,
        memoizedState: hooks.reduceRight((next, memoizedState) => ({ next, memoizedState }), null),
      }),
      root
    ),
  };
}

test("flat, nested and split pane providers resolve the same workspace, target and commands", () => {
  const calls = [];
  const commands = { openPreferredTarget: (...args) => calls.push(args) };
  const split = { workspace, tabId: "tab", commands };
  const providers = [
    [{ value: { ...workspace, ...commands, target } }],
    [{ value: { workspace, ...commands, target } }],
    [{ value: { kind: "agent" } }, { value: split }, { value: split, target }],
  ];
  for (const group of providers) {
    const pane = readPane(element(...group.map((props) => ({ props }))));
    assert.equal(pane.serverId, workspace.serverId);
    assert.equal(pane.workspaceId, workspace.workspaceId);
    assert.equal(pane.kind, target.kind);
    assert.equal(pane.path, target.path);
    pane.openSource(target.path, 11);
    pane.openFile(target.path, 102);
    assert.deepEqual(calls.splice(0), [
      [{ ...target, lineStart: 11, lineEnd: 11 }, "diffFiles"],
      [{ kind: "working_diff", focusPath: target.path, focusRequestId: 102 }, "diffs"],
    ]);
  }
});

test("missing navigation preserves pane identity without borrowing an outer target", () => {
  const inner = { workspace, tabId: "nested" };
  const outer = { workspace, target, openPreferredTarget() {} };
  const pane = readPane(element({ props: { value: inner } }, { props: { value: outer } }));
  assert.equal(pane.serverId, "host");
  assert.equal(pane.kind, undefined);
  assert.equal(pane.openFile, undefined);
  assert.equal(readPane({}), undefined);
  assert.equal(bindSurface({}), undefined);
});

test("the canvas binds a live layout from the committed React owner even when hooks and props move", () => {
  const root = element({ props: { value: { workspace, target: { kind: "working_diff" } } } });
  const layout = { rows: [], files: [], viewportWidth: 500, lineHeight: 20 };
  const live = { current: layout };
  const committed = element(
    { hooks: [{ current: { ...layout } }] },
    { hooks: [live, null, { current: root }], props: {} },
    { props: root.__reactFiber$test.memoizedProps }
  );
  root.__reactFiber$test.return.stateNode.current = committed.__reactFiber$test;
  root.__reactFiber$test.alternate = committed.__reactFiber$test;
  const surface = bindSurface(root);
  assert.equal(surface.current(), layout);
  assert.deepEqual(surface.scope, workspace);
  live.current = { ...layout, viewportWidth: 888 };
  assert.equal(surface.current(), live.current);
});

test("agent recipients prefer open workspace tabs and never resurrect a closed agent", () => {
  const store = {
    getInitialState() {},
    subscribe() {},
    getState: () => ({
      getWorkspaceTabs(key) {
        assert.equal(key, "host:project");
        return [{ target: { kind: "agent", agentId: "legacy" } }];
      },
    }),
  };
  const frame = element({ hooks: [[() => {}, [store, () => {}]]] });
  const ids = (client) => openAgentIds(client, frame, "host", "project");
  const tabs = ["paseo/agent", "paseo/agent", "paseo/subagent", "plugin/panel"].map((panelId) => ({
    panelId,
    params: { agentId: panelId === "paseo/agent" ? "current" : "other" },
  }));
  const client = { workspaceLayout: (id) => ({ get: () => ({ tabs: id === "project" ? tabs : [] }) }) };
  assert.deepEqual(ids(client), ["current"]);
  tabs.length = 0;
  assert.deepEqual(ids(client), []);
  assert.deepEqual(
    ids({
      workspaceLayout() {
        throw new Error("unavailable");
      },
    }),
    []
  );
  assert.deepEqual(ids({}), ["legacy"]);
});

function checkout() {
  const file = {
    path: "file.ts",
    hunks: [
      {
        oldStart: 5,
        newStart: 5,
        oldCount: 1,
        newCount: 1,
        lines: [
          { type: "header", content: "@@ -5 +5 @@" },
          { type: "context", content: "a" },
        ],
      },
    ],
  };
  const query = {
    queryKey: ["checkoutDiff", "host", "/repo", "base", "main", true, "scope"],
    state: { data: { files: [file] } },
  };
  const client = {
    getQueryCache: () => ({ findAll: () => [query] }),
    setQueryData(key, update) {
      assert.equal(key, query.queryKey);
      query.state.data = update(query.state.data) ?? query.state.data;
    },
  };
  const root = element({ props: { value: client } });
  return { root, client, query, file };
}

test("navigation and expansion match the rendered comparison and preserve scoped query keys", () => {
  const { root, file, query, client } = checkout();
  const review = { cwd: "/repo", mode: "base", baseRef: "main" };
  const matches = (extra) => matchesComparison(root, "host", { ...review, ...extra }, file.hunks);
  assert.equal(matches({}), true);
  assert.equal(matches({ cwd: "/other" }), false);
  assert.equal(matches({ baseRef: "feature" }), false);
  assert.equal(matches({ mode: "all" }), false);
  assert.equal(findCheckout(client, "other", file.hunks), undefined);
  assert.equal(findCheckout(client, "host", [...file.hunks]), undefined);
  const match = findCheckout(checkoutCache(root), "host", file.hunks);
  assert.equal(match.source, "HEAD");
  assert.equal(match.ignoreWhitespace, true);
  const updated = structuredClone(file);
  assert.ok(replaceFile(client, query, file, updated));
  assert.equal(currentFile(query, file.path), updated);
  assert.equal(replaceFile(client, query, file, file), false);
});

test("unknown checkout shapes leave the native diff untouched", () => {
  const { query, file, client } = checkout();
  const lookup = () => findCheckout(client, "host", file.hunks);
  query.queryKey.splice(3, 0, "new-key-field");
  assert.equal(lookup(), undefined);
  query.queryKey.splice(3, 1);
  file.hunks[0].lines.shift();
  assert.equal(lookup(), undefined);
  query.state.data = { files: {} };
  assert.equal(lookup(), undefined);
  assert.equal(currentFile(query, file.path), undefined);
  assert.equal(replaceFile(client, query, file, file), false);
});

test("a failed feature cannot prevent unrelated features from starting or cleaning up", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const { add, dispose } = features();
  const cleaned = [];
  const fail = () => {
    throw new Error("unsupported API");
  };
  assert.equal(add("missing", fail), false);
  add("search", () => () => {
    cleaned.push("search");
  });
  add("broken cleanup", () => fail);
  add("comments", () => () => {
    cleaned.push("comments");
  });
  await dispose();
  await dispose();
  assert.deepEqual(cleaned, ["comments", "search"]);
  assert.equal(warnings.mock.callCount(), 2);
});
