import { z } from "zod";

const commentSchema = z.object({
  filePath: z.string(),
  sourceFile: z.literal(true).optional(),
  side: z.enum(["old", "new"]),
  lineNumber: z.number().int().positive(),
  body: z.string(),
  context: z.object({
    targetLine: z.object({ type: z.enum(["add", "remove", "context"]), content: z.string() }),
  }),
});
export const draftCommentsSchema = commentSchema
  .omit({ context: true, sourceFile: true })
  .extend({ id: z.string() })
  .array();
export const reviewSchema = z.object({
  type: z.literal("review"),
  cwd: z.string(),
  mode: z.enum(["all", "base", "uncommitted"]),
  baseRef: z.string().nullish(),
  comments: z.array(commentSchema).min(1),
});
export type Review = z.infer<typeof reviewSchema>;
export type ReviewComment = z.infer<typeof commentSchema>;

// Codex and other providers can replay Paseo's rendered attachment as part of the prompt text.
export function readReviewText(message: string) {
  const header =
    /^Paseo review attachment \((uncommitted|all|base)\)\nCWD: ([^\n]+)\n(?:Base: ([^\n]+)\n)?\n/gm;
  const headers = Array.from(message.matchAll(header));
  if (!headers.length) return;
  const reviews: Review[] = [];
  for (const [i, match] of headers.entries()) {
    const block = message
      .slice(match.index + match[0].length, headers[i + 1]?.index)
      .replace(/\n+$/, "");
    const chunks = block.split(/\n\n(?=Comment \d+: )/);
    const comments = [];
    for (const [n, chunk] of chunks.entries()) {
      const lines = chunk.split("\n");
      const title = /^Comment (\d+): (.+):(old|new):(\d+)$/.exec(lines[0]);
      if (!title || Number(title[1]) !== n + 1) return;
      const hunk = lines.findLastIndex((line) => /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line));
      if (hunk < 2) return;
      let targetLine;
      for (const line of lines.slice(hunk + 1)) {
        const entry = /^(> |  ) *(-|\d+) +(-|\d+) ([+ -])(.*)$/.exec(line);
        if (!entry) return;
        if (entry[1] !== "> ") continue;
        if (targetLine || entry[title[3] === "old" ? 2 : 3] !== title[4]) return;
        targetLine = {
          type: entry[4] === "+" ? "add" : entry[4] === "-" ? "remove" : "context",
          content: entry[5],
        };
      }
      if (!targetLine) return;
      comments.push({
        filePath: title[2],
        side: title[3],
        lineNumber: Number(title[4]),
        body: lines.slice(1, hunk).join("\n"),
        context: { targetLine },
      });
    }
    const parsed = reviewSchema.safeParse({
      type: "review",
      mode: match[1],
      cwd: match[2],
      baseRef: match[3],
      comments,
    });
    if (!parsed.success) return;
    reviews.push(parsed.data);
  }
  return { prompt: message.slice(0, headers[0].index).trimEnd(), reviews };
}
