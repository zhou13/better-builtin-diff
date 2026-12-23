import { reviewPane } from "./review-bridge";

const chat = '[data-testid="agent-chat-scroll"]';
const badge = '[data-testid="tool-call-badge"]';
const footer = '[data-testid="turn-footer"]';
const label = '[data-testid="turn-footer-timing-label"]';
const control = ':is(button, [role="button"]):not([data-testid="assistant-fork-menu-trigger"])';
const timing = `${footer}:has(${label}):not(:has(${control}))`;
const rowId = ':is([data-history-row-id^="agent_tool_task_notification_"], [data-history-row-id^="agent_tool_turn:"][data-history-row-id*="/task_notification_"])';
const notice = `${rowId}:has(> div > ${badge}:only-child)`;
const badgeLabels = `:is(${badge} > :first-child > :first-child > :nth-child(2), ${badge} > :first-child > :first-child > :only-child > :nth-child(2))`;

export function installTaskNotifications(serverId: string) {
  const scope = `[data-bbd-notices="${CSS.escape(serverId)}"]`;
  const row = `${scope} ${notice}`;
  // Paseo renders the last turn's footer in a sibling of the list of history rows.
  const tail = `${scope} div:has(> ${rowId}:last-child > div > ${badge}:only-child)`;
  const rowTime = `${row} > ${timing}`;
  const tailTime = `${tail} + div > ${timing}`;
  const style = document.createElement("style");
  style.textContent = `
    ${row} ${badge} { margin-bottom: 0; margin-inline-end: 0; }
    ${row} + ${notice} ${badgeLabels} > [dir]:first-child:not(:last-child) {
      position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
    }
    ${row} + ${notice} ${badgeLabels} > [dir]:nth-child(2) {
      margin-inline-start: 0;
    }
    ${row} ${badgeLabels} > [dir]:nth-child(2) {
      white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
    }
    ${row}:has(> ${footer} ${label}):not(:has(> ${footer} ${control})) {
      display: grid !important; grid-template-columns: minmax(0, 1fr) auto; align-items: start;
      box-sizing: border-box; padding-inline: max(0px, calc((100% - var(--content-max-width, 100%)) / 2));
    }
    ${rowTime}, ${tailTime} {
      margin-block: 0; align-self: start; width: auto; padding-block: 4px;
    }
    ${rowTime} > div, ${tailTime} > div {
      padding-bottom: 0; min-height: 24px;
    }
    ${rowTime} ${label}, ${tailTime} ${label} {
      white-space: nowrap; font-variant-numeric: tabular-nums;
    }
    ${tail}:has(+ div > ${footer} ${label}):not(:has(+ div > ${footer} ${control})) > :last-child ${badge} > :first-child {
      padding-inline-end: min(35%, 14ch);
    }
    ${tailTime} {
      align-self: center; width: 100%; align-items: flex-end; pointer-events: none;
    }
    ${tailTime} > div { align-self: flex-end; width: max-content; max-width: 100%; pointer-events: auto; }
    ${tail}:not(:has(> :last-child ${badge} > :nth-child(2))) + div > ${timing} { margin-top: -32px; }
  `;
  document.head.append(style);
  function mark(element: HTMLElement) {
    if (reviewPane(element)?.serverId === serverId) element.dataset.bbdNotices = serverId;
  }
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(chat)) mark(node);
        else if (node.childElementCount) node.querySelectorAll<HTMLElement>(chat).forEach(mark);
      }
  });
  observer.observe(document.body, { subtree: true, childList: true });
  document.querySelectorAll<HTMLElement>(chat).forEach(mark);
  return () => {
    observer.disconnect();
    document.querySelectorAll<HTMLElement>(scope).forEach((node) => delete node.dataset.bbdNotices);
    style.remove();
  };
}
