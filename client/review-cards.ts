import { fileCommentReview } from "./file-comment-review";
import { field } from "./diff";
import { attachmentFrames, ownerProps, reviewDraft, reviewPane } from "./review-bridge";
import { ATTACHMENT_LINE, COMPOSER_LINE, compactDrafts, compactReviewRows } from "./compact-reviews";
import { draftRemovals } from "./review-draft";
import type { reviewHistory } from "./review-history";
import { reviewNavigation } from "./review-navigation";
import { attachmentReviews, watchReviewSubmissions } from "./review-submissions";
import { ROOT } from "./surface";
import { SOURCE } from "./source-lines";
import { readReviewText, reviewSchema, type Review, type ReviewComment } from "./review-target";

const DRAFT = '[data-testid="composer-review-attachment-pill"]';
const FILE_DRAFT = '[data-testid="composer-plugin-resource-attachment-pill"]';
const SENT = '[data-testid="user-message"]';
const css = `
[data-bbd-review-original],[data-bbd-only-reviews] { display:none !important }
.bbd-compact-reviews { display:flex; flex-wrap:wrap; gap:5px; max-width:100%; min-width:0 }
.bbd-review-cards { display:flex; flex-wrap:wrap; align-items:center; gap:5px; min-width:0; max-width:100%; position:relative; font:13px/1.3 system-ui,sans-serif }
.bbd-review-card { box-sizing:border-box; display:grid; gap:2px; text-align:start; background:var(--colors-surface1,Canvas); color:var(--colors-foreground,CanvasText); border:1px solid var(--colors-border-accent,GrayText); border-radius:7px; padding:6px 10px; font:inherit; width:max-content; max-width:min(230px,100%,68vw); cursor:pointer }
${SENT} > :first-child > :has(.bbd-review-cards) { max-width:100% }
/* A percentage cap resolves too late for the bubble's intrinsic width calculation. */
${SENT} .bbd-review-card { min-width:0; max-width:230px }
.bbd-review-card:hover,.bbd-review-card:focus-visible { outline:2px solid var(--colors-foreground,CanvasText); outline-offset:-2px }
.bbd-review-card strong,.bbd-review-card span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.bbd-review-card span { color:var(--colors-foreground-muted,GrayText) }
.bbd-review-draft-card { display:grid; grid-template-columns:minmax(0,max-content) 24px 1fr; grid-template-rows:auto auto; width:max-content; min-width:0; max-width:min(230px,100%,68vw) }
.bbd-review-draft-card .bbd-review-card { grid-area:1 / 1 / 3 / -1; grid-template-columns:subgrid; grid-template-rows:subgrid; align-items:center; gap:0; width:100%; max-width:100%; padding:3px 8px 6px }
.bbd-review-draft-card strong { grid-area:1 / 1 }
.bbd-review-draft-card span { grid-area:2 / 1 / 3 / -1 }
.bbd-review-remove { grid-area:1 / 2; align-self:end; z-index:1; display:grid; align-items:center; justify-items:start; box-sizing:border-box; width:24px; height:24px; padding:0 3px; border:0; border-radius:4px; background:transparent; color:var(--colors-foreground-muted,GrayText); font:16px/1 system-ui,sans-serif; cursor:pointer }
.bbd-review-remove:hover,.bbd-review-remove:focus-visible { background:var(--colors-border-accent,ButtonFace); color:var(--colors-foreground,CanvasText) }
.bbd-review-popover { position:fixed; z-index:2147483646; box-sizing:border-box; width:max-content; max-width:min(420px,calc(100vw - 16px)); max-height:min(45vh,420px); overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; padding:9px 12px; border:1px solid var(--colors-border-accent,GrayText); border-radius:7px; background:var(--colors-surface1,Canvas); color:var(--colors-foreground,CanvasText); box-shadow:0 3px 16px #0003; font:13px/1.45 system-ui,sans-serif }
.bbd-review-popover strong { display:block; margin-bottom:4px }
.bbd-review-line { position:absolute; box-sizing:border-box; z-index:2; pointer-events:none; background:rgba(65,145,255,.18); box-shadow:inset 3px 0 #488bff,inset 0 0 0 1px rgba(70,138,255,.8) }
`;

function location(comment: ReviewComment, full: boolean) {
  const path = full ? comment.filePath : comment.filePath.split("/").pop();
  return path + ":" + comment.lineNumber + (comment.side === "old" ? " (old)" : "");
}

export function installReviewCards(serverId: string, history: ReturnType<typeof reviewHistory>, refreshFileFeedback: () => void) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const mounted = new Map<
    HTMLElement,
    { group: HTMLElement; attachment: unknown; disabled: boolean; fileDraft: boolean }
  >();
  interface SentState {
    key: string;
    attachments?: unknown;
    saved?: Review[];
    placeholders: HTMLElement[];
    message?: string;
    rendered?: ReturnType<typeof readReviewText>;
    nativeText?: HTMLElement;
    prompt?: HTMLElement;
  }
  const sent = new Map<HTMLElement, SentState>();
  const drafts = new Set<HTMLElement>();
  const compact = compactReviewRows();
  const submissions = watchReviewSubmissions(serverId, history);
  const popover = document.createElement("div");
  popover.id = "bbd-review-preview-" + serverId;
  popover.className = "bbd-review-popover";
  let anchor: HTMLElement | undefined;
  let dismiss = 0;
  function hide() {
    clearTimeout(dismiss);
    anchor?.removeAttribute("aria-describedby");
    anchor = undefined;
    popover.remove();
  }
  function leave() {
    clearTimeout(dismiss);
    dismiss = window.setTimeout(hide, 150);
  }
  popover.onpointerenter = () => clearTimeout(dismiss);
  popover.onpointerleave = leave;
  function preview(button: HTMLElement, comment: ReviewComment) {
    hide();
    anchor = button;
    popover.setAttribute("role", "tooltip");
    button.setAttribute("aria-describedby", popover.id);
    const title = document.createElement("strong");
    title.textContent = location(comment, true);
    popover.replaceChildren(title, document.createTextNode(comment.body));
    document.body.append(popover);
    const rect = button.getBoundingClientRect();
    const above = rect.top - popover.offsetHeight - 4;
    popover.style.top =
      Math.max(
        8,
        above >= 8 ? above : Math.min(rect.bottom + 4, innerHeight - popover.offsetHeight - 8)
      ) + "px";
    popover.style.left =
      Math.max(8, Math.min(rect.left, innerWidth - popover.offsetWidth - 8)) + "px";
  }
  function report(message: string) {
    hide();
    popover.setAttribute("role", "status");
    popover.textContent = message;
    popover.style.top = "12px";
    popover.style.left = "12px";
    document.body.append(popover);
    dismiss = window.setTimeout(hide, 4500);
  }
  const navigation = reviewNavigation(report);

  function unmount(original: HTMLElement) {
    const previous = mounted.get(original);
    if (anchor && previous?.group.contains(anchor)) hide();
    previous?.group.remove();
    original.removeAttribute("data-bbd-review-original");
    mounted.delete(original);
  }

  function mount(frame: HTMLElement, raw: unknown, draftKey?: string, removeFileComment?: () => void, locked?: boolean) {
    const isDraft = Boolean(draftKey || removeFileComment);
    const line = frame.closest<HTMLElement>(ATTACHMENT_LINE);
    const original = isDraft && !line ? frame.parentElement : frame;
    if (!original) return;
    const disabled = locked ?? (isDraft && frame.getAttribute("aria-disabled") === "true");
    const previous = mounted.get(original);
    if (previous?.attachment === raw && previous?.disabled === disabled) return;
    const pane = reviewPane(frame.closest<HTMLElement>(SENT) ?? frame);
    const parsed = reviewSchema.safeParse(raw);
    if (!pane || pane.serverId !== serverId || !parsed.success) {
      if (previous) unmount(original);
      return;
    }
    if (previous) unmount(original);
    const group = document.createElement("div");
    group.className = "bbd-review-cards";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Review comments");
    const review: Review = parsed.data;
    const draft = draftKey ? reviewDraft(frame, draftKey) : undefined;
    const removals = draft ? draftRemovals(draft, review.comments) : [];
    for (const [index, comment] of review.comments.entries()) {
      const button = document.createElement("button");
      button.className = "bbd-review-card";
      button.type = "button";
      button.disabled = disabled;
      button.setAttribute("aria-label", location(comment, true) + " — " + comment.body);
      const title = document.createElement("strong");
      title.textContent = location(comment, false);
      const body = document.createElement("span");
      body.textContent = comment.body;
      button.append(title, body);
      button.onpointerenter = () => preview(button, comment);
      button.onpointerleave = leave;
      button.onfocus = () => preview(button, comment);
      button.onblur = leave;
      button.onclick = (event) => {
        event.stopPropagation();
        hide();
        navigation.reveal(pane, review, comment);
      };
      if (!isDraft) {
        group.append(button);
        continue;
      }
      const card = document.createElement("div");
      card.className = "bbd-review-draft-card";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "bbd-review-remove";
      remove.disabled = disabled;
      remove.textContent = "×";
      remove.title = "Delete comment on " + location(comment, true);
      remove.setAttribute("aria-label", remove.title + " — " + comment.body);
      remove.onclick = (event) => {
        event.stopPropagation();
        hide();
        if (removeFileComment) removeFileComment();
        else if (!removals[index]?.())
          report("This comment could not be removed. Check its current draft in Changes.");
      };
      card.append(button, remove);
      group.append(card);
    }
    if (line) compact.place(line, original, group);
    else original.after(group);
    original.setAttribute("data-bbd-review-original", "");
    mounted.set(original, { group, attachment: raw, disabled, fileDraft: Boolean(removeFileComment) });
  }

  function clearSaved(state: SentState) {
    for (const anchor of state.placeholders) {
      unmount(anchor);
      anchor.remove();
    }
    state.placeholders = [];
    state.prompt?.remove();
    state.nativeText?.removeAttribute("data-bbd-review-original");
    state.nativeText = state.prompt = undefined;
  }

  function inspectMessage(message: HTMLElement) {
    for (const props of ownerProps(message)) {
      const body = field(props, "message");
      const agent = field(props, "agentId");
      const id = field(props, "messageId") || field(props, "itemId");
      if (typeof agent !== "string" || typeof id !== "string" || typeof body !== "string") continue;
      const pane = reviewPane(message);
      if (pane?.serverId !== serverId) return;
      const key = JSON.stringify([serverId, pane.workspaceId, agent, id]);
      let state = sent.get(message);
      if (state && state.key !== key) {
        clearSaved(state);
        state = undefined;
      }
      state ??= { key, placeholders: [] };
      sent.set(message, state);
      const attachments = field(props, "attachments");
      if (
        Array.isArray(attachments) &&
        attachments.some((item) => field(item, "type") === "review" || fileCommentReview(field(item, "externalResource")))
      ) {
        clearSaved(state);
        const frames = attachmentFrames(message);
        if (state.attachments !== attachments) {
          state.attachments = attachments;
          state.saved = attachmentReviews(attachments);
          if (state.saved.length) void history.save(key, state.saved);
        }
        attachments.forEach((item, index) => {
          const type = field(item, "type");
          const frame = frames.get(type + ":" + index);
          const review = type === "review" ? item : fileCommentReview(field(item, "externalResource"));
          if (frame && review) mount(frame, review);
        });
      } else {
        if (state.message !== body) {
          clearSaved(state);
          state.message = body;
          state.rendered = readReviewText(body);
        }
        const reviews = state.rendered?.reviews ?? state.saved;
        if (!reviews) {
          if (state.attachments === null) return;
          state.attachments = null;
          const pending = state;
          void history.read(key).then((reviews) => {
            if (sent.get(message) !== pending || pending.saved || !message.isConnected) return;
            pending.saved = reviews;
            if (reviews.length) inspectMessage(message);
          });
          return;
        }
        if (!reviews.length) return;
        const text = message.querySelector<HTMLElement>('[data-message-text="true"]');
        // An attachment-only bubble either precedes the trailing controls or ends the content column.
        const previewBody = text?.parentElement ?? message.querySelector<HTMLElement>(
          ':scope > :first-child > :is(:has(+ [data-testid="user-message-trailing-row"]), :last-child:not([data-testid])) > :first-child > :first-child'
        );
        if (!previewBody) return;
        if (text && state.rendered && state.nativeText !== text) {
          state.nativeText?.removeAttribute("data-bbd-review-original");
          state.prompt?.remove();
          state.nativeText = text;
          text.setAttribute("data-bbd-review-original", "");
          const prompt = document.createElement("div");
          prompt.className = text.className;
          prompt.dir = "auto";
          prompt.textContent = state.rendered.prompt;
          if (state.rendered.prompt) text.after(prompt);
          state.prompt = prompt;
        }
        reviews.forEach((review, i) => {
          let original = state.placeholders[i];
          if (!original?.isConnected) {
            original = document.createElement("span");
            previewBody.insertBefore(original, text);
            state.placeholders[i] = original;
          }
          mount(original, review);
        });
      }
      return;
    }
  }

  function inspect(element: HTMLElement) {
    if (element.matches(ROOT)) {
      if (reviewPane(element)?.serverId === serverId) submissions.observe(element);
      return;
    }
    if (element.matches(SOURCE)) {
      if (reviewPane(element)?.serverId === serverId) element.dataset.bbdFileSource = serverId;
      return;
    }
    if (element.matches(SENT)) {
      inspectMessage(element);
      return;
    }
    if (element.matches(COMPOSER_LINE)) {
      drafts.add(element);
      for (const draft of compactDrafts(element)) {
        mount(draft.frame, draft.raw, draft.draftKey, draft.remove, draft.disabled);
      }
      return;
    }
    if (element.closest(ATTACHMENT_LINE)) return;
    drafts.add(element);
    for (const props of ownerProps(element)) {
      const attachment = field(props, "attachment");
      const file = fileCommentReview(field(attachment, "item"));
      if (file) {
        mount(element, file, undefined, () => {
          const remove = element.nextElementSibling;
          if (remove instanceof HTMLElement) remove.click();
        });
        return;
      }
      const key = field(attachment, "reviewDraftKey");
      if (field(attachment, "kind") === "review" && typeof key === "string" && key) {
        mount(element, field(attachment, "attachment"), key);
        return;
      }
    }
    if (element.parentElement && mounted.has(element.parentElement)) unmount(element.parentElement);
  }

  const selector = [DRAFT, FILE_DRAFT, COMPOSER_LINE, SENT, SOURCE, ROOT].join(",");
  function scan(element: HTMLElement) {
    if (element.matches(selector)) inspect(element);
    element.querySelectorAll<HTMLElement>(selector).forEach(inspect);
  }
  const observer = new MutationObserver((records) => {
    const messages = new Set<HTMLElement>();
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (
          !(node instanceof HTMLElement) ||
          node.classList.contains("bbd-review-cards") ||
          node.closest(".bbd-review-popover")
        )
          continue;
        scan(node);
        const message = node.parentElement?.closest<HTMLElement>(SENT);
        if (message) messages.add(message);
      }
    }
    for (const message of messages) inspect(message);
    let removedFileDraft = false;
    for (const [original, entry] of mounted) {
      if (original.isConnected) continue;
      if (entry.fileDraft) removedFileDraft = true;
      unmount(original);
    }
    if (removedFileDraft) refreshFileFeedback();
    compact.sync();
    for (const draft of drafts) if (!draft.isConnected) drafts.delete(draft);
    for (const [message, state] of sent)
      if (!message.isConnected) {
        clearSaved(state);
        sent.delete(message);
      }
  });
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };
  document.addEventListener("keydown", escape);
  observer.observe(document.body, { subtree: true, childList: true });
  scan(document.body);
  // Editing a draft can change its React props without changing the native comment count or DOM.
  const refresh = window.setInterval(() => {
    for (const draft of drafts) inspect(draft);
  }, 450);
  return () => {
    clearInterval(refresh);
    observer.disconnect();
    document.removeEventListener("keydown", escape);
    navigation.clear();
    hide();
    for (const original of mounted.keys()) unmount(original);
    compact.dispose();
    submissions.dispose();
    for (const state of sent.values()) clearSaved(state);
    sent.clear();
    style.remove();
  };
}
