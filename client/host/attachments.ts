import { field } from "../field.ts";
import { fileCommentReview } from "../file-comment-review";
import { attachmentFrames, ownerProps } from "./react";

export const DRAFT = '[data-testid="composer-review-attachment-pill"]';
export const FILE_DRAFT = '[data-testid="composer-plugin-resource-attachment-pill"]';
export const SENT = '[data-testid="user-message"]';

export function legacyDraft(element: HTMLElement) {
  for (const props of ownerProps(element)) {
    const attachment = field(props, "attachment");
    const file = fileCommentReview(field(attachment, "item"));
    if (file) {
      const remove = element.nextElementSibling;
      if (!(remove instanceof HTMLElement)) return;
      return { raw: file, remove: () => remove.click() };
    }
    const draftKey = field(attachment, "reviewDraftKey");
    if (field(attachment, "kind") === "review" && typeof draftKey === "string" && draftKey)
      return { raw: field(attachment, "attachment"), draftKey };
  }
}

function reviewItem(item: unknown) {
  return field(item, "type") === "review" ? item : fileCommentReview(field(item, "externalResource"));
}

export function sentMessage(message: HTMLElement) {
  for (const props of ownerProps(message)) {
    const body = field(props, "message");
    const agent = field(props, "agentId");
    const id = field(props, "messageId") || field(props, "itemId");
    if (typeof agent !== "string" || typeof id !== "string" || typeof body !== "string") continue;
    const items = field(props, "attachments");
    const attachments: readonly unknown[] | undefined =
      Array.isArray(items) && items.some(reviewItem) ? items : undefined;
    return { agent, id, body, attachments };
  }
}

export function* sentReviews(message: HTMLElement, attachments: readonly unknown[]) {
  const frames = attachmentFrames(message);
  for (const [index, item] of attachments.entries()) {
    const frame = frames.get(field(item, "type") + ":" + index);
    const review = reviewItem(item);
    if (frame && review) yield { frame, review };
  }
}

export function messageContent(message: HTMLElement) {
  const text = message.querySelector<HTMLElement>('[data-message-text="true"]');
  // An attachment-only bubble either precedes the trailing controls or ends the content column.
  const previewBody =
    text?.parentElement ??
    message.querySelector<HTMLElement>(
      ':scope > :first-child > :is(:has(+ [data-testid="user-message-trailing-row"]), :last-child:not([data-testid])) > :first-child > :first-child'
    );
  return { text, previewBody };
}
