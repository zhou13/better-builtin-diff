import { defineAttachmentSource, defineRpc, PluginAttachmentItemSchema } from "@getpaseo/plugin";
import { z } from "zod";

export const fileCommentType = "paseo-source-line-comment";
export const fileCommentSearch = defineRpc({
  name: "file-comment.search",
  input: z.object({ query: z.string() }),
  output: z.object({ items: z.array(PluginAttachmentItemSchema) })
});
export const fileComments = defineAttachmentSource({
  id: "file-comments",
  title: "File comment",
  icon: "MessageSquare",
  pickerTitle: "Attach a file comment",
  searchPlaceholder: "/path/to/file:line comment",
  search: fileCommentSearch
});

export function fileCommentId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

export function fileComment(path: string, absolutePath: string, line: number, body: string, source?: string) {
  const url = new URL("file:///");
  const windowsPath = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(absolutePath);
  const normalized = windowsPath ? absolutePath.replaceAll("\\", "/") : absolutePath;
  const segments = normalized.split("/").map(encodeURIComponent);
  if (windowsPath && /^[A-Za-z]:/.test(normalized)) segments[0] = normalized.slice(0, 2);
  if (windowsPath && normalized.startsWith("//")) {
    url.hostname = segments[2];
    segments.splice(0, 3);
  }
  url.pathname = segments.join("/");
  url.hash = "L" + line;
  const identifier = path + ":" + line;
  return {
    id: fileCommentId(),
    identifier,
    title: body,
    url: url.href,
    text: [identifier, ...(source === undefined ? [] : ["> " + source]), "", body].join("\n"),
    resourceType: fileCommentType
  };
}

export function fileLocation(identifier: string) {
  const match = /^(.+):([1-9]\d*)$/.exec(identifier);
  if (!match) return;
  const line = Number(match[2]);
  if (Number.isSafeInteger(line)) return { path: match[1], line };
}
