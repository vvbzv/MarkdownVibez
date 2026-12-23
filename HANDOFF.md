# MarkdownVibez handoff

Updated 2026-12-23.

## What this is

A Markdown editor that runs in the browser and works offline. It edits a folder of notes on disk in place, or notes kept inside the browser where folders can't be opened, with an Obsidian-style editing experience. No backend, and no data leaves the machine.

- Repo: https://github.com/vvbzv/MarkdownVibez (public, branch `main`, MIT license)
- Website: https://md.vvbz.dev, static files on Cloudflare Workers, set up in `cloudflare.config.ts`. A push to GitHub doesn't update it: run `npm run deploy`. `public/_headers` stops Cloudflare from adding its analytics script, which would break the "no tracking" promise.
- Download for users: https://github.com/vvbzv/MarkdownVibez/blob/main/MarkdownVibez.html, then **Download raw file**
- Spec, with 73 user stories: `docs/spec.md`. It was written before Browser Notes and page width, so it doesn't cover them.
- Terms: `GLOSSARY.md`. Use Note, Workspace, Browser Notes, Live Preview, Source Mode, Reading Mode, Wikilink, Embed, Backlink, Attachment.
- Editor choice and reasons: `docs/adr/0001-codemirror-with-atomic-editor-pieces.md`
- `SimplyMarkdownEditor/` is the original app, cloned for reference only. It is on the user's Mac but not in the repo, and nothing imports from it.

## Run it

| Command | Does |
|---|---|
| `npm run dev` | Dev server with live reload |
| `npm run check` | Type check |
| `npm test` | Unit tests (Vitest) |
| `npm run build` | Type check, then build the installable app into `dist/` and the single HTML file into `dist-single/`, copied to `MarkdownVibez.html`. Also refreshes `THIRD_PARTY_LICENSES.md` |
| `npm start` | Serves `dist/` at http://localhost:4173 |
| `npm run deploy` | Builds, then publishes `dist/` to https://md.vvbz.dev. Needs the `cf` CLI, signed in |

- The installable app needs `http://localhost` or HTTPS, so the browser can remember the folder and the app works offline after one visit.
- The single HTML file, `MarkdownVibez.html`, is committed so it can be downloaded from GitHub without building. Run `npm run build` before committing app changes, and commit it too. Each new version adds up to about 6 MB to the repo's history.
- It opens by double-click. It asks for a disk folder on every launch and can't be installed. It does reopen Browser Notes by itself.

## How it is built

- **Editor:** CodeMirror 6, using Atomic Editor's Live Preview, table and wikilink extensions without its React wrapper. `vite.config.ts` replaces React imports with an empty module. The Markdown text is the document, so saving writes only what the user changed.
- **`src/core/`:** Workspace logic with no DOM: reading folders, saving, rename and move with link updates, search and backlinks. `transfer.ts` does import and .zip export. Tested through a fake folder.
- **`src/markdown/`:** Obsidian syntax for the editor: callouts, math (KaTeX), Mermaid, tags, `%%comments%%`, footnotes, the properties block, embeds and the code-block Copy button. Tested by parsing Markdown.
- **`src/app/`:** Interface: the shell, file tree, dialogs, settings (fonts, text size, page width, theme), saving the folder handle in IndexedDB, folder access in `fsa.ts`, Browser Notes in `browser-folder.ts`, and the import/export window in `transfer-dialog.ts`.
- **Browser Notes storage:** keep it on IndexedDB. The browser's private file system (OPFS) failed in some browsers with `InvalidStateError`.
- **Offline:** `public/sw.js`. At build time, `precachePlugin` in `vite.config.ts` writes every built file into its cache list and sets a new cache name.
- **Design:** the "Refract" Hallmark theme. Tokens are in `src/styles/tokens.css`. `sloplint` reports 0 failures.

## State

- Version 1 is done and in use. No known bugs are open.
- Type check passes, and 118 tests pass.
- In Chrome, I tested the core syntax, saving with Windows line endings, rename with link updates, search, backlinks, offline reload, and the single file opening from disk.
- In Chrome, using the single file with folder access and OPFS made to fail, I also tested Browser Notes: folder import, edit, reload, delete and .zip export.
- File import, drag and drop, name conflicts and switching workspace were tested in Chrome before Browser Notes moved to IndexedDB, and not again since.
- Page width (Narrow, Normal, Wide, Full window) was tested in Chrome at 1920 and 1100 pixels wide.
- `src/app/browser-folder.ts` has no automated test, because Node has no IndexedDB. Test changes to it in a real browser, or ask the user about adding `fake-indexeddb`.
- Not tested:
  - the real "choose folder" window
  - pasting an image
  - custom font names in the Settings window
  - window widths below 60rem

## Known limits

- **Tables:** editing a table cell rewrites that one table, which can drop column alignment such as `:---:`.
- **Inline HTML** shows as text. HTML blocks render through DOMPurify.
- **Single file:** shows one harmless console error for the missing manifest icon.
- **No Trash:** deleting is permanent, because browsers can't use the system Trash. The app always asks first.
- **Safari and Firefox:** the app only shows "Use Chrome or Edge", even though Browser Notes might work there.
- **Large folders:** every Note is read before the sidebar appears, so opening one can take a while.
- **Browser Notes:** clearing the browser's site data deletes them. They don't sync with files on disk, and localhost and the single file may keep separate copies.
- **Import** skips hidden files such as `.obsidian/`, never overwrites, and doesn't read .zip files: unzip an export first.
