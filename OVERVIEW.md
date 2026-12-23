# Better Built-in Diff

Search a diff, expand surrounding code, and return to individual review comments in Paseo’s built-in Changes panel on desktop and web. The daemon host needs Git and npm.

Click the copy icon beside the current branch in Changes to copy its full name to the clipboard. A checkmark confirms the copy.

When Git reports a move, the Changes file tree shows the old and new directories beneath the filename. If the filename also changed, the row shows both full paths. The arrow points to the destination, and `./` identifies the repository root. Clicking either path opens the file’s diff.

Each `@@` header controls the hidden lines immediately above it. Click **↑** or the adjacent header to reveal up to 30 lines immediately before the hunk. Between two hunks, click **↓** on the same header to reveal lines immediately after the preceding hunk. Both arrows disappear when the gap closes. At the end of the diff, click **↓** on the final context line to reveal more of the file. The plugin checks the end of the file when you request following context.

Click inside the diff and press Cmd+F on macOS or Ctrl+F on Windows and Linux. You can also open the diff and choose **Find in Changes** in the Command Center. Type literal text to jump to the first match. Enter and Shift+Enter move forward and backward. Escape closes the search.

Search includes added, deleted, and visible context lines in the loaded comparison, including collapsed files and newly expanded context. It ignores case, wraps at either end, and navigates the first 10,000 occurrences. The active occurrence is highlighted directly over the code.

Expansion supports unified and split working diffs, including the Uncommitted, All, and branch comparisons. The plugin reads the corresponding Git and workspace versions on the Paseo host when you click. It verifies that the requested lines agree on both sides and shows the line numbers that were revealed. Expansion supports regular text files up to 16 MiB per version. Expanded ranges survive a checkout refresh when the patch and both file versions still match. Closing the viewer resets them.

Expanded code uses Paseo’s syntax highlighter and the current theme. For files larger than 768 KiB, coloring uses a window of surrounding source. A multiline construct that starts before that window can lose its color.

The composer and sent messages show one card per line comment. Each card shows the file, line number, and a one-line preview of the comment. Hover or keyboard-focus it for the full text. Click to open Changes and highlight the original line on its side of the diff. Each draft card has a **×** button that deletes its comment from the composer and the diff. If the original code is no longer visible in that comparison, the card still shows the comment.

In a line comment, Shift+Enter inserts a new line. Enter saves the comment and focuses **Send feedback** when sending is available. Press Enter again to send all saved comments together. If multiple agent tabs can receive the review, Paseo opens its recipient picker.

Ordinary text files also support line comments in the built-in Source view. Hover or tap the left gutter to comment on any line, including lines outside a Git diff. The plugin attaches the displayed source line, path, line number, and comment to the selected agent’s composer. Shift+Enter inserts a newline. Enter saves the comment, and a second Enter sends that agent’s saved file comments as one message. The chat composer can include file comments, diff comments, and other attachments in the same message. File comment cards open the recorded line number in Source.

The plugin reads native review attachments and recognizes the review text Paseo includes in provider history. It saves sent comment text, locations, and target lines in this browser profile so cards survive reloads when a provider returns only the prompt. Clearing site data removes this fallback. Older messages can show cards when their history contains the review.

In chat, consecutive Claude task notifications share one visible label. Each task keeps its native status icon and available details, with standalone timestamps aligned beside the titles.

The desktop and browser plugin uses Paseo’s built-in renderer and checkout cache. Line comments work with the compact attachment tray in Paseo 0.22.3 and 0.22.4. Changes to the renderer or tray can require a plugin update.
