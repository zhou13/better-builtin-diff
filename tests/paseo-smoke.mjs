import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const cli = process.env.PASEO_CLI || "paseo";
const tmp = mkdtempSync(join(tmpdir(), "better-builtin-diff-"));
const home = join(tmp, "paseo");
const repo = join(tmp, "fixture");
const plugin = "better-builtin-diff";
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("PASEO_"))),
  HOME: tmp,
  PASEO_NODE_ENV: "development",
  PASEO_DICTATION_ENABLED: "false",
  PASEO_VOICE_MODE_ENABLED: "false",
  PASEO_WEB_UI_ENABLED: "true",
  PASEO_RELAY_ENABLED: "false",
  PASEO_LISTEN: "127.0.0.1:0",
};

function paseo(...args) {
  return execFileSync(cli, [...args, "--home", home], {
    cwd: repo,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
}

function fixture() {
  mkdirSync(repo);
  mkdirSync(home);
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({
      version: 1,
      daemon: { relay: { enabled: false }, listen: "127.0.0.1:0" },
      features: { dictation: { enabled: false }, voiceMode: { enabled: false } },
      pluginsEnabled: true,
      plugins: { [plugin]: { path: process.cwd(), source: "directory", enabled: true } },
    })
  );
  const git = (...args) => execFileSync("git", args, { cwd: repo, env });
  git("init", "-q", "-b", "main");
  const lines = Array.from({ length: 111 }, (_, i) => "const value" + (i + 1) + " = true;");
  const save = () => writeFileSync(join(repo, "sample.ts"), lines.join("\n") + "\n");
  lines[55] = "const oldName = false;";
  save();
  git("add", "sample.ts");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Fixture"
  );
  lines[55] = "const newName = true;";
  save();
}

async function openChanges(page) {
  const { listen, serverId } = JSON.parse(paseo("daemon", "status", "--json"));
  assert.match(listen, /^127\.0\.0\.1:[1-9]\d*$/);
  const { workspaceId } = JSON.parse(
    paseo("workspace", "create", "--path", repo, "--isolation", "local", "--background", "--json")
  );
  const { agentId, provider } = JSON.parse(
    paseo(
      "agent",
      "run",
      "Fixture",
      "--provider",
      "mock",
      "--workspace",
      workspaceId,
      "--no-wait",
      "--json"
    )
  );
  assert.equal(provider, "mock");
  await page.addInitScript(
    ({ listen, serverId }) => {
      const connection = { id: "direct:" + listen, type: "directTcp", endpoint: listen };
      const now = new Date().toISOString();
      localStorage.setItem(
        "@paseo:daemon-registry",
        JSON.stringify([
          {
            serverId,
            label: "localhost",
            connections: [connection],
            preferredConnectionId: connection.id,
            createdAt: now,
            updatedAt: now,
          },
        ])
      );
      localStorage.setItem("@paseo:onboarding", JSON.stringify({ completedAt: now }));
    },
    { listen, serverId }
  );
  const workspace = "http://" + listen + "/h/" + serverId + "/workspace/" + workspaceId;
  const chat = workspace + "?open=agent%3A" + agentId;
  await page.goto(chat);
  const allow = page.getByTestId("plugin-execution-approval-allow");
  const input = page.getByTestId("message-input-root").first();
  await page.addLocatorHandler(allow, () => allow.click());
  await page.addLocatorHandler(
    page.getByText("Set up worktree scripts", { exact: true }),
    () => page.keyboard.press("Escape"),
    { times: 1, noWaitAfter: true }
  );
  await allow.or(input).first().waitFor();
  const toggle = page.getByTestId("workspace-explorer-toggle").first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.getByTestId("workspace-explorer-sidebar").getByTestId("workspace-tab-changes_tree").click();
  await page.getByRole("button", { name: "Copy branch name" }).first().waitFor();
  await page
    .locator('[data-testid^="diff-tree-file-"][data-testid$="-toggle"]')
    .filter({ visible: true })
    .first()
    .click();
  return { workspace, chat };
}

async function checkDiff(page, chat) {
  const root = page.getByTestId("git-diff-canvas-root").filter({ visible: true }).first();
  const scroll = root.getByTestId("git-diff-scroll");
  await scroll.click({ position: { x: 150, y: 100 } });
  await page.keyboard.press("ControlOrMeta+f");
  const search = root.getByRole("textbox", { name: "Find in diff" });
  const count = root.getByRole("search").getByRole("status");
  const highlight = root.locator('[data-paseo-diff-find="highlight"]').first();
  async function find(text, expected = "1 of 1") {
    await search.fill(text);
    await count.getByText(expected, { exact: true }).waitFor();
    if (expected === "1 of 1") await highlight.waitFor();
  }
  await find("oldName");
  await find("value23 ", "No matches");
  await root.getByRole("button", { name: /Expand .*30 lines up/ }).click();
  await count.getByText("1 of 1").waitFor();
  await find("value89 ", "No matches");
  await scroll.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await root.getByRole("button", { name: /Expand .*30 lines down/ }).click();
  await count.getByText("1 of 1").waitFor();
  await find("newName");
  const match = await highlight.boundingBox();
  const pane = await scroll.boundingBox();
  await search.press("Escape");
  await page.mouse.move(pane.x + 12, match.y + match.height / 2);
  await page.getByRole("button", { name: "Add review comment", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Review comment" });
  const comment = "Check the renamed constant.";
  await editor.fill(comment);
  await editor.press("Enter");
  const send = page.getByRole("button", { name: "Send feedback (1)" });
  await send.waitFor();
  assert.ok(await send.evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Enter");
  // The button changes its label while the submission is still in flight.
  await page.getByTestId("app-toast").filter({ hasText: "Feedback sent to" }).waitFor();
  await page.goto(chat);
  const card = page
    .getByTestId("user-message")
    .getByRole("button", { name: /sample.ts:56 .*Check the renamed constant/ });
  await card.hover();
  await page.getByRole("tooltip").filter({ hasText: comment }).waitFor();
  await card.click();
  await page.locator(".bbd-review-line").waitFor();
}

async function checkSource(page, workspace, chat) {
  await page.goto(workspace + "?open=file%3A" + Buffer.from("sample.ts").toString("base64url"));
  const source = page.getByTestId("file-source-editor").filter({ visible: true });
  const gutter = source.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^4$/ }).last();
  await gutter.hover();
  await page.getByRole("button", { name: "Comment on line 4", exact: true }).click();
  const input = page.getByRole("textbox", { name: "File line comment" });
  await input.fill("An unchanged line");
  await input.press("Enter");
  await source.getByRole("button", { name: "Send feedback (1)" }).waitFor();
  await page.goto(chat);
  const remove = page.getByRole("button", { name: /Delete comment on sample.ts:4/ });
  await remove.click();
  await remove.waitFor({ state: "hidden" });
}

let browser;
let daemon;
try {
  fixture();
  console.log("Testing", execFileSync(cli, ["--version"], { encoding: "utf8", env }).trim());
  daemon = spawn(cli, ["daemon", "run", "--home", home], { env, cwd: repo });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Paseo did not start")), 45000);
    const listen = (line) => {
      if (line.toString().includes("Listening on")) {
        clearTimeout(timer);
        resolve();
      }
    };
    daemon.stdout.on("data", listen);
    daemon.stderr.on("data", listen);
    daemon.once("error", reject);
    daemon.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("Paseo exited with code " + code));
    });
  });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 880 }, locale: "en-US" });
  page.setDefaultTimeout(30000);
  page.on("pageerror", (error) => console.error(error.message));
  try {
    const { workspace, chat } = await openChanges(page);
    await checkDiff(page, chat);
    await checkSource(page, workspace, chat);
  } catch (error) {
    console.error(page.url(), (await page.locator("body").innerText()).slice(0, 800));
    throw error;
  }
  console.log(
    "Branch copy control, search, context expansion, diff review, line navigation and file comments passed."
  );
} finally {
  try {
    await browser?.close();
  } finally {
    if (daemon && daemon.exitCode === null) paseo("daemon", "stop");
    rmSync(tmp, { recursive: true, force: true });
  }
}
