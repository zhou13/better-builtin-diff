import type { ReviewComment } from "./review-target";

type DraftComment = Pick<ReviewComment, "filePath" | "side" | "lineNumber" | "body"> & {
  id: string;
};

function lineKey({ filePath, side, lineNumber }: DraftComment | ReviewComment) {
  return JSON.stringify([filePath, side, lineNumber]);
}

function sameComment(left: DraftComment, right: ReviewComment) {
  return (
    left.filePath === right.filePath &&
    left.side === right.side &&
    left.lineNumber === right.lineNumber &&
    left.body === right.body
  );
}

interface Draft {
  comments(): readonly DraftComment[];
  remove(id: string): void;
}

export function draftRemovals(draft: Draft, comments: readonly ReviewComment[]) {
  // Paseo emits the draft in insertion order, skipping comments whose line is absent from the comparison.
  const targets = new Set(comments.map(lineKey));
  const saved = draft.comments().filter((entry) => targets.has(lineKey(entry)));
  if (
    saved.length !== comments.length ||
    !saved.every((entry, i) => sameComment(entry, comments[i]))
  )
    return [];
  return saved.map((entry, i) => {
    const comment = comments[i];
    return () => {
      const live = draft.comments().find((candidate) => candidate.id === entry.id);
      if (!live || !sameComment(live, comment)) return false;
      draft.remove(entry.id);
      return true;
    };
  });
}
