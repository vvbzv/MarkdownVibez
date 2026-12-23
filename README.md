# MarkdownVibez

A Markdown editor that runs in your browser. It works offline, needs no install or account, and supports Obsidian-style notes.

**Use it now: https://md.vvbz.dev**

![A note in Reading mode, with nested folders on the left and backlinks on the right](docs/screenshot.png)

## Start

1. Open https://md.vvbz.dev in desktop Chrome or Edge. It works offline after the first visit, and you can install it from the address bar.
2. Choose where your notes live:
   - **Open folder** edits a folder on your computer.
   - **Use browser notes** keeps notes inside the browser. Use it if your company blocks opening folders.

**Prefer a file?** Open [`MarkdownVibez.html`](MarkdownVibez.html) on GitHub, click **Download raw file**, then open the downloaded file in Chrome or Edge.

> [!WARNING]
> Clearing the browser's site data deletes browser notes. Click the folder icon at the top right, then **Export .zip**, to back them up.

## Features

- **Three modes:** Live Preview, Source and Reading.
- **Nested folders:** create, rename, move, delete and filter files in the sidebar.
- **Obsidian-style syntax:** `[[wikilinks]]`, `![[embeds]]`, callouts, tags, `==highlights==`, `%%comments%%`, footnotes and properties.
- **Tables, code, math and diagrams:** editable tables, code blocks with a Copy button, KaTeX and Mermaid.
- **Links that stay correct:** renaming or moving a note can update the links to it.
- **Search and backlinks** across all notes.
- **Your formatting stays:** saving leaves the text you didn't edit exactly as it was.
- **Your look:** fonts, text size, page width, and light or dark theme.

Your notes stay on your computer: the website only delivers the app, and the app never uploads notes or tracks you. Images and links in a note that point to the web still load from the web.

## Good to know

- Safari, Firefox and phones aren't supported.
- Deleting a note is permanent and skips the Trash.
- Editing a table cell rewrites that table, which can drop column alignment such as `:---:`.
- Browser notes don't sync with files on disk. The website and the downloaded file keep separate notes, so move them with **Export .zip** and **Import folder**.
- Import never overwrites a note. It skips hidden files and can't read a `.zip`, so unzip an export first.
- A disk folder has to be picked again each time you open the single file. The website remembers it.

## Run it from source

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/vvbzv/MarkdownVibez.git
cd MarkdownVibez
npm install
npm run build
npm start
```

Then open http://localhost:4173. This version can be installed from the browser's address bar and opens offline after the first visit.

| Command | Does |
|---|---|
| `npm run dev` | Starts a server that reloads as you edit |
| `npm test` | Runs the tests |
| `npm run build` | Checks types, then builds the local app and `MarkdownVibez.html` |

[HANDOFF.md](HANDOFF.md) explains how the code is organised, and [GLOSSARY.md](GLOSSARY.md) defines the terms it uses.

## License

[MIT](LICENSE). The app includes other open-source libraries, whose licenses are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). The editor is built on [CodeMirror](https://codemirror.net) and [Atomic Editor](https://www.npmjs.com/package/@atomic-editor/editor).
