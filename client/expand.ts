import type { PluginClientContext } from "@getpaseo/plugin/client";
import { contextRpc, PAGE } from "../shared/context";
import { checkoutCache, findCheckout, replaceFile } from "./checkout";
import { contextRange, expand, remaining, type Direction, type FileDiff } from "./context";
import { field, readLayout, type Layout } from "./diff";
import { bindSurface, color, ROOT, SCROLL, visible } from "./surface";

type Checkout = NonNullable<ReturnType<typeof findCheckout>>;
type Surface = NonNullable<ReturnType<typeof bindSurface>>;
type Cache = NonNullable<ReturnType<typeof checkoutCache>>;

function attach(
  root: HTMLElement,
  scroll: HTMLElement,
  surface: Surface,
  cache: Cache,
  serverId: string,
  workspaceId: string,
  client: PluginClientContext
) {
  const layer = document.createElement("div");
  layer.dataset.paseoDiffContext = "";
  Object.assign(layer.style, {
    position: "absolute",
    inset: "0",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: "2",
  });
  root.append(layer);
  layer.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || !event.deltaY) return;
      const scale =
        event.deltaMode === 1
          ? model?.lineHeight ?? 16
          : event.deltaMode === 2
          ? scroll.clientHeight
          : 1;
      const before = scroll.scrollTop;
      scroll.scrollTop += event.deltaY * scale;
      if (scroll.scrollTop !== before) event.preventDefault();
    },
    { passive: false }
  );
  const sourceInfo = new WeakMap<FileDiff, { total: number; revision: string }>();
  const replacements = new Map<FileDiff, { original: FileDiff; query: Checkout["query"] }>();
  const buttons = new Map<string, HTMLButtonElement>();
  let raw: unknown;
  let model: Layout | undefined;
  let busy = false;
  let disposed = false;
  let frame = 0;
  let alertTimer = 0;
  const message = document.createElement("div");
  message.setAttribute("role", "status");
  Object.assign(message.style, {
    position: "absolute",
    bottom: "5px",
    left: "5px",
    padding: "4px 8px",
    background: color(surface.palette, "headerSurface", "Canvas"),
    color: color(surface.palette, "foreground", "CanvasText"),
    font: "13px system-ui",
  });
  message.hidden = true;
  layer.append(message);
  function notify(text: string) {
    message.textContent = text;
    message.hidden = false;
    clearTimeout(alertTimer);
    alertTimer = window.setTimeout(() => {
      message.hidden = true;
    }, 4500);
  }

  async function click(checkout: Checkout, index: number, direction: Direction) {
    if (busy || disposed) return;
    const { query, file, source, baseRef, ignoreWhitespace } = checkout;
    if (!query.state.data?.files.includes(file)) return;
    const info = sourceInfo.get(file);
    const count = Math.min(PAGE, remaining(file, index, direction, info?.total));
    if (!count) return;
    const initialScroll = scroll.scrollTop;
    busy = true;
    render();
    try {
      const result = await client.rpc(contextRpc, {
        workspaceId,
        path: file.path,
        oldPath: file.oldPath ?? file.path,
        baseRef,
        ignoreWhitespace,
        source,
        revision: info?.revision,
        ...contextRange(file.hunks[index], direction, count),
      });
      if (disposed || !root.isConnected || !query.state.data?.files.includes(file)) return;
      if (result.lines.length < count && (direction === "up" || index + 1 < file.hunks.length))
        throw new Error("File changed. Retry after the diff refreshes.");
      const next = expand(file, index, direction, result.lines, result.tokens);
      sourceInfo.set(next, { total: result.total, revision: result.revision });
      if (next === file) {
        notify("End of file");
        return;
      }
      if (replaceFile(cache, query, file, next)) {
        const original = replacements.get(file)?.original ?? file;
        replacements.delete(file);
        replacements.set(next, { original, query });
        if (direction === "down")
          reveal = { file: next, index, first: file.hunks[index].lines.length, initialScroll };
      }
    } catch (error) {
      if (!disposed) notify(error instanceof Error ? error.message : "Could not load diff context.");
    } finally {
      busy = false;
      schedule();
    }
  }

  let reveal: { file: FileDiff; index: number; first: number; initialScroll: number } | undefined;
  function render() {
    if (disposed || !visible(root)) return;
    const current = surface.current();
    if (current !== raw) {
      raw = current;
      model = readLayout(current);
      for (const [file, { query }] of replacements)
        if (!query.state.data?.files.includes(file)) replacements.delete(file);
    }
    const live = new Set<string>();
    if (model) {
      if (reveal && (scroll.scrollTop !== reveal.initialScroll || !replacements.has(reveal.file)))
        reveal = undefined;
      if (reveal) {
        const target = reveal;
        const section = model.files.find((s) => s.file.hunks === target.file.hunks);
        if (section) {
          for (let i = section.rowStart; i < section.rowEnd; i++) {
            const cells = field(model.rows[i], "cells");
            if (
              !Array.isArray(cells) ||
              !cells.some(
                (c) =>
                  field(field(c, "sourceIdentity"), "hunkIndex") === target.index &&
                  field(field(c, "sourceIdentity"), "lineIndex") === target.first
              )
            )
              continue;
            const top = Number(field(model.rows[i], "top"));
            if (
              top < scroll.scrollTop + section.headerHeight ||
              top + model.lineHeight > scroll.scrollTop + scroll.clientHeight
            )
              scroll.scrollTop = top - section.headerHeight;
            break;
          }
          reveal = undefined;
        }
      }
      const top = scroll.scrollTop,
        bottom = top + scroll.clientHeight;
      // Locate the first visible row without walking offscreen hunks on every scroll.
      let low = 0,
        high = model.rows.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (Number(field(model.rows[mid], "top")) < top) low = mid + 1;
        else high = mid;
      }
      for (let i = low; i < model.rows.length; i++) {
        const row = model.rows[i],
          y = Number(field(row, "top"));
        if (y >= bottom) break;
        const cells = field(row, "cells");
        if (!Array.isArray(cells)) continue;
        const cell = cells[0];
        const header = field(cell, "type") === "header";
        if (!header && field(cell, "type") !== "context") continue;
        const id = field(cell, "sourceIdentity");
        const index = field(id, "hunkIndex");
        if (typeof index !== "number") continue;
        const section = model.files[Number(field(row, "fileIndex"))];
        if (!section || (y < top + section.headerHeight && section.top <= top)) continue;
        if (!header) {
          const lines = field(section.file.hunks[index], "lines");
          if (!Array.isArray(lines) || field(id, "lineIndex") !== lines.length - 1) continue;
        }
        const checkout = findCheckout(cache, serverId, section.file.hunks);
        if (!checkout) continue;
        const { file } = checkout;
        const total = sourceInfo.get(file)?.total;
        if (!header && total === undefined) continue;
        const up = header ? remaining(file, index, "up", total) : 0,
          down = remaining(file, index, "down", total);
        let first = header;
        for (const direction of ["up", "down"] as const) {
          const count = Math.min(PAGE, direction === "up" ? up : down);
          if (!count) continue;
          const key = JSON.stringify([file.path, index, direction]);
          if (live.has(key)) continue;
          live.add(key);
          let button = buttons.get(key);
          if (!button) {
            button = document.createElement("button");
            button.type = "button";
            Object.assign(button.style, {
              position: "absolute",
              pointerEvents: "auto",
              border: "0",
              borderRadius: "3px",
              font: "12px ui-monospace, monospace",
              padding: "0",
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              cursor: "pointer",
              color: color(surface.palette, "foreground", "CanvasText"),
              background: "transparent",
            });
            const badge = document.createElement("span");
            Object.assign(badge.style, {
              padding: "0 5px",
              borderRadius: "3px",
              background: color(surface.palette, "headerActiveSurface", "Canvas"),
            });
            button.append(badge);
            layer.append(button);
            buttons.set(key, button);
          }
          const arrow = direction === "up" ? "↑" : "↓";
          const title = `Expand ${
            Number.isFinite(direction === "up" ? up : down) ? "" : "up to "
          }${count} lines ${direction === "up" ? "above" : "below"}`;
          button.setAttribute("aria-label", title);
          button.title = title;
          const label = arrow + " " + count;
          const badge = button.firstElementChild;
          if (badge && badge.textContent !== label) badge.textContent = label;
          button.style.top = y - top + "px";
          button.style.height = model.lineHeight + "px";
          button.style.left = first ? "0" : "auto";
          button.style.right = direction === "up" && down ? "54px" : "4px";
          button.disabled = busy;
          button.onclick = () => void click(checkout, index, direction);
          first = false;
        }
      }
    }
    for (const [key, button] of buttons)
      if (!live.has(key)) {
        button.remove();
        buttons.delete(key);
      }
  }
  function schedule() {
    if (!disposed && !frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        render();
      });
  }
  scroll.addEventListener("scroll", schedule, { passive: true });
  const resize = new ResizeObserver(schedule);
  resize.observe(root);
  const refresh = window.setInterval(() => {
    if (surface.current() !== raw) schedule();
  }, 200);
  render();
  return () => {
    disposed = true;
    clearInterval(refresh);
    clearTimeout(alertTimer);
    cancelAnimationFrame(frame);
    resize.disconnect();
    scroll.removeEventListener("scroll", schedule);
    layer.remove();
    for (const [file, { original, query }] of replacements) replaceFile(cache, query, file, original);
  };
}

export function installExpansion(client: PluginClientContext) {
  const surfaces = new Map<HTMLElement, () => void>();
  let serverId: string | undefined;
  let stopped = false;
  let retry = 0;
  function mount(root: HTMLElement) {
    if (!serverId || surfaces.has(root)) return;
    const view = bindSurface(root),
      scroll = root.querySelector<HTMLElement>(SCROLL),
      cache = checkoutCache(root);
    const workspaceId = field(view?.scope, "workspaceId");
    if (
      view &&
      scroll &&
      cache &&
      field(view.scope, "serverId") === serverId &&
      typeof workspaceId === "string"
    ) {
      surfaces.set(root, attach(root, scroll, view, cache, serverId, workspaceId, client));
    }
  }
  function scan() {
    document.querySelectorAll<HTMLElement>(ROOT).forEach(mount);
  }
  const observer = new MutationObserver((records) => {
    for (const [root, dispose] of surfaces)
      if (!root.isConnected) {
        dispose();
        surfaces.delete(root);
      }
    for (const record of records)
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(ROOT)) mount(node);
        else if (node.matches(SCROLL)) {
          const root = node.closest<HTMLElement>(ROOT);
          if (root) mount(root);
        } else if (node.children.length) node.querySelectorAll<HTMLElement>(ROOT).forEach(mount);
      }
  });
  async function start() {
    try {
      const directory = await client.paseo.hosts.list();
      if (stopped) return;
      serverId = directory.self.serverId;
    } catch {
      if (!stopped) retry = window.setTimeout(() => void start(), 5000);
      return;
    }
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
  }
  void start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    observer.disconnect();
    for (const dispose of surfaces.values()) dispose();
    surfaces.clear();
  };
}
