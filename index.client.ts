import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { installBranchCopy } from "./client/branch-copy";
import { installExpansion } from "./client/expand";
import { installReviewCards } from "./client/review-cards";
import { installReviewKeys } from "./client/review-keys";
import { installTaskNotifications } from "./client/task-notifications";
import { installDiffFind } from "./client/web";

export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};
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
    const stopExpansion = installExpansion(client, serverId);
    const stopReviews = installReviewCards(serverId);
    const stopReviewKeys = installReviewKeys(serverId);
    const stopNotifications = installTaskNotifications(serverId);
    stopHost = () => {
      stopReviewKeys();
      stopNotifications();
      stopBranchCopy();
      stopReviews();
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
    find.dispose();
  };
}
