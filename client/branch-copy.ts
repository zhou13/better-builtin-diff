import { copyText } from "@getpaseo/plugin/client/ui";
import { field } from "./diff";
import { ownerProps } from "./review-bridge";

const SWITCHER = '[data-testid="changes-branch-switcher"]';
const copyLabel = "Copy branch name";
const icons = {
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  copied: '<path d="m4 12 5 5L20 6"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/>',
};
const css = `
.bbd-copy-branch { flex:none; display:grid; place-items:center; width:24px; height:24px; padding:0; border:0; border-radius:4px; color:var(--colors-foreground-muted,GrayText); background:transparent; cursor:pointer }
.bbd-copy-branch:hover,.bbd-copy-branch:focus-visible { color:var(--colors-foreground,CanvasText); background:var(--colors-interaction-highlight,ButtonFace) }
.bbd-branch-status { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
`;

function branchName(trigger: HTMLElement, serverId: string) {
  for (const props of ownerProps(trigger)) {
    if (field(props, "isGitCheckout") === true && field(props, "serverId") === serverId) {
      // Paseo truncates this label with CSS. Its text node contains the full checked-out name.
      return trigger.firstElementChild?.textContent || undefined;
    }
  }
}

function attach(trigger: HTMLElement, serverId: string, status: HTMLElement) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "bbd-copy-branch";
  button.setAttribute("aria-label", copyLabel);
  let timer = 0;
  let attempt = 0;
  function paint(icon: keyof typeof icons, title: string) {
    button.innerHTML =
      '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      icons[icon] +
      "</svg>";
    button.title = title;
  }
  function reset() {
    ++attempt;
    clearTimeout(timer);
    paint("copy", copyLabel);
  }
  reset();
  button.onclick = async () => {
    const name = branchName(trigger, serverId);
    if (!name) return;
    reset();
    const request = attempt;
    status.textContent = "";
    let copied: boolean;
    try {
      await copyText(name);
      copied = true;
    } catch {
      copied = false;
    }
    if (request !== attempt || !button.isConnected || branchName(trigger, serverId) !== name)
      return;
    const message = copied ? "Branch name copied" : "Could not copy branch name";
    paint(copied ? "copied" : "error", message);
    status.textContent = message;
    timer = window.setTimeout(reset, 1600);
  };
  // Insert beside the branch picker's anchor so its dropdown keeps its own hit target.
  trigger.parentElement?.after(button);
  return {
    reset,
    dispose() {
      ++attempt;
      clearTimeout(timer);
      button.remove();
    },
  };
}

export function installBranchCopy(serverId: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const status = document.createElement("span");
  status.className = "bbd-branch-status";
  status.setAttribute("role", "status");
  document.body.append(status);
  const controls = new Map<HTMLElement, ReturnType<typeof attach>>();
  function sync(trigger: HTMLElement) {
    const control = controls.get(trigger);
    if (!trigger.isConnected || !branchName(trigger, serverId)) {
      control?.dispose();
      controls.delete(trigger);
    } else if (!control) {
      controls.set(trigger, attach(trigger, serverId, status));
    } else {
      control.reset();
    }
  }
  const observer = new MutationObserver((records) => {
    for (const trigger of controls.keys()) if (!trigger.isConnected) sync(trigger);
    for (const record of records) {
      if (record.type === "attributes") {
        if (record.target instanceof HTMLElement && record.target.matches(SWITCHER))
          sync(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(SWITCHER)) sync(node);
        else if (node.childElementCount) node.querySelectorAll<HTMLElement>(SWITCHER).forEach(sync);
      }
    }
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributeFilter: ["aria-label"],
  });
  document.querySelectorAll<HTMLElement>(SWITCHER).forEach(sync);
  return () => {
    observer.disconnect();
    for (const control of controls.values()) control.dispose();
    status.remove();
    style.remove();
  };
}
