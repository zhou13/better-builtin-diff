import type { PluginClientContext } from "@getpaseo/plugin/client";
import { fileCommentId, fileComments } from "../shared/file-comments";
import { fileCommentReview } from "./file-comment-review";
import { openAgentIds } from "./review-bridge";
import type { reviewHistory } from "./review-history";

export function fileFeedback(
  client: PluginClientContext,
  serverId: string,
  history: ReturnType<typeof reviewHistory>
) {
  const remembered = new Map<string, string>();
  const send = document.createElement("button");
  send.type = "button";
  send.className = "bbd-file-send";
  const status = document.createElement("div");
  status.className = "bbd-file-status";
  status.setAttribute("role", "status");
  let timer = 0;
  let current: { host: HTMLElement; workspaceId: string; agentId: string } | undefined;
  let retry: { key: string; id: string } | undefined;

  function notes(agentId: string) {
    return client.composers({ agentId })[0]?.attachments.filter((a) => a.sourceId === fileComments.id) ?? [];
  }
  function show(host: HTMLElement, workspaceId: string, agentId: string, focus = false) {
    remembered.set(workspaceId, agentId);
    current = { host, workspaceId, agentId };
    const count = notes(agentId).length;
    if (!count) {
      send.remove();
      return;
    }
    status.remove();
    send.removeAttribute("title");
    send.textContent = "Send feedback (" + count + ")";
    if (host !== send.parentElement) host.append(send);
    if (focus) send.focus({ preventScroll: true });
  }
  function restore(host: HTMLElement, workspaceId: string) {
    const ids = openAgentIds(host, serverId + ":" + workspaceId);
    const previous = remembered.get(workspaceId);
    if (previous && ids.includes(previous) && notes(previous).length) {
      show(host, workspaceId, previous);
      return;
    }
    const withNotes = ids.filter((id) => notes(id).length > 0);
    if (withNotes.length === 1) show(host, workspaceId, withNotes[0]);
    else if (current?.host === host) send.remove();
  }
  send.onclick = async () => {
    if (!current || send.disabled) return;
    const { host, workspaceId, agentId } = current;
    const selected = notes(agentId);
    const composer = client.composers({ agentId })[0];
    if (
      !composer ||
      !selected.length ||
      !openAgentIds(host, serverId + ":" + workspaceId).includes(agentId)
    ) {
      send.remove();
      return;
    }
    const key = JSON.stringify([workspaceId, agentId, selected.map((a) => a.item.id)]);
    if (retry?.key !== key) retry = { key, id: fileCommentId() };
    const messageId = retry.id;
    send.disabled = true;
    try {
      const reviews = selected.flatMap(({ item }) => fileCommentReview(item) ?? []);
      await history.save(JSON.stringify([serverId, workspaceId, agentId, messageId]), reviews);
      await client.paseo.agents.ref(agentId).send("Please address this code review.", {
        messageId,
        activeTurnBehavior: "queue",
        attachments: selected.map(({ item }) => ({
          type: "text",
          mimeType: "text/plain",
          title: item.identifier,
          text: item.text,
          externalResource: {
            provider: "better-builtin-diff",
            providerLabel: fileComments.title,
            resourceType: item.resourceType,
            id: item.id,
            identifier: item.identifier,
            title: item.title,
            url: item.url
          }
        }))
      });
      for (const { item } of selected)
        composer.removeAttachment({ sourceId: fileComments.id, itemId: item.id });
      retry = undefined;
      if (current?.host === host && current.agentId === agentId) {
        show(host, workspaceId, agentId);
        if (!send.isConnected) {
          status.textContent = "Feedback sent";
          host.append(status);
          clearTimeout(timer);
          timer = window.setTimeout(() => status.remove(), 2500);
        }
      }
    } catch (error) {
      if (current?.host === host && current.agentId === agentId) {
        send.textContent = "Retry sending feedback";
        send.title = error instanceof Error ? error.message : "Could not send feedback";
      }
    } finally {
      send.disabled = false;
    }
  };
  return {
    show,
    restore,
    refresh() {
      if (current && send.isConnected && !send.disabled)
        show(current.host, current.workspaceId, current.agentId);
    },
    dispose() {
      current = undefined;
      clearTimeout(timer);
      status.remove();
      send.remove();
    }
  };
}
