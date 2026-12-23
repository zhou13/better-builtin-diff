# Better Built-in Diff

Search added, deleted, and unchanged lines directly in Paseo’s built-in **Changes** panel. Expand surrounding code and jump back to individual review comments from the chat.

![The Changes panel with a search match on a deleted line and buttons to expand the surrounding code](assets/changes.png)

## Install

Install from GitHub on the Paseo host. The plugin runs on desktop and web and requires Git and npm on the host.

```sh
paseo plugin add git:zhou13/better-builtin-diff
```

## Use

- Click the copy icon beside the current branch in Changes to copy its full name.
- Click inside Changes and press **Cmd+F** (macOS) or **Ctrl+F** (Windows/Linux). Type to highlight a match. **Enter** and **Shift+Enter** move between matches. **Escape** closes the search.
- Click **↓** on a `@@` header to show up to 30 hidden lines immediately after the preceding hunk, or **↑** to show the lines immediately before the following hunk. Use **↓** on the last hunk’s final context line to expand toward the end of the file. Newly revealed lines retain syntax highlighting and become searchable.
- Add line comments using the **+** in the Changes gutter. Each comment gets a card in the composer and in the sent message. Hover or focus a card to read the full comment. Click it to open the file and highlight the original line. Before sending, use **×** on a card to delete that comment from both the composer and Changes.
- In the Changes file tree, moved files show the old and new directories beneath the filename, for example `src/api/ → lib/api/`. Renames show both full paths. Click either path to open the same diff.
- While writing a line comment, press **Shift+Enter** for a new line. Press **Enter** to save the comment, then **Enter** again to send all saved comments together. If several agent tabs are eligible, choose the recipient in Paseo’s picker.
- In an ordinary file’s **Source** view, hover beside a line number and click **+**, or tap the left gutter on a touchscreen. Enter adds your comment, the line number, and the displayed source to an open agent’s chat draft. Shift+Enter inserts a newline. Choose the agent if several tabs are open. A second Enter sends that agent’s saved file comments. To send them together with diff comments or a prompt, use the chat composer. Click a file comment card to return to its source line.

Line comments support the Changes and Source views on Paseo 0.22.3 and 0.22.4, including the compact attachment tray. See the [plugin overview](OVERVIEW.md) for supported comparisons and limits.
