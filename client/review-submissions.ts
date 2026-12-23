import { field } from "./diff";
import { fileCommentReview } from "./file-comment-review";
import { ownerStores } from "./review-bridge";
import type { reviewHistory } from "./review-history";
import { reviewSchema } from "./review-target";

export function attachmentReviews(attachments: readonly unknown[]) {
  return attachments.flatMap((item) => {
    const review =
      field(item, "type") === "review"
        ? reviewSchema.safeParse(item).data
        : fileCommentReview(field(item, "externalResource"));
    return review ?? [];
  });
}

// Direct feedback is submitted while Changes is open. A provider may return only the prompt by the time the recipient tab renders.
export function watchReviewSubmissions(
  serverId: string,
  history: ReturnType<typeof reviewHistory>
) {
  let stop: (() => void) | undefined;
  function onChange(state: unknown, previous: unknown) {
    const session = field(field(state, "sessions"), serverId);
    const prev = field(field(previous, "sessions"), serverId);
    const pending = field(session, "messageSubmissions");
    if (!(pending instanceof Map) || pending === field(prev, "messageSubmissions")) return;
    const agents = field(session, "agents");
    if (!(agents instanceof Map)) return;
    for (const [agentId, submissions] of pending) {
      if (typeof agentId !== "string" || !Array.isArray(submissions)) continue;
      const previousSubmissions = field(prev, "messageSubmissions");
      if (previousSubmissions instanceof Map && previousSubmissions.get(agentId) === submissions)
        continue;
      const workspaceId = field(agents.get(agentId), "workspaceId");
      if (typeof workspaceId !== "string") continue;
      for (const channel of ["agentStreamHead", "agentStreamTail"]) {
        const streams = field(session, channel);
        const before = field(prev, channel);
        if (!(streams instanceof Map) || streams === before) continue;
        const stream = streams.get(agentId);
        if (!Array.isArray(stream) || (before instanceof Map && stream === before.get(agentId)))
          continue;
        const message: unknown = stream.at(-1);
        const id = field(message, "clientMessageId");
        const attachments = field(message, "attachments");
        if (
          field(message, "kind") !== "user_message" ||
          typeof id !== "string" ||
          !Array.isArray(attachments) ||
          !submissions.some((entry) => field(entry, "clientMessageId") === id)
        )
          continue;
        const reviews = attachmentReviews(attachments);
        if (reviews.length)
          void history.save(JSON.stringify([serverId, workspaceId, agentId, id]), reviews);
      }
    }
  }
  return {
    observe(frame: HTMLElement) {
      if (stop) return;
      for (const { getState, subscribe } of ownerStores(frame)) {
        if (typeof field(getState(), "beginAgentMessageSubmission") !== "function") continue;
        stop = subscribe(onChange);
        return;
      }
    },
    dispose() {
      stop?.();
    },
  };
}
