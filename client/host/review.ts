import { field } from "../field.ts";
import { draftCommentsSchema } from "../review-target";
import { ownerProps, ownerStores } from "./react";
import { ROOT, WORKING_DIFF, visible } from "./surface";

function closeCommentEditors(id: string) {
  const editors = document.querySelectorAll<HTMLElement>(
    '[data-testid="inline-review-editor"],[data-testid="review-comment-sheet"]'
  );
  for (const editor of editors) {
    for (const props of ownerProps(editor)) {
      const actions = field(props, "reviewActions");
      const editing = field(props, "editor") ?? field(actions, "editor");
      const cancel = field(actions, "onCancelEditor");
      if (field(editing, "commentId") === id && typeof cancel === "function") {
        cancel();
        break;
      }
    }
  }
}

export function reviewDraft(frame: HTMLElement, key: string) {
  for (const { getState } of ownerStores(frame)) {
    const state = getState();
    const remove = field(state, "deleteComment");
    if (
      typeof remove !== "function" ||
      typeof field(state, "clearReview") !== "function" ||
      !Array.isArray(field(field(state, "drafts"), key))
    )
      continue;
    return {
      comments: () => draftCommentsSchema.safeParse(field(field(getState(), "drafts"), key)).data ?? [],
      remove(id: string) {
        closeCommentEditors(id);
        remove({ key, id });
      },
    };
  }
}

const PANELS = WORKING_DIFF + ',[data-testid="changes-tree-panel"]';

function reviewSheetClose(input: HTMLTextAreaElement) {
  for (const props of ownerProps(input)) {
    const close = field(props, "onClose");
    if (field(props, "testID") === "review-comment-sheet" && typeof close === "function") return close;
  }
}

export function reviewEditor(input: HTMLTextAreaElement) {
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

export function focusFeedback(panel: HTMLElement) {
  for (const button of panel.querySelectorAll<HTMLElement>(
    'button[aria-label],[role="button"][aria-label]'
  )) {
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
