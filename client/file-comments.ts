import type { PluginClientContext } from "@getpaseo/plugin/client";
import { fileComment, fileCommentId, fileComments } from "../shared/file-comments";
import type { fileFeedback } from "./file-feedback";
import { field } from "./diff";
import { openAgentIds, ownerProps, reviewPane } from "./review-bridge";
import { SOURCE, lineUnderPointer, sourceLineText } from "./source-lines";
import { visible } from "./surface";

const css = `
.bbd-file-plus { position:absolute; left:1px; width:19px; height:19px; z-index:2; padding:0; border:0; border-radius:4px; background:var(--colors-accent,var(--colors-foreground,CanvasText)); color:var(--colors-accent-foreground,var(--colors-surface0,Canvas)); cursor:pointer; font:600 16px/18px system-ui }
.bbd-file-editor { position:absolute; left:4px; width:min(340px,calc(100% - 8px)); box-sizing:border-box; margin:0; padding:10px; border:1px solid var(--colors-border,GrayText); border-radius:8px; background:var(--colors-surface1,Canvas); color:var(--colors-foreground,CanvasText); box-shadow:0 3px 14px #0003; font:13px/1.4 system-ui; z-index:4 }
.bbd-file-editor label { display:block; font-weight:600; margin-bottom:6px; overflow-wrap:anywhere }
.bbd-file-editor textarea,.bbd-file-editor select { display:block; box-sizing:border-box; width:100%; background:var(--colors-surface0,Canvas); color:inherit; border:1px solid var(--colors-border,GrayText); border-radius:5px; font:inherit; padding:6px; margin:4px 0 }
.bbd-file-editor textarea { resize:vertical; min-height:56px }
.bbd-file-editor footer { display:flex; gap:6px; justify-content:flex-end }
.bbd-file-editor button,.bbd-file-send { border:1px solid var(--colors-border,GrayText); border-radius:5px; padding:4px 10px; font:inherit; color:inherit; background:var(--colors-surface0,Canvas); cursor:pointer }
.bbd-file-send { position:absolute; bottom:12px; left:50%; transform:translateX(-50%); z-index:2; font:500 13px/20px system-ui; color:var(--colors-surface0,Canvas); background:var(--colors-foreground,CanvasText) }
.bbd-file-status { position:absolute; bottom:12px; left:50%; transform:translateX(-50%); z-index:2; padding:5px 10px; border-radius:5px; color:var(--colors-foreground,CanvasText); background:var(--colors-surface1,Canvas); font:13px/20px system-ui }
.bbd-file-editor button:disabled { opacity:.5; cursor:default }
`;

function button(label: string) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  return element;
}

function filePath(host: HTMLElement) {
  for (const props of ownerProps(host)) {
    const path = field(field(props, "file"), "path");
    if (typeof path === "string") return path;
  }
}

export function installFileComments(
  client: PluginClientContext,
  serverId: string,
  feedback: ReturnType<typeof fileFeedback>
) {
  const style = document.createElement("style");
  const owned = '[data-bbd-file-source="' + CSS.escape(serverId) + '"]';
  style.textContent =
    css + owned + " { position:relative; padding-inline-start:20px; box-sizing:border-box }";
  document.head.append(style);
  const controller = new AbortController();
  const events = { capture: true, signal: controller.signal };
  const plus = button("+");
  plus.className = "bbd-file-plus";
  let hit: { host: HTMLElement; number: number; top: number } | undefined;
  const removePlus = () => {
    plus.remove();
    hit = undefined;
  };

  function hover(e: PointerEvent) {
    if (!(e.target instanceof Element) || e.target === plus) return;
    const host = e.target.closest<HTMLElement>(SOURCE);
    if (!host || host.querySelector(".bbd-file-editor") || !visible(host)) {
      removePlus();
      return;
    }
    if (host.dataset.bbdFileSource !== serverId) {
      if (reviewPane(host)?.serverId !== serverId) {
        removePlus();
        return;
      }
      host.dataset.bbdFileSource = serverId;
    }
    const gutter = host.querySelector(".cm-lineNumbers") ?? host.querySelector(".cm-scroller");
    if (
      !gutter ||
      e.clientX >
        (gutter.matches(".cm-lineNumbers")
          ? gutter.getBoundingClientRect().right
          : gutter.getBoundingClientRect().left)
    ) {
      removePlus();
      return;
    }
    const line = lineUnderPointer(host, e.target, e.clientY);
    if (!line) {
      removePlus();
      return;
    }
    hit = { host, ...line };
    plus.setAttribute("aria-label", "Comment on line " + line.number);
    plus.style.top = line.top + "px";
    if (plus.parentElement !== host) host.append(plus);
  }

  function edit() {
    if (!hit || hit.host.querySelector(".bbd-file-editor")) return;
    const { host, number, top } = hit;
    const text = sourceLineText(host, number);
    if (text === undefined) {
      removePlus();
      return;
    }
    const pane = reviewPane(host);
    const absolute = filePath(host);
    const path = field(pane?.target, "path");
    if (!pane || !absolute || typeof path !== "string") return;
    const origin = { path, absolute, number, text, workspaceId: pane.workspaceId };
    const workspaceKey = serverId + ":" + pane.workspaceId;
    const ids = openAgentIds(host, workspaceKey);
    const form = document.createElement("div");
    form.className = "bbd-file-editor";
    form.setAttribute("role", "dialog");
    const label = document.createElement("label");
    label.id = "bbd-file-label-" + fileCommentId();
    form.setAttribute("aria-labelledby", label.id);
    label.textContent = path + ":" + number;
    const input = document.createElement("textarea");
    input.setAttribute("aria-label", "File line comment");
    input.id = label.id + "-input";
    label.htmlFor = input.id;
    input.placeholder = "Leave a comment";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Recipient");
    if (ids.length !== 1)
      select.add(new Option(ids.length ? "Choose an agent" : "Open an agent tab to save a comment", ""));
    for (const id of ids) {
      const option = new Option(id, id);
      select.add(option);
      if (ids.length > 1)
        void client.paseo.agents
          .ref(id)
          .refresh()
          .then((agent) => {
            if (agent?.agent.title) option.textContent = agent.agent.title;
          })
          .catch(() => {});
    }
    const cancel = button("Cancel");
    const save = button("Save");
    const footer = document.createElement("footer");
    footer.append(cancel, save);
    form.append(label, input);
    if (ids.length !== 1) form.append(select);
    form.append(footer);
    host.append(form);
    form.style.top = Math.max(0, Math.min(top + 18, host.clientHeight - form.offsetHeight)) + "px";
    function close() {
      form.remove();
    }
    cancel.onclick = () => {
      close();
      plus.focus();
    };
    function update() {
      save.disabled = !input.value.trim() || !select.value;
    }
    input.oninput = select.onchange = update;
    function commit() {
      const agentId = select.value;
      if (save.disabled) {
        if (!agentId && ids.length > 1) select.focus();
        return;
      }
      const composer = client.composers({ agentId })[0];
      if (!composer || !openAgentIds(host, workspaceKey).includes(agentId)) {
        label.textContent = "Reopen the agent tab to save this comment.";
        return;
      }
      try {
        composer.addAttachment({
          sourceId: fileComments.id,
          item: fileComment(origin.path, origin.absolute, origin.number, input.value.trim(), origin.text)
        });
      } catch (error) {
        label.textContent = error instanceof Error ? error.message : "Could not save the comment.";
        return;
      }
      close();
      removePlus();
      feedback.show(host, origin.workspaceId, agentId, true);
    }
    save.onclick = commit;
    let enterDown = false;
    input.onblur = () => {
      enterDown = false;
    };
    form.onkeydown = (e) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        cancel.click();
      }
    };
    input.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) {
        enterDown = false;
        return;
      }
      if (e.key !== "Enter" || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) enterDown = true;
    };
    input.onkeyup = (e) => {
      if (!enterDown || e.key !== "Enter") return;
      enterDown = false;
      e.preventDefault();
      e.stopPropagation();
      if (!e.isComposing && !e.shiftKey) commit();
    };
    update();
    input.focus({ preventScroll: true });
  }
  const enterSource = (event: FocusEvent | PointerEvent) => {
    if (!(event.target instanceof Element)) return;
    const host = event.target.closest<HTMLElement>(SOURCE);
    if (!host || (event.relatedTarget instanceof Node && host.contains(event.relatedTarget))) return;
    const pane = reviewPane(host);
    if (pane?.serverId === serverId) {
      host.dataset.bbdFileSource = serverId;
      feedback.restore(host, pane.workspaceId);
    }
  };
  document.addEventListener("pointerover", enterSource, events);
  document.addEventListener("focusin", enterSource, events);
  plus.onclick = edit;
  document.addEventListener("pointermove", hover, events);
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType !== "touch" || e.target === plus) return;
      hover(e);
      if (hit && e.target instanceof Node && hit.host.contains(e.target)) {
        e.preventDefault();
        edit();
      }
    },
    events
  );
  document.addEventListener("scroll", removePlus, events);
  document.addEventListener(
    "pointerout",
    (e) => {
      if (!e.relatedTarget) removePlus();
    },
    events
  );
  return () => {
    controller.abort();
    feedback.dispose();
    style.remove();
    plus.remove();
    for (const host of document.querySelectorAll<HTMLElement>(owned)) {
      host.querySelector(".bbd-file-editor")?.remove();
      delete host.dataset.bbdFileSource;
    }
  };
}
