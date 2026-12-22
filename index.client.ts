import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { installBranchCopy } from "./client/branch-copy";
import { installExpansion } from "./client/expand";
import { installMovedFiles } from "./client/moved-files";
import { installReviewCards } from "./client/review-cards";
import { reviewHistory } from "./client/review-history";
import { installReviewKeys } from "./client/review-keys";
import { fileFeedback } from "./client/file-feedback";
import { installFileComments } from "./client/file-comments";
import { fileComments } from "./shared/file-comments";
import { installTaskNotifications } from "./client/task-notifications";
import { installDiffFind } from "./client/web";

export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};
  const stopAttachmentSource = client.addAttachmentSource(fileComments);
  const find = installDiffFind();
  let stopped = false;
  let retry = 0;
  let stopHost: (() => void) | undefined;
  async function start() {
    let serverId: string;
    try {
      serverId = (await client.paseo.hosts.list()).self.serverId;
    } catch {
      if (!stopped) retry = window.setTimeout(() => void start(), 5000);
      return;
    }
    if (stopped) return;
    const stopBranchCopy = installBranchCopy(serverId);
    const stopMovedFiles = installMovedFiles(serverId);
    const stopExpansion = installExpansion(client, serverId);
    const history = reviewHistory();
    const feedback = fileFeedback(client, serverId, history);
    const stopReviews = installReviewCards(serverId, history, feedback.refresh);
    const stopReviewKeys = installReviewKeys(serverId);
    const stopFiles = installFileComments(client, serverId, feedback);
    const stopNotifications = installTaskNotifications(serverId);
    stopHost = () => {
      stopFiles();
      stopReviewKeys();
      stopNotifications();
      stopBranchCopy();
      stopMovedFiles();
      stopReviews();
      history.close();
      stopExpansion();
    };
  }
  void start();
  client.addCommandCenterItem({
    id: "find",
    context: "workspace",
    title: "Find in Changes",
    icon: "Search",
    keywords: ["diff", "search", "Better Built-in Diff", "better-builtin-diff", "Native Changes+", "Diff Scout", "scout"],
    onSelect: () => find.open(),
  });
  return () => {
    stopped = true;
    clearTimeout(retry);
    stopHost?.();
    stopAttachmentSource();
    find.dispose();
  };
}
