import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { readOnlyFacet } from '@atomic-editor/editor';
import { StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import type { MarkdownHost } from './api';
import { CALLOUT_MARKER_RE } from './callout';
import { calloutGroup, calloutTitle } from './callouts';
import { activeLines, rangeIsActive } from './reveal';
import {
  CalloutHeaderWidget,
  EmbedWidget,
  FootnoteRefWidget,
  HtmlBlockWidget,
  MathWidget,
  MermaidWidget,
  PropertiesWidget,
} from './widgets';

export const setFocused = StateEffect.define<boolean>();

/** Extract a fenced code block's info string and body. */
export function fencedCodeInfo(state: EditorState, node: SyntaxNode): { lang: string; code: string } {
  const doc = state.doc;
  const firstLine = doc.lineAt(node.from);
  const info = node.getChild('CodeInfo');
  const lang = info ? doc.sliceString(info.from, info.to) : '';
  const lastLineNum = doc.lineAt(Math.max(node.from, node.to - 1)).number;
  const lastText = doc.line(lastLineNum).text;
  const hasClosing = /^\s*(?:`{3,}|~{3,})\s*$/.test(lastText);
  const endLineNum = hasClosing ? lastLineNum - 1 : lastLineNum;
  const codeLines: string[] = [];
  for (let n = firstLine.number + 1; n <= endLineNum; n++) codeLines.push(doc.line(n).text);
  return { lang, code: codeLines.join('\n') };
}

/** Whether a `FencedCode` block is a mermaid diagram. */
export function isMermaidFence(state: EditorState, node: SyntaxNode): boolean {
  return fencedCodeInfo(state, node).lang.split(/\s+/)[0].toLowerCase() === 'mermaid';
}

function buildPreview(
  state: EditorState,
  focused: boolean,
  host: MarkdownHost,
): DecorationSet {
  const doc = state.doc;
  const ranges: Range<Decoration>[] = [];
  const readOnly = state.facet(readOnlyFacet);
  const lines = activeLines(state, focused);
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state);
  const replacedLines = new Set<number>();

  const pushLineClass = (from: number, to: number, className: string) => {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(Math.max(from, to - 1)).number;
    for (let n = first; n <= last; n++) {
      if (replacedLines.has(n)) continue;
      ranges.push(Decoration.line({ class: className }).range(doc.line(n).from));
    }
  };

  const replaceBlock = (from: number, to: number, widget?: WidgetType) => {
    const first = doc.lineAt(from);
    const last = doc.lineAt(Math.max(from, to - 1));
    const spec = widget ? { block: true, widget } : { block: true };
    ranges.push(Decoration.replace(spec).range(first.from, last.to));
    for (let n = first.number; n <= last.number; n++) replacedLines.add(n);
  };

  const hideSpan = (from: number, to: number) => {
    const firstLine = doc.lineAt(from);
    const lastLine = doc.lineAt(Math.max(from, to - 1));
    if (
      firstLine.number === lastLine.number &&
      firstLine.text.slice(0, from - firstLine.from).trim() === '' &&
      firstLine.text.slice(to - firstLine.from).trim() === ''
    ) {
      replaceBlock(from, to);
      return;
    }
    let cursor = from;
    while (cursor < to) {
      const line = doc.lineAt(cursor);
      const segEnd = Math.min(to, line.to);
      if (segEnd > cursor) ranges.push(Decoration.replace({}).range(cursor, segEnd));
      cursor = line.to + 1;
    }
  };

  tree.iterate({
    enter: (node: import('@lezer/common').SyntaxNodeRef) => {
      if (replacedLines.has(doc.lineAt(node.from).number)) return false;

      switch (node.name) {
        case 'Frontmatter': {
          if (!rangeIsActive(state, lines, node.from, node.to)) {
            const raw = doc.sliceString(node.from, node.to);
            const body = raw.replace(/^---\r?\n/, '').replace(/\r?\n---\s*$/, '');
            replaceBlock(node.from, node.to, new PropertiesWidget(body));
          } else {
            pushLineClass(node.from, node.to, 'cm-mv-frontmatter');
          }
          return false;
        }

        case 'Callout': {
          const firstLine = doc.lineAt(node.from);
          const gt = firstLine.text.indexOf('>');
          let type = '';
          if (gt >= 0) {
            const size = firstLine.text.charCodeAt(gt + 1) === 32 ? 2 : 1;
            const match = CALLOUT_MARKER_RE.exec(firstLine.text.slice(gt + size).trim());
            if (match) type = match[1];
          }
          pushLineClass(node.from, node.to, `cm-mv-callout cm-mv-callout-${calloutGroup(type)}`);
          return undefined;
        }

        case 'CalloutMark': {
          const match = CALLOUT_MARKER_RE.exec(doc.sliceString(node.from, node.to));
          const title = match?.[3]?.trim() ? match[3].trim() : calloutTitle(match?.[1] ?? '');
          if (!lines.has(doc.lineAt(node.from).number)) {
            ranges.push(
              Decoration.replace({ widget: new CalloutHeaderWidget(title) }).range(
                node.from,
                node.to,
              ),
            );
          } else {
            ranges.push(Decoration.mark({ class: 'cm-mv-callout-marker' }).range(node.from, node.to));
          }
          return undefined;
        }

        case 'InlineMath': {
          if (!rangeIsActive(state, lines, node.from, node.to)) {
            const tex = doc.sliceString(node.from + 1, node.to - 1);
            ranges.push(
              Decoration.replace({ widget: new MathWidget(tex, false) }).range(node.from, node.to),
            );
          } else {
            ranges.push(Decoration.mark({ class: 'cm-mv-math-source' }).range(node.from, node.to));
          }
          return undefined;
        }

        case 'BlockMath': {
          if (!rangeIsActive(state, lines, node.from, node.to)) {
            const tex = doc.sliceString(node.from + 2, node.to - 2);
            replaceBlock(node.from, node.to, new MathWidget(tex.trim(), true));
          } else {
            pushLineClass(node.from, node.to, 'cm-mv-math-source');
          }
          return false;
        }

        case 'Comment': {
          if (readOnly) {
            hideSpan(node.from, node.to);
          } else {
            ranges.push(Decoration.mark({ class: 'cm-mv-comment' }).range(node.from, node.to));
          }
          return false;
        }

        case 'Tag': {
          ranges.push(Decoration.mark({ class: 'cm-mv-tag' }).range(node.from, node.to));
          return undefined;
        }

        case 'FootnoteRef': {
          if (!rangeIsActive(state, lines, node.from, node.to)) {
            const id = doc.sliceString(node.from + 2, node.to - 1);
            ranges.push(
              Decoration.replace({ widget: new FootnoteRefWidget(id) }).range(node.from, node.to),
            );
          } else {
            ranges.push(
              Decoration.mark({ class: 'cm-mv-footnote-source' }).range(node.from, node.to),
            );
          }
          return undefined;
        }

        case 'FootnoteDef': {
          pushLineClass(node.from, node.to, 'cm-mv-footnote-def');
          return false;
        }

        case 'Embed': {
          const firstLine = doc.lineAt(node.from).number;
          const lastLine = doc.lineAt(Math.max(node.from, node.to - 1)).number;
          if (firstLine === lastLine && !rangeIsActive(state, lines, node.from, node.to)) {
            const body = doc.sliceString(node.from + 3, node.to - 2);
            ranges.push(
              Decoration.replace({ widget: new EmbedWidget(host, body) }).range(node.from, node.to),
            );
          } else {
            ranges.push(Decoration.mark({ class: 'cm-mv-embed-source' }).range(node.from, node.to));
          }
          return undefined;
        }

        case 'HTMLBlock': {
          if (!rangeIsActive(state, lines, node.from, node.to)) {
            replaceBlock(node.from, node.to, new HtmlBlockWidget(doc.sliceString(node.from, node.to)));
          } else {
            pushLineClass(node.from, node.to, 'cm-mv-html-source');
          }
          return false;
        }

        case 'FencedCode': {
          if (isMermaidFence(state, node.node)) {
            if (!rangeIsActive(state, lines, node.from, node.to)) {
              replaceBlock(
                node.from,
                node.to,
                new MermaidWidget(fencedCodeInfo(state, node.node).code),
              );
            } else {
              pushLineClass(node.from, node.to, 'cm-mv-mermaid-source');
            }
          }
          return false;
        }

        default:
          return undefined;
      }
    },
  });

  // Atomic's wikiLinks resolver only resolves unlabelled links; labelled
  // links (`[[target|label]]`) bypass it, so mark missing targets here.
  const codeRanges: Array<[number, number]> = [];
  tree.iterate({
    enter(node) {
      if (node.name === 'InlineCode' || node.name === 'FencedCode' || node.name === 'CodeBlock') {
        codeRanges.push([node.from, node.to]);
        return false;
      }
      return undefined;
    },
  });
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (codeRanges.some(([from, to]) => line.from >= from && line.from < to)) continue;
    for (const match of line.text.matchAll(/\[\[([^\]\n|]+)\|([^\]\n]+)\]\]/g)) {
      const name = match[1].split('#')[0].trim();
      if (!name || host.noteExists(name)) continue;
      const label = match[2];
      const labelStart = line.from + (match.index ?? 0) + 2 + match[1].length + 1;
      ranges.push(
        Decoration.mark({ class: 'cm-mv-wikilink-missing' }).range(
          labelStart,
          labelStart + label.length,
        ),
      );
    }
  }

  return Decoration.set(ranges, true);
}

interface PreviewFieldState {
  focused: boolean;
  decos: DecorationSet;
}

/** All Obsidian preview decorations (marks, inline widgets, block widgets). */
export function previewExtension(host: MarkdownHost): Extension {
  const focusBridge = EditorView.focusChangeEffect.of((_state, focusing) =>
    setFocused.of(focusing),
  );
  const field = StateField.define<PreviewFieldState>({
    create(state) {
      return { focused: false, decos: buildPreview(state, false, host) };
    },
    update(prev, tr) {
      let focused = prev.focused;
      let focusChanged = false;
      for (const effect of tr.effects) {
        if (effect.is(setFocused)) {
          focused = effect.value;
          focusChanged = true;
        }
      }
      const readOnlyChanged =
        tr.startState.facet(readOnlyFacet) !== tr.state.facet(readOnlyFacet);
      if (tr.docChanged || tr.selection || focusChanged || readOnlyChanged) {
        return { focused, decos: buildPreview(tr.state, focused, host) };
      }
      return prev;
    },
    provide: (f) => EditorView.decorations.from(f, (value) => value.decos),
  });
  return [focusBridge, field];
}
