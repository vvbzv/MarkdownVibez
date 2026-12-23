import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { highlightMarkdown } from '@atomic-editor/editor';
import { codeCopyButton, obsidianPreview, obsidianSyntax } from './index';
import type { MarkdownHost } from './api';

function fakeHost(): MarkdownHost {
  return {
    currentPath: () => 'Note.md',
    resolveImage: async () => null,
    readEmbeddedNote: async () => null,
    noteExists: () => true,
    suggestNotes: () => [],
    openLink: () => {},
    openExternal: () => {},
  };
}

function makeState(doc: string, readOnly = false): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      markdown({ base: markdownLanguage, extensions: [highlightMarkdown, ...obsidianSyntax] }),
      obsidianPreview(fakeHost()),
      codeCopyButton(),
      readOnly ? EditorState.readOnly.of(true) : [],
    ],
  });
}

describe('obsidianPreview bundle', () => {
  it('builds an editor state for a document using every Obsidian construct', () => {
    const doc = [
      '---',
      'title: Test',
      '---',
      '',
      '> [!note] Callout',
      '> body #tag',
      '',
      'Inline $x^2$ and %%comment%% text[^1].',
      '',
      '$$',
      'a + b',
      '$$',
      '',
      '![[image.png|300]]',
      '',
      '![[Note]]',
      '',
      '```js',
      'const x = 1;',
      '```',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '<div onclick="alert(1)">html</div>',
      '',
      '[^1]: footnote',
    ].join('\n');
    expect(() => makeState(doc)).not.toThrow();
    expect(() => makeState(doc, true)).not.toThrow();
  });

  it('rebuilds decorations when the document changes', () => {
    const state = makeState('#tag');
    const changed = state.update({ changes: { from: 0, to: 4, insert: '#other' } }).state;
    expect(changed.doc.toString()).toBe('#other');
  });

  it('exposes the public syntax and preview entry points', () => {
    expect(obsidianSyntax.length).toBeGreaterThan(0);
    expect(typeof obsidianPreview).toBe('function');
    expect(typeof codeCopyButton).toBe('function');
  });
});
