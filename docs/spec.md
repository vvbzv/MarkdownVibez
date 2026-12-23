# MarkdownVibez v1 spec

Status: ready-for-agent

## Problem Statement

I keep my notes as Markdown files in nested folders, written with Obsidian-style syntax: wikilinks, callouts, properties, math and diagrams. I want to edit them in a browser, offline, with no desktop app and no server holding my notes. The browser editors I tried either show raw Markdown only, or have a Word-style editor that reformats untouched parts of the file when it saves. That breaks Git diffs, sync and Obsidian itself. They also don't understand Obsidian syntax, can't manage nested folders, and don't let me change the font or text size.

## Solution

A browser app that opens a **Workspace** folder from disk and edits each **Note** in **Live Preview**, like Obsidian. Text looks formatted, and Markdown symbols appear only around the cursor. **Source Mode** and **Reading Mode** are one switch away. The editor works on the Markdown text itself, so saving leaves all **Untouched Text** exactly as it was. All core Obsidian syntax renders.

The sidebar shows the nested folder tree. From it you can create, rename, move, delete and filter. You can search inside all notes, and each note shows its **Backlinks**. Text font, code font and size are app-wide settings. The app runs fully offline in desktop Chromium, as an installable app served from localhost or as one HTML file.

## User Stories

### Opening a Workspace
1. As a writer, I want to pick a folder on my disk as my Workspace, so that I can edit my existing notes in place.
2. As a writer, I want the app to remember my Workspace between sessions, so that I don't pick it again every time.
3. As a writer, I want one click to re-allow access when the browser asks again, so that reopening stays fast.
4. As a writer, I want to switch to a different Workspace, so that I can keep separate note collections.
5. As a writer using Safari or Firefox, I want a clear message that the app needs Chrome or Edge, so that I don't think it is broken.
6. As a writer with no Workspace open yet, I want an empty screen that names the one action to take, so that I know how to start.

### The sidebar
7. As a writer, I want to see every folder and subfolder at any depth, so that my structure looks the way it does on disk.
8. As a writer, I want to expand and collapse folders, so that I can focus on one area.
9. As a writer, I want folders listed before files, both in alphabetical order, so that the tree is predictable.
10. As a writer, I want hidden folders such as `.obsidian` and `.git` left out, so that the tree shows only my content.
11. As a writer, I want images and other **Attachments** shown in the tree, so that I can find and insert them.
12. As a writer, I want to filter the tree by name, so that I can find a note fast in a large Workspace.
13. As a writer, I want to create a note in any folder, so that I can write where it belongs.
14. As a writer, I want to create a folder inside any folder, so that I can organise my notes.
15. As a writer, I want to rename a note or folder, so that names stay accurate.
16. As a writer, I want to move a note or folder by dragging it onto another folder, so that reorganising is direct.
17. As a writer, I want to see how many notes link to something I'm renaming or moving, and choose whether to update those links, so that I don't break my links unknowingly.
18. As a writer, I want a confirmation before deleting, with a warning that it skips the Trash, so that I don't lose notes by accident.
19. As a writer, I want the open note highlighted in the tree, so that I know where I am.
20. As a writer, I want the tree to pick up files I add or remove outside the app when I refresh it, so that it matches the disk.
21. As a keyboard user, I want to move through the tree with the arrow keys and open notes with Enter, so that I don't need a mouse.

### Editing
22. As a writer, I want headings, bold, italic, strikethrough, `==highlights==`, inline code and links shown formatted, with their symbols visible only where my cursor is, so that writing feels like Obsidian.
23. As a writer, I want bullet, numbered and nested lists, and Enter to continue them, so that list writing is quick.
24. As a writer, I want clickable task checkboxes that change only `[ ]` or `[x]`, so that I can tick off work.
25. As a writer, I want tables I can edit cell by cell, with Tab to move between cells and a menu to add or remove rows and columns, so that I never hand-edit pipes.
26. As a writer, I want fenced code blocks highlighted by language, so that code is readable.
27. As a writer, I want a Copy button on every code block, so that I can copy the code in one click.
28. As a writer, I want block quotes and Obsidian callouts (`> [!note]`, `> [!warning]-` and the other types), each styled by type, so that my callouts look as intended.
29. As a writer, I want inline `$...$` and block `$$...$$` math rendered, so that formulas are readable.
30. As a writer, I want ` ```mermaid ` blocks drawn as diagrams, so that I can see what I wrote.
31. As a writer, I want footnote references and definitions recognised and styled, so that I can cite sources.
32. As a writer, I want `%%comments%%` hidden in Reading Mode and dimmed while editing, so that private notes stay out of the way.
33. As a writer, I want YAML front matter shown as a Properties block, so that metadata is readable.
34. As a writer, I want `#tags` styled as tags, so that I can spot them.
35. As a writer, I want horizontal rules drawn as lines, so that sections separate visually.
36. As a writer, I want `[[wikilinks]]`, including `[[note|label]]` and `[[note#heading]]`, shown as links with autocomplete while typing `[[`, so that linking notes is fast.
37. As a writer, I want to click a Wikilink to open that note, so that I can move between notes.
38. As a writer, I want to choose whether to create a note when I click a link to one that doesn't exist, so that I don't create files by accident.
39. As a writer, I want links to missing notes styled differently, so that I can see broken links.
40. As a writer, I want `![[image.png]]`, `![[image.png|300]]` and `![](path)` images shown from my Workspace, so that I can see my pictures inline.
41. As a writer, I want `![[Other note]]` to show that note's content in place, so that embeds work as in Obsidian.
42. As a writer, I want raw HTML shown as safe formatting when my cursor is elsewhere, with scripts never running, so that HTML notes look right and stay safe.
43. As a writer, I want to paste or drop an image and have it saved to an `attachments` folder at the top of the Workspace, with an Embed inserted, so that adding pictures is one step.
44. As a writer, I want undo and redo, so that I can recover from mistakes.
45. As a writer, I want find and replace inside the note, so that I can fix repeated text.
46. As a writer, I want a small toolbar for headings, bold, italic, lists, tasks, links, code, tables, callouts and the mode switch, so that I don't need to memorise syntax.
47. As a writer, I want the usual keyboard shortcuts (Cmd/Ctrl+B, I, K, Z, Shift+Z, F), so that I can format without the toolbar.

### Modes
48. As a writer, I want Live Preview, Source Mode and Reading Mode on one switch, so that I can pick how I see the note.
49. As a writer, I want Source Mode to show the plain Markdown with syntax colouring, so that I can fix tricky markup.
50. As a writer, I want Reading Mode to show the note fully formatted with no cursor, while links and task checkboxes still work, so that I can read without editing by accident.
51. As a writer, I want the app to remember my last mode, so that it opens the way I like.

### Saving
52. As a writer, I want my edits saved automatically shortly after I stop typing, so that I never lose work.
53. As a writer, I want saving to change only the text I edited, with line endings, byte order mark, spacing and list markers left alone everywhere else, so that diffs, sync and Obsidian stay clean.
54. As a writer, I want a note I only opened and read never written to disk, so that file dates and sync are untouched.
55. As a writer, I want to be asked before overwriting a note another app changed since I opened it, with options to keep mine or load theirs, so that I don't lose either version unknowingly.
56. As a writer, I want a quiet indicator showing saved, saving or save failed, so that I know where my work stands.
57. As a writer, I want a clear message naming the note when a save fails, such as when the file was deleted, with the option to save it again, so that nothing is lost silently.
58. As a writer, I want pending changes saved before I switch notes or close the tab, so that switching is safe.

### Finding things
59. As a writer, I want to search inside every note in the Workspace and see matching lines, so that I can find what I wrote.
60. As a writer, I want to click a search result to open the note at that line, so that I land on the match.
61. As a writer, I want the open note's Backlinks listed with the linking line, so that I can see what references it.
62. As a writer, I want Backlinks to update after I save a change that adds or removes a link, so that the list stays true.

### Appearance
63. As a writer, I want to choose the font for my note text, so that reading is comfortable.
64. As a writer, I want to choose a separate font for code, so that code stays monospaced and readable.
65. As a writer, I want to change the text size, with headings scaling with it, so that notes are easy on my eyes.
66. As a writer, I want to type the name of any font installed on my computer, so that I can use my favourite font offline.
67. As a writer, I want my font choices remembered and never written into my files, so that my notes stay clean.
68. As a writer, I want light and dark themes that follow my system, with a manual switch, so that it suits the room I'm in.
69. As a writer, I want a calm interface where the note is the main thing on screen, so that I can focus.
70. As a writer on a narrow window, I want the sidebar to collapse into a menu, so that the note keeps its space.

### Offline and install
71. As a writer, I want to install the app from localhost and open it from its own icon with no network, so that it works anywhere.
72. As a writer, I want a single HTML file version I can double-click, so that I can run it without any server.
73. As a writer, I want my notes never sent to any server, so that they stay private.

## Implementation Decisions

- **Editor engine** (ADR 0001): CodeMirror 6 with the Live Preview, table, image, wikilink, read-only and edit-helper extensions from `@atomic-editor/editor`, composed directly with no React. The editor document is the note text. The app never rebuilds Markdown from a document tree.
- **Modules:**
  - **Workspace core** is the only module that touches the file system. It takes a directory handle and owns the note tree, reading and saving notes, create, rename, move, delete, attachments, link resolution, Backlinks, search and link rewriting on rename or move. It depends on a narrow directory-handle interface that the real File System Access API satisfies, so tests can pass an in-memory fake.
  - **Markdown syntax** contains Lezer Markdown extensions for the Obsidian syntax the base parser lacks: callouts, inline and block math, `%%` comments, tags, footnotes, front matter and `![[...]]` Embeds. It also contains the CodeMirror decorations that render them: callout styling, KaTeX math, Mermaid loaded only when needed, the Properties block, tag and comment styling, footnote styling, Embeds, sanitised raw HTML and the code block Copy button. Its host callbacks resolve images, read embedded notes and open links. It never touches the file system directly.
  - **App shell** contains the layout, sidebar tree, toolbar, mode switch, search and Backlinks panels, settings, theme, autosave timing, conflict dialog, remembering the Workspace handle in IndexedDB, the service worker, the manifest and both build outputs.
- **Note format fidelity:** reading a note records whether it has a byte order mark and whether its line ending is LF or CRLF. The editor sees the text with LF. Saving restores the byte order mark and the original line ending. If the note is never edited, it is never written.
- **Conflict detection:** a save carries the text last read from or written to disk. Before writing, the Workspace core reads the file. If the disk text differs, the save returns a conflict with the disk text and writes nothing.
- **Link resolution follows Obsidian:** match by note name without `.md`, ignoring case. When several notes match, prefer the same folder, then the shortest path. A target containing a path matches by path. `#heading` and `|label` are ignored when resolving. Attachments resolve by file name the same way.
- **Rename and move:** the app first asks which notes would change, then performs the move, updating link text only when the user agrees. A rewrite keeps the link's form, including any label and heading.
- **Backlinks and search:** an in-memory index built when the Workspace opens and updated on every save, create, rename, move and delete. Search is case-insensitive substring matching per line, returning the note path, line number and line text.
- **Reading Mode:** the same editor, switched read-only, with the same decorations. There is no second Markdown renderer.
- **Raw HTML:** sanitised with DOMPurify and rendered as a widget when the cursor is outside it. It never runs scripts.
- **Settings:** the text font, code font, size, mode and theme live in localStorage. They are applied as CSS custom properties and never written to notes.
- **Offline:** a service worker caches the app's own files on first load. All fonts are system or locally installed fonts, with no web fonts. Mermaid is a lazily loaded chunk in the PWA build and inlined in the single-file build.
- **Browsers:** desktop Chromium only. Without `showDirectoryPicker`, the app shows a message instead of the editor.
- **Visual design:** the Hallmark app-screen route, using the Refract theme's palette and surfaces on a system font stack, with light and dark parity.

## Testing Decisions

- Good tests check behaviour through a module's public interface: the files on the fake disk, returned results and parsed syntax nodes. They never check internal state or private helpers.
- **Seam 1, Workspace core**, tested against an in-memory fake directory. Byte-exact saving covers BOM, CRLF, mixed endings and untouched notes never being written. Tests also cover conflict detection, the tree order and hidden folders, create, rename, move and delete, Obsidian link resolution including ambiguous names, Backlinks, search, link rewriting on rename and move with labels and headings kept, and attachment saving with name collisions. Bug fixes get parametrised tables covering the whole input class.
- **Seam 2, Markdown syntax**, tested by parsing text with the extended Lezer parser and checking node names and ranges. Tests cover each syntax and its near misses, such as `$20-$30` not being math, `%%` inside code, and `#` in a heading or URL not being a tag.
- The editor, Live Preview rendering, modes, sidebar interactions, theme and offline install are checked in a real Chromium browser against a sample Workspace, along with Hallmark's sloplint.
- There is no prior art yet. These are the first tests in the project, using Vitest.

## Out of Scope

- Graph view, tag browser, tabs and split panes.
- Canvas, Bases, Dataview and community plugins.
- Safari, Firefox and mobile browsers.
- Syncing, accounts and any server-side storage.
- Moving deleted files to the operating system's Trash.
- Updating links when files are renamed outside the app.
- Exporting to HTML or PDF.

## Further Notes

- Atomic's table editor rewrites the whole table it edits, using its own spacing and a `---` delimiter row. Column alignment markers in an edited table can be lost. Other text stays untouched. Fixing this means replacing Atomic's table serialiser.
- Atomic Editor is about eight months old. The Obsidian syntax lives in our own extensions so the library can be replaced.
