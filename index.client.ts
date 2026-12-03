import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { installExpansion } from "./client/expand";
import { installDiffFind } from "./client/web";

export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};
  const find = installDiffFind();
  const stopExpansion = installExpansion(client);
  client.addCommandCenterItem({
    id: "find",
    context: "workspace",
    title: "Find in Changes",
    icon: "Search",
    keywords: ["diff", "search", "Better Built-in Diff", "better-builtin-diff", "Native Changes+", "Diff Scout", "scout"],
    onSelect: () => find.open(),
  });
  return () => {
    stopExpansion();
    find.dispose();
  };
}
