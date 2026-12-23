import { field } from "./diff";
import { fileCommentReview } from "./file-comment-review";
import { attachmentFrames, ownerProps } from "./review-bridge";

export const ATTACHMENT_LINE = '[data-testid="attachment-line"]';
export const COMPOSER_LINE = '[data-testid="composer-attachment-tray"] ' + ATTACHMENT_LINE;

function composerProps(line: HTMLElement) {
  for (const props of ownerProps(line)) {
    const attachments: unknown = field(props, "attachments");
    const remove = field(props, "onRemove");
    const locked = field(props, "isComposerLocked");
    if (Array.isArray(attachments) && typeof remove === "function" && typeof locked === "boolean") {
      const items: readonly unknown[] = attachments;
      return { attachments: items, remove, locked };
    }
  }
}

function resourceKey(attachment: unknown) {
  return [
    field(attachment, "pluginId"),
    field(attachment, "sourceId"),
    field(field(attachment, "item"), "id"),
  ].join(":");
}

export function* compactDrafts(line: HTMLElement) {
  const props = composerProps(line);
  if (
    !props?.attachments.some(
      (attachment) =>
        field(attachment, "kind") === "review" || fileCommentReview(field(attachment, "item"))
    )
  )
    return;
  const frames = attachmentFrames(line);
  const reviewFrames = new Map<string, HTMLElement>();
  for (const [key, frame] of frames) {
    if (!key.startsWith("workspace:{")) continue;
    try {
      const draftKey = field(JSON.parse(key.slice("workspace:".length)), "reviewDraftKey");
      if (typeof draftKey === "string") reviewFrames.set(draftKey, frame);
    } catch {
      continue;
    }
  }
  for (const attachment of props.attachments) {
    const draftKey = field(attachment, "reviewDraftKey");
    if (field(attachment, "kind") === "review" && typeof draftKey === "string") {
      const frame = reviewFrames.get(draftKey);
      if (frame)
        yield { frame, raw: field(attachment, "attachment"), draftKey, disabled: props.locked };
    } else if (field(attachment, "kind") === "plugin_resource") {
      const review = fileCommentReview(field(attachment, "item"));
      const key = resourceKey(attachment);
      const frame = frames.get(key);
      if (!review || !frame) continue;
      yield {
        frame,
        raw: review,
        disabled: props.locked,
        remove: () => {
          const live = composerProps(line);
          if (!live || live.locked) return;
          const index = live.attachments.findIndex(
            (item) => field(item, "kind") === "plugin_resource" && resourceKey(item) === key
          );
          if (index >= 0) live.remove(index);
        },
      };
    }
  }
}

// Paseo measures even hidden chips to decide when to fold the line into a summary.
// Review cards need their own wrapping row outside that fixed-height measurement.
export function compactReviewRows() {
  const rows = new Map<HTMLElement, HTMLElement>();
  function clear(line: HTMLElement, row: HTMLElement) {
    line.removeAttribute("data-bbd-only-reviews");
    row.remove();
    rows.delete(line);
  }
  return {
    place(line: HTMLElement, chip: HTMLElement, group: HTMLElement) {
      let row = rows.get(line);
      if (!row) {
        row = document.createElement("div");
        row.className = "bbd-compact-reviews";
        line.after(row);
        rows.set(line, row);
      }
      group.style.order = String(Array.from(chip.parentElement?.children ?? []).indexOf(chip));
      row.append(group);
    },
    sync() {
      for (const [line, row] of rows) {
        if (!line.isConnected || !row.childElementCount) {
          clear(line, row);
          continue;
        }
        const chips = line.querySelector("[data-bbd-review-original]")?.parentElement?.children;
        line.toggleAttribute(
          "data-bbd-only-reviews",
          !!chips?.length &&
            Array.from(chips).every((chip) => chip.hasAttribute("data-bbd-review-original"))
        );
      }
    },
    dispose() {
      for (const [line, row] of rows) clear(line, row);
    },
  };
}
