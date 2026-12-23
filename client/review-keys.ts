import { readPane } from "./host/pane";
import { focusFeedback, reviewEditor } from "./host/review";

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
    if (!editor || readPane(editor.panel)?.serverId !== serverId) return;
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
