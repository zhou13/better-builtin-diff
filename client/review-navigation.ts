import { selectComparison } from "./host/changes";
import { matchesComparison } from "./host/checkout";
import { locateComment, readLayout } from "./diff";
import { readPane } from "./host/pane";
import type { Review, ReviewComment } from "./review-target";
import { SOURCE, renderedSourceLine } from "./host/source";
import { bindSurface, ROOT, SCROLL, WORKING_DIFF, visible } from "./host/surface";

export function reviewNavigation(report: (message: string) => void) {
  let timer = 0;
  let marker: HTMLElement | undefined;
  let flash: Animation | undefined;
  function clear() {
    clearTimeout(timer);
    flash?.cancel();
    marker?.remove();
    marker = undefined;
  }

  function reveal(
    pane: NonNullable<ReturnType<typeof readPane>>,
    review: Review,
    comment: ReviewComment
  ) {
    clear();
    if (comment.sourceFile) {
      if (!pane.openSource) return report("This version of Paseo cannot open the source line.");
      pane.openSource(comment.filePath, comment.lineNumber);
      const until = performance.now() + 6000;
      const highlight = () => {
        for (const host of document.querySelectorAll<HTMLElement>(SOURCE)) {
          if (!visible(host)) continue;
          const destination = readPane(host);
          if (destination?.serverId !== pane.serverId || destination.workspaceId !== pane.workspaceId ||
              destination.path !== comment.filePath ||
              destination.lineStart !== comment.lineNumber) continue;
          const line = renderedSourceLine(host, comment.lineNumber);
          if (line) {
            flash = line.animate([{ backgroundColor: "rgba(235, 175, 52, .38)" }, { backgroundColor: "transparent" }], 2400);
            return;
          }
        }
        if (performance.now() < until) timer = window.setTimeout(highlight, 75);
      };
      timer = window.setTimeout(highlight, 0);
      return;
    }
    const request = Date.now();
    if (!pane.openFile) return report("This version of Paseo cannot open the diff line.");
    pane.openFile(comment.filePath, request);
    const deadline = performance.now() + 6000;
    let failure = "The commented line is no longer visible in this diff.";
    let switchedMode = false;
    let previous: unknown;
    function seek() {
      for (const panel of document.querySelectorAll<HTMLElement>(WORKING_DIFF)) {
        if (!visible(panel)) continue;
        const destination = readPane(panel);
        if (
          destination?.serverId !== pane.serverId ||
          destination.workspaceId !== pane.workspaceId ||
          destination.focusRequestId !== request
        )
          continue;
        if (!switchedMode && selectComparison(panel, review)) {
          switchedMode = true;
          continue;
        }
        const root = panel.querySelector<HTMLElement>(ROOT);
        if (!root) continue;
        const raw = bindSurface(root)?.current();
        if (previous === raw) continue;
        previous = raw;
        const scroll = root.querySelector<HTMLElement>(SCROLL);
        const model = readLayout(raw);
        if (!scroll || !model) continue;
        const section = model.files.find((file) => file.path === comment.filePath);
        const sample = section ?? model.files[0];
        if (!sample || !matchesComparison(root, pane.serverId, review, sample.file.hunks)) {
          failure = "Open the original comparison to see this commented line.";
          continue;
        }
        failure = "The commented line is no longer visible in this diff.";
        if (!section || section.isCollapsed) continue;
        const hit = locateComment(model, section, comment);
        const content = scroll.querySelector("canvas")?.parentElement;
        if (!hit || !content) continue;
        scroll.scrollTop = Math.max(
          0,
          hit.top - Math.max(section.headerHeight, (scroll.clientHeight - hit.height) / 2)
        );
        marker = document.createElement("div");
        marker.className = "bbd-review-line";
        marker.setAttribute("aria-hidden", "true");
        marker.style.top = hit.top + "px";
        marker.style.height = hit.height + "px";
        marker.style.left = (100 * hit.column) / hit.columns + "%";
        marker.style.width = 100 / hit.columns + "%";
        content.append(marker);
        timer = window.setTimeout(clear, 2500);
        return;
      }
      if (performance.now() < deadline) timer = window.setTimeout(seek, 65);
      else report(failure);
    }
    timer = window.setTimeout(seek, 80);
  }
  return { reveal, clear };
}
