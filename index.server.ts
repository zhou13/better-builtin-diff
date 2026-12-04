import type { PluginServerContext } from "@getpaseo/plugin/server";
import { contextRpc } from "./shared/context";
import { readContext } from "./server/source";
import { fileComment, fileCommentSearch, fileLocation } from "./shared/file-comments";

export default function contribute(server: PluginServerContext) {
  server.handle(fileCommentSearch, ({ query }) => {
    const match = /^((?:\/|[A-Za-z]:[\\/]).+?:[1-9]\d*)\s+([\s\S]+)$/.exec(query.trim());
    const at = match && fileLocation(match[1]);
    return { items: match && at ? [fileComment(at.path, at.path, at.line, match[2])] : [] };
  });
  server.handle(contextRpc, async (request, { paseo }) => {
    const workspace = await paseo.workspaces.ref(request.workspaceId).refresh();
    if (!workspace) throw new Error("Workspace is unavailable.");
    return readContext(workspace.workspaceDirectory, request);
  });
  return () => {};
}
