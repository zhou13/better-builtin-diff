import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { features } from "./client/host/features";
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
  const { add, dispose } = features();
  const attachments = add("file attachments", () => client.addAttachmentSource(fileComments));
  add("diff search", () => {
    const find = installDiffFind();
    add("search command", () =>
      client.addCommandCenterItem({
        id: "find",
        context: "workspace",
        title: "Find in Changes",
        icon: "Search",
        keywords: [
          "diff",
          "search",
          "Better Built-in Diff",
          "better-builtin-diff",
          "Native Changes+",
          "Diff Scout",
          "scout",
        ],
        onSelect: () => find.open(),
      })
    );
    return find.dispose;
  });
  let stopped = false;
  let retry = 0;
  async function start() {
    let serverId: string;
    try {
      serverId = (await client.paseo.hosts.list()).self.serverId;
    } catch {
      if (!stopped) retry = window.setTimeout(() => void start(), 5000);
      return;
    }
    if (stopped) return;
    add("branch copy", () => installBranchCopy(serverId));
    add("moved files", () => installMovedFiles(serverId));
    add("diff expansion", () => installExpansion(client, serverId));
    add("review shortcuts", () => installReviewKeys(serverId));
    add("task notifications", () => installTaskNotifications(serverId));
    const history = reviewHistory();
    add("review history", () => history.close);
    let refresh = () => {};
    if (attachments) {
      add("file comments", () => {
        const feedback = fileFeedback(client, serverId, history);
        refresh = feedback.refresh;
        return installFileComments(client, serverId, feedback);
      });
    }
    add("review cards", () => installReviewCards(serverId, history, refresh));
  }
  void start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    return dispose();
  };
}
