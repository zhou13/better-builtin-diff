import { Platform } from "react-native";
import {
  field,
  findMatches,
  locate,
  MATCH_LIMIT,
  readLayout,
  type Layout,
  type Match,
} from "./diff";

import { ROOT, SCROLL, bindSurface, color, visible } from "./surface";

const BAR = '[data-paseo-diff-find="bar"]';

function makeFindBar(root: HTMLElement, scroller: HTMLElement, onClose: () => void) {
  const binding = bindSurface(root);
  const bar = document.createElement("div");
  bar.dataset.paseoDiffFind = "bar";
  bar.setAttribute("role", "search");
  bar.setAttribute("aria-label", "Find in Changes");
  const palette = binding?.palette;
  const surface = color(palette, "headerSurface", "Canvas");
  const ink = color(palette, "foreground", "CanvasText");
  const border = color(palette, "border", "GrayText");
  const accent = color(palette, "selection", "Highlight");
  Object.assign(bar.style, {
    position: "absolute",
    top: "4px",
    right: "4px",
    zIndex: "12",
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "4px",
    boxSizing: "border-box",
    maxWidth: "calc(100% - 8px)",
    font: "13px system-ui",
    background: surface,
    color: ink,
    border: "1px solid " + border,
    borderRadius: "6px",
  });
  const input = document.createElement("input");
  input.type = "text";
  input.setAttribute("aria-label", "Find in diff");
  input.placeholder = "Find in diff";
  input.autocomplete = "off";
  input.spellcheck = false;
  Object.assign(input.style, {
    minWidth: "30px",
    width: "165px",
    font: "inherit",
    padding: "4px",
    color: ink,
    background: surface,
    border: "1px solid " + border,
    borderRadius: "3px",
  });
  const count = document.createElement("span");
  count.setAttribute("role", "status");
  count.style.whiteSpace = "nowrap";
  bar.append(input, count);
  function button(label: string, glyph: string, action: () => void) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.textContent = glyph;
    Object.assign(btn.style, {
      background: surface,
      color: ink,
      border: "none",
      padding: "3px 5px",
      cursor: "pointer",
      font: "16px system-ui",
    });
    btn.onclick = action;
    bar.append(btn);
    return btn;
  }
  const previous = button("Previous match", "↑", () => step(-1));
  const next = button("Next match", "↓", () => step(1));
  button("Close find", "×", onClose);
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
    overflow: "hidden",
    zIndex: "3",
  });
  root.append(layer, bar);
  let rawLayout: unknown;
  let model: Layout | undefined;
  let sources: readonly (readonly unknown[])[] = [];
  let paths: string[] = [];
  let query: string | undefined;
  let hits: Match[] = [];
  let index = 0;
  let destination: ReturnType<typeof locate>;
  let cachedFor: Match | undefined;
  let reveal = false;
  let expanding: string | undefined;
  let frame = 0;
  let disposed = false;
  let lastPaint = "";

  function draw(rects: { left: number; top: number; width: number; height: number }[]) {
    const signature = JSON.stringify(rects);
    if (lastPaint === signature) return;
    lastPaint = signature;
    layer.replaceChildren(
      ...rects.map((rect) => {
        const mark = document.createElement("div");
        mark.dataset.paseoDiffFind = "highlight";
        Object.assign(mark.style, {
          position: "absolute",
          left: rect.left + "px",
          top: rect.top + "px",
          width: rect.width + "px",
          height: rect.height + "px",
          background: accent,
          opacity: "0.5",
          boxSizing: "border-box",
          boxShadow: "inset 0 0 0 1px currentColor",
          color: ink,
        });
        return mark;
      })
    );
  }

  function render() {
    frame = 0;
    if (disposed) return;
    if (!visible(root)) {
      onClose();
      return;
    }
    const raw = binding?.current();
    if (rawLayout !== raw) {
      rawLayout = raw;
      model = readLayout(raw);
      cachedFor = undefined;
    }
    if (!model) {
      count.textContent = "Viewer unavailable";
      next.disabled = previous.disabled = true;
      draw([]);
      return;
    }
    if (
      input.value !== query ||
      sources.length !== model.files.length ||
      model.files.some((f, i) => f.file.hunks !== sources[i] || f.path !== paths[i])
    ) {
      const old = input.value === query ? hits[index] : undefined;
      query = input.value;
      sources = model.files.map((f) => f.file.hunks);
      paths = model.files.map((f) => f.path);
      hits = findMatches(model.files, query);
      index = old
        ? Math.max(
            0,
            hits.findIndex(
              (hit, position) =>
                position < MATCH_LIMIT &&
                hit.path === old.path &&
                hit.hunk === old.hunk &&
                hit.line === old.line &&
                hit.start === old.start
            )
          )
        : 0;
      cachedFor = undefined;
      reveal = true;
      expanding = undefined;
    }
    const total = Math.min(hits.length, MATCH_LIMIT);
    const status = query
      ? total
        ? index + 1 + " of " + total + (hits.length > total ? "+" : "")
        : "No matches"
      : "";
    if (status !== count.textContent) count.textContent = status;
    previous.disabled = next.disabled = total < 2;
    const hit = hits[index];
    const file = hit && model.files.find((f) => f.path === hit.path);
    if (!file) {
      draw([]);
      return;
    }
    if (file.isCollapsed) {
      draw([]);
      if (reveal && expanding !== file.path) {
        scroller.scrollTop = file.top;
        const header = scroller.querySelector<HTMLElement>(
          '[data-testid="diff-file-' + file.fileIndex + '-toggle"][aria-expanded="false"]'
        );
        if (header) {
          expanding = file.path;
          header.click();
        }
      }
      return;
    }
    expanding = undefined;
    if (cachedFor !== hit) {
      destination = locate(model, file, hit);
      cachedFor = hit;
    }
    if (!destination) {
      draw([]);
      return;
    }
    const { spans, top, textLeft, right } = destination;
    const y = spans[0]?.top ?? top;
    const localY = y - scroller.scrollTop;
    const h = model.lineHeight;
    if (reveal && (localY < file.headerHeight || localY + h > scroller.clientHeight)) {
      const before = scroller.scrollTop;
      scroller.scrollTop = Math.max(0, y - scroller.clientHeight / 2);
      if (before !== scroller.scrollTop) {
        draw([]);
        schedule();
        return;
      }
    }
    const horizontal = model.wrapLines
      ? null
      : scroller.querySelector<HTMLElement>(
          '[data-testid="diff-file-' + file.fileIndex + '-horizontal-scroll"]'
        );
    const first = spans[0];
    if (reveal && first && horizontal) {
      const left = first.x - horizontal.scrollLeft;
      if (left < textLeft || left + first.width > right) {
        horizontal.scrollLeft = Math.max(
          0,
          first.x - textLeft - Math.max(0, (right - textLeft - first.width) / 2)
        );
      }
    }
    if (first) reveal = false;
    const offset = horizontal?.scrollLeft ?? 0;
    const stickyBottom =
      file.top <= scroller.scrollTop
        ? Math.min(file.headerHeight, Math.max(0, file.bottom - scroller.scrollTop))
        : 0;
    const rects = spans.flatMap((span) => {
      const left = Math.max(textLeft, span.x - offset);
      const width = Math.min(right, span.x + span.width - offset) - left;
      const startY = span.top - scroller.scrollTop;
      const rectTop = Math.max(stickyBottom, startY);
      const height = Math.min(scroller.clientHeight, startY + h) - rectTop;
      return width > 0 && height > 0 ? [{ left, top: rectTop, width, height }] : [];
    });
    draw(rects);
    const overlaps = rects.some(
      (r) => r.top < bar.offsetHeight + 8 && r.left + r.width > root.clientWidth - bar.offsetWidth - 8
    );
    bar.style.top = overlaps ? "auto" : "4px";
    bar.style.bottom = overlaps ? "4px" : "auto";
  }

  function schedule() {
    if (!disposed && !frame) frame = requestAnimationFrame(render);
  }
  function step(delta: number) {
    const total = Math.min(hits.length, MATCH_LIMIT);
    if (!total) return;
    index = (index + delta + total) % total;
    reveal = true;
    schedule();
  }
  input.oninput = () => {
    cancelAnimationFrame(frame);
    render();
  };
  bar.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape" || (e.key === "Enter" && e.target === input)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") onClose();
      else step(e.shiftKey ? -1 : 1);
    }
  };
  root.addEventListener("scroll", schedule, true);
  const resize = new ResizeObserver(schedule);
  resize.observe(root);
  // Geometry and diff refreshes can follow the scroll event by a render.
  const refresh = setInterval(schedule, 180);
  input.focus();
  render();
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    clearInterval(refresh);
    resize.disconnect();
    root.removeEventListener("scroll", schedule, true);
    layer.remove();
    bar.remove();
  };
}

export function installDiffFind() {
  if (Platform.OS !== "web") return { open() {}, dispose() {} };
  let last: HTMLElement | null = null;
  let active: HTMLElement | null = null;
  let remove: (() => void) | undefined;
  const owner = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>(ROOT) : null;
  function remember(e: Event) {
    last = owner(e.target) ?? last;
  }
  function close(restore: boolean) {
    const scroll = active?.querySelector<HTMLElement>(SCROLL);
    remove?.();
    remove = undefined;
    active = null;
    if (restore && scroll && visible(scroll)) scroll.focus({ preventScroll: true });
  }
  function open(root?: HTMLElement | null) {
    const target =
      root ??
      owner(document.activeElement) ??
      (last && visible(last) ? last : null) ??
      Array.from(document.querySelectorAll<HTMLElement>(ROOT)).find(visible);
    if (!target || !visible(target))
      throw new Error("Open the Changes diff, then choose Find in Changes.");
    const existing = target.querySelector<HTMLInputElement>(BAR + " input");
    if (existing) {
      existing.focus();
      existing.select();
      return;
    }
    const scroll = target.querySelector<HTMLElement>(SCROLL);
    if (!scroll) return;
    close(false);
    active = target;
    remove = makeFindBar(target, scroll, () => close(true));
  }
  function shortcut(e: KeyboardEvent) {
    const root = owner(e.target);
    if (
      e.key === "Escape" &&
      root &&
      root === active &&
      !e.isComposing &&
      e.target instanceof Element &&
      !e.target.closest('input,textarea,[contenteditable="true"],[role="dialog"]')
    ) {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (
      !root ||
      e.defaultPrevented ||
      e.isComposing ||
      e.key.toLowerCase() !== "f" ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return;
    if (
      e.target instanceof Element &&
      e.target.closest('input,textarea,[contenteditable="true"]') &&
      !e.target.closest(BAR)
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    open(root);
  }
  document.addEventListener("keydown", shortcut, true);
  document.addEventListener("focusin", remember, true);
  document.addEventListener("pointerdown", remember, true);
  return {
    open: () => open(),
    dispose() {
      close(false);
      document.removeEventListener("keydown", shortcut, true);
      document.removeEventListener("focusin", remember, true);
      document.removeEventListener("pointerdown", remember, true);
    },
  };
}
