# Better Built-in Diff

Search added, deleted, and unchanged lines directly in Paseo’s built-in **Changes** panel. Click a hunk header to reveal more context in the same diff.

![The Changes panel with a search match on a deleted line and buttons to expand the surrounding code](assets/changes.png)

## Install

Use Paseo 0.18.2 on desktop or web, with Git and npm available to the daemon. Install from GitHub on the Paseo host:

```sh
paseo plugin add git:zhou13/better-builtin-diff
```

## Use

- Click inside Changes and press **Cmd+F** (macOS) or **Ctrl+F** (Windows/Linux). Type to highlight a match. **Enter** and **Shift+Enter** move between matches. **Escape** closes the search.
- Click **↑** or **↓** on a hunk header to expand up to 30 unchanged lines. Newly revealed lines retain syntax highlighting and become searchable.

The plugin relies on the built-in viewer layout used by Paseo 0.18.2. See the [plugin overview](OVERVIEW.md) for supported comparisons and limits.
