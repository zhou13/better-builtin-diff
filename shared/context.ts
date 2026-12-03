import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const PAGE = 30;
export const contextRpc = defineRpc({
  name: "diff.context",
  input: z.object({
    workspaceId: z.string().min(1),
    path: z.string().min(1),
    oldPath: z.string().min(1),
    oldStart: z.number().int().nonnegative(),
    baseRef: z.string().min(1).nullable(),
    ignoreWhitespace: z.boolean(),
    source: z.enum(["worktree", "HEAD"]),
    start: z.number().int().nonnegative(),
    count: z.number().int().min(1).max(PAGE),
    anchorStart: z.number().int().nonnegative(),
    anchor: z.array(z.string()).max(3),
    revision: z.string().optional(),
  }),
  output: z.object({
    lines: z.array(z.string()).max(PAGE),
    tokens: z
      .array(z.array(z.object({ text: z.string(), style: z.string().nullable() })))
      .max(PAGE)
      .optional(),
    total: z.number().int(),
    revision: z.string(),
  }),
});
