import { fileCommentType, fileLocation } from "../shared/file-comments";
import { field } from "./field.ts";
import type { Review } from "./review-target";

const cache = new WeakMap<object, Review>();

export function fileCommentReview(resource: unknown) {
  if (typeof resource !== "object" || !resource || field(resource, "resourceType") !== fileCommentType)
    return;
  const cached = cache.get(resource);
  if (cached) return cached;
  const identifier = field(resource, "identifier");
  const body = field(resource, "title");
  const at = typeof identifier === "string" && fileLocation(identifier);
  if (!at || typeof body !== "string") return;
  const review: Review = {
    type: "review",
    mode: "uncommitted",
    cwd: "",
    comments: [
      {
        filePath: at.path,
        lineNumber: at.line,
        side: "new",
        body,
        sourceFile: true,
        context: { targetLine: { type: "context", content: "" } }
      }
    ]
  };
  cache.set(resource, review);
  return review;
}
