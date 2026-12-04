import { field } from "./diff";
import { ownerProps, reviewPane } from "./review-bridge";
import { ROOT, visible } from "./surface";

const PANELS = '[data-testid="working-diff-panel"],[data-testid="changes-tree-panel"]';

function reviewSheetClose(input: HTMLTextAreaElement) {
  for (const props of ownerProps(input)) {
    const close = field(props, "onClose");
    if (field(props, "testID") === "review-comment-sheet" && typeof close === "function") return close;
  }
}

function reviewEditor(input: HTMLTextAreaElement) {
  const panel = input.closest<HTMLElement>(PANELS);
  if (panel && input.dataset.testid === "inline-review-editor-input") {
    const editor = input.closest('[data-testid="inline-review-editor"]');
    const save = editor?.querySelector<HTMLButtonElement>('[data-testid="inline-review-editor-save"]');
    if (save) return { panel, save: () => save.click() };
  }

  // On compact screens the sheet lives outside the pane. Its close callback identifies the owning editor.
  const close = reviewSheetClose(input);
  if (!close) return;
  for (const root of document.querySelectorAll<HTMLElement>(ROOT)) {
    const panel = root.closest<HTMLElement>(PANELS);
    if (!panel || !visible(root)) continue;
    for (const props of ownerProps(root)) {
      const actions = field(field(props, "mode"), "reviewActions");
      const save = field(actions, "onSaveEditor");
      if (field(actions, "onCancelEditor") === close && typeof save === "function") {
        return { panel, save: () => save(input.value) };
      }
    }
  }
}

function focusFeedback(panel: HTMLElement) {
  for (const button of panel.querySelectorAll<HTMLElement>('button[aria-label],[role="button"][aria-label]')) {
    if (button.matches(':disabled,[aria-disabled="true"]') || !visible(button)) continue;
    for (const props of ownerProps(button)) {
      const press = field(field(props, "model"), "press");
      if (typeof field(props, "label") === "string" && typeof press === "function") {
        button.focus({ preventScroll: true });
        return;
      }
    }
  }
}

export function installReviewKeys(serverId: string) {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let pending: { panel: HTMLElement; input: HTMLTextAreaElement } | undefined;
  function clear() {
    pending = undefined;
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter") {
      clear();
      return;
    }
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (pending && event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const input = event.target;
    if (!(input instanceof HTMLTextAreaElement)) return;
    const editor = reviewEditor(input);
    if (!editor || reviewPane(editor.panel)?.serverId !== serverId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || !input.value.trim()) return;
    pending = { panel: editor.panel, input };
    editor.save();
  }
  // Move focus on release so holding the save key cannot also activate Send feedback.
  function onKeyUp(event: KeyboardEvent) {
    if (!pending || event.key !== "Enter") return;
    const { panel, input } = pending;
    clear();
    const focused = document.activeElement;
    if (focused === document.body || focused === input || panel.contains(focused)) {
      focusFeedback(panel);
    }
  }
  document.addEventListener("keydown", onKeyDown, options);
  document.addEventListener("keyup", onKeyUp, options);
  document.addEventListener("pointerdown", clear, options);
  window.addEventListener("blur", clear, { signal: listeners.signal });
  return () => listeners.abort();
}
