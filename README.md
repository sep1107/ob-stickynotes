# Sticky Notes for Mac

Floating sticky notes for Obsidian desktop. Open a Markdown file as a pinned window, or create a new note in a folder you choose. Edits save directly to the vault file.

This personal edition builds on [Simple Sticky Notes 1.0.7 by rephila](https://github.com/rephila/simple-sticky-notes/tree/1.0.7). The macOS changes include background-only transparency, transparent windows when restoring the workspace, and hiding the LiveSync overlay inside sticky windows. In **Colors**, 0% is opaque and moving right increases transparency up to 70%.

## Dashboard quota

On macOS, the title bar can show DeepSeek balance and Codex S, Codex C, and Cursor usage from a compatible remote e-ink dashboard Widget JSON endpoint. Store the HTTPS Widget URL in `~/Library/Application Support/ob-stickynotes-widget-url` with permissions `0600`. The URL is a private access credential. When Cockpit Tools is running with one saved Antigravity account, two rows below Codex show Gemini and third-party model group remaining quota in the 5H and 7D windows. The plugin polls once per minute while a sticky is open and keeps the display in memory.

## Build and install

Requires Node.js 20 or newer for building and Obsidian desktop 1.13.0 or newer. The background-only transparency feature is for macOS.

```sh
npm ci
npm run build
```

1. Copy `main.js`, `manifest.json`, and `styles.css` to `<vault>/.obsidian/plugins/ob-stickynotes/`.
2. Restart Obsidian and enable **Sticky Notes for Mac** in Community plugins. Disable Simple Sticky Notes if it is enabled to avoid duplicate commands.
3. In the plugin settings, choose a folder for new notes. To open an existing file, use **Open as sticky note** from its context menu.

The two editions use separate plugin IDs. Markdown notes remain in their existing vault folders.

## License

[AGPL-3.0-only](LICENSE). Upstream authorship and license are retained. This edition was modified on 2026-12-04.
