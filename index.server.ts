import type { PluginServerContext } from "@getpaseo/plugin/server";
import { contextRpc } from "./shared/context";
import { readContext } from "./server/source";

export default function contribute(server: PluginServerContext) {
  server.handle(contextRpc, async (request, { paseo }) => {
    const workspace = await paseo.workspaces.ref(request.workspaceId).refresh();
    if (!workspace) throw new Error("Workspace is unavailable.");
    return readContext(workspace.workspaceDirectory, request);
  });
  return () => {};
}
