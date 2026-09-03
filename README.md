# Folio

Specialized design editor for posters, social posts, slides, UI/UX drafts, brand materials, and embeddable MCP websites.

Files stay on this device. No login. No community wall.

## Edit through one command path

Canvas, shortcuts, and MCP tools all call the same typed commands:

| Command | What it does |
|---|---|
| `addObject` | Add a vector object |
| `updateObject` | Patch fields by id |
| `deleteObjects` | Delete (skips locked) |
| `moveObjects` / `scaleObjects` / `rotateObjects` | Transform |
| `groupObjects` / `ungroupObjects` | Group |
| `reorderLayer` | Move a layer |
| `updateText` / `updateColor` / `updateToken` | Copy and tokens |
| `createArtboard` | New board |
| `importSite` | Fetch a public URL into a visual-draft board |
| `publish` | Write a public MCP + embed snapshot |

Every command is validated, logged, and undoable. Failures (locked objects, missing ids, fetch errors, database errors) are returned as errors — never as fake success.

## MCP

Publishing a document yields:

- `/mcp/:id` — Streamable HTTP MCP (`list_boards`, `render_board_N`, `list_commands`, `inspect_document`, `apply_command`, `import_website`)
- `/embed/:id` — iframe SVG; query params fill bound text keys

Paste the deployed HTTPS MCP URL into Gemini Spark custom apps.

## Shortcuts

- ⌘Z / ⌘⇧Z undo, redo
- ⌘D duplicate
- ⌘G / ⌘⇧G group, ungroup
- Delete / Backspace
