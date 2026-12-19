# Sticky Notes for Mac

Floating sticky notes for Obsidian desktop. Open a Markdown file as a pinned window, or create a new note in a folder you choose. Edits save directly to the vault file.

With **Restore open sticky notes** enabled, leave the sticky windows open when you quit Obsidian. They reopen with their saved position, size, colors and transparency. Closing a sticky yourself removes it from the list, even if it is the last one.

This personal edition builds on [Simple Sticky Notes 1.0.7 by rephila](https://github.com/rephila/simple-sticky-notes/tree/1.0.7). The macOS changes include background-only transparency, transparent windows when restoring the workspace, and hiding the LiveSync overlay inside sticky windows. In **Colors**, 0% is opaque and moving right increases transparency up to 100%.

## Dashboard quota

On macOS, the title bar reads DeepSeek balance, Grok Build/Web available and total accounts (Grok2API pool), and remaining quota for Codex S, Codex C, Antigravity Gemini and Antigravity third-party models through a compatible remote e-ink dashboard Widget JSON endpoint. Store the HTTPS Widget URL in `~/Library/Application Support/ob-stickynotes-widget-url` with permissions `0600`. The URL is private. By default (**Dashboard quota display → First open sticky note**), only the first open sticky note shows the quota header while additional sticky notes open as plain sticky notes; you can also target a **Specific note** (from plugin settings, a note's context menu, or the command palette), show it on **All sticky notes**, or set it to **Hidden**. The plugin polls at the interval advertised by the Widget (15 minutes by default) while a quota sticky is open, including when the main workspace is in the background, and refreshes on wake. It keeps the display in memory.

All 5H and 7D percentages show **remaining quota**. Codex displays the Widget’s `remaining` value directly for each window. Older Widgets stored the same value in `used`, which the plugin reads only when `remaining` is absent. Antigravity displays `100 − used`.

Green means at least 80% remains, amber 40% to below 80%, orange 10% to below 40%, and red below 10%. Missing or invalid readings appear as an uncolored dash. Each percentage is bold, with the reset time underneath when available. The DeepSeek balance is bold and uses the standard text color.

On macOS, click the book icon to enter read-only click-through and the pencil to resume editing. The sticky stays above other windows and clicks outside the pencil pass to the window beneath it. You can also run **Sticky Notes for Mac: Exit read-only click-through** from Obsidian's command palette. Click-through is only active for the current session.

## Build and install

Requires Node.js 20 or newer for building and Obsidian desktop 1.13.0 or newer. The background-only transparency feature is for macOS.

```sh
npm ci
npm run build
```

1. Copy `main.js`, `manifest.json`, and `styles.css` to `<vault>/.obsidian/plugins/ob-stickynotes/`.
2. Restart Obsidian and enable **Sticky Notes for Mac** in Community plugins. Disable Simple Sticky Notes if it is enabled to avoid duplicate commands.
3. In the plugin settings, choose a folder for new notes. Clicking **New sticky note** in the ribbon or running **Create note** creates a new note named after the local date (`YYYY-MM-DD.md`, followed by `YYYY-MM-DD 2.md`, `YYYY-MM-DD 3.md` on the same day) even when another sticky or note is active. To open an existing file, use **Open as sticky note** from its context menu.

The two editions use separate plugin IDs. Markdown notes remain in their existing vault folders.

## License

[AGPL-3.0-only](LICENSE). Upstream authorship and license are retained. This edition was modified on 2026-12-04.
