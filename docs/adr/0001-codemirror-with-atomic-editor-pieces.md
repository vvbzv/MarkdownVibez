# Edit Markdown text directly with CodeMirror 6 and Atomic Editor

Saving must leave text the user did not edit exactly as it was. We therefore use CodeMirror 6, where the Markdown text itself is the document, plus the Live Preview, table and wikilink extensions from `@atomic-editor/editor`, without its React wrapper.

## Considered options

- **Milkdown, TipTap, TOAST UI, MDXEditor**: rebuild Markdown from a document tree, so edits can reformat other text. Milkdown Crepe was also about five times larger (1,029 KB against 205 KB compressed).
- **CodeMirror 6 alone**: 13 KB smaller, but we would have to build Live Preview and table editing ourselves.

## Consequences

Atomic Editor is a young project. We build callouts, math, Mermaid, footnotes, properties and embeds as our own CodeMirror extensions, so replacing Atomic would not affect them.
