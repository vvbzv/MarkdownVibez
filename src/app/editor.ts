import {
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { indentOnInput } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import {
  closeSearchPanel,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { Compartment, EditorState, type Extension, Prec } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from '@codemirror/view';
import {
  atomicEditorTheme,
  atomicMarkdownSyntax,
  autoCloseCodeFence,
  extendEmphasisPair,
  highlightMarkdown,
  readOnlyExtension,
  startAsteriskList,
} from '@atomic-editor/editor';
import { codeCopyButton, obsidianPreview, obsidianSyntax } from '../markdown/index';
import type { MarkdownHost } from '../markdown/api';
import type { EditorMode } from './settings';

export interface EditorOptions {
  parent: HTMLElement;
  host: MarkdownHost;
  initialMode: EditorMode;
  onDocChange: (text: string) => void;
  onSaveShortcut: () => void;
  /** Save an image dropped or pasted into the editor and return the attachment file name. */
  onImageFile: (file: File) => Promise<string | null>;
}

export interface EditorController {
  view: EditorView;
  setDoc(text: string): void;
  getDoc(): string;
  setMode(mode: EditorMode): void;
  applyMode(mode: EditorMode): void;
  focus(): void;
  openSearch(): void;
  closeSearch(): void;
  goToLine(line: number): void;
  undo(): void;
  redo(): void;
  destroy(): void;
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

function wrapSelection(view: EditorView, before: string, after: string): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  view.dispatch({
    changes: { from, to, insert: `${before}${selected}${after}` },
    selection: { anchor: from + before.length, head: from + before.length + selected.length },
    scrollIntoView: true,
  });
  view.focus();
}

function prefixLine(prefix: string): (view: EditorView) => boolean {
  return (view) => {
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    if (line.text.startsWith(prefix)) {
      view.dispatch({ changes: { from: line.from, to: line.from + prefix.length, insert: '' } });
    } else {
      view.dispatch({ changes: { from: line.from, insert: prefix } });
    }
    view.focus();
    return true;
  };
}

function toggleHeading(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const match = /^(#{1,6}) /.exec(line.text);
  const next = match ? (match[1].length >= 6 ? '' : `${match[1]}# `) : '# ';
  const removeTo = line.from + (match ? match[0].length : 0);
  view.dispatch({ changes: { from: line.from, to: removeTo, insert: next } });
  view.focus();
  return true;
}

function insertLink(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to) || 'link text';
  const insert = `[${selected}](url)`;
  const urlStart = from + selected.length + 3;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart, head: urlStart + 3 },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

function insertTable(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const table = '| Column | Column |\n| --- | --- |\n|  |  |\n';
  const needsBreak = from > 0 && view.state.doc.sliceString(from - 1, from) !== '\n';
  view.dispatch({
    changes: { from, to, insert: `${needsBreak ? '\n' : ''}${table}` },
    selection: { anchor: from + table.length + (needsBreak ? 1 : 0) - 1 },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

function insertCodeBlock(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const insert = `\`\`\`\n${selected}\n\`\`\`\n`;
  const bodyStart = from + 4;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: bodyStart + selected.length },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

function insertCallout(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const rest = line.text.trim();
  const prefix = rest ? `> [!note]\n> ${rest}` : '> [!note]\n> ';
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: prefix },
    selection: { anchor: line.from + prefix.length },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

function insertTask(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const text = line.text;
  if (text.trim() === '') {
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '- [ ] ' } });
  } else if (text.startsWith('- [ ] ') || text.startsWith('- [x] ')) {
    view.dispatch({ changes: { from: line.from, to: line.from + 6, insert: '- ' } });
  } else {
    view.dispatch({ changes: { from: line.from, to: line.to, insert: `- [ ] ${text}` } });
  }
  view.focus();
  return true;
}

interface ImageHandlerOptions {
  onImageFile: (file: File) => Promise<string | null>;
}

function imageDropHandler(options: ImageHandlerOptions): Extension {
  const insert = async (view: EditorView, files: File[], pos?: number): Promise<void> => {
    if (view.state.readOnly) return;
    for (const file of files) {
      const name = await options.onImageFile(file);
      if (!name) continue;
      const embed = `![[${name}]]`;
      const at = pos ?? view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: embed }, selection: { anchor: at + embed.length } });
      view.focus();
    }
  };
  return [
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = Array.from(event.clipboardData?.files ?? []).filter(isImageFile);
        if (!files.length) return false;
        event.preventDefault();
        void insert(view, files);
        return true;
      },
      drop(event, view) {
        const files = Array.from(event.dataTransfer?.files ?? []).filter(isImageFile);
        if (!files.length) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
        void insert(view, files, pos);
        return true;
      },
    }),
  ];
}

export function createEditor(options: EditorOptions): EditorController {
  let mode: EditorMode = options.initialMode;
  const previewCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();

  const previewFor = (next: EditorMode): Extension =>
    next === 'source' ? [] : obsidianPreview(options.host);
  const readOnlyFor = (next: EditorMode): Extension =>
    next === 'reading' ? readOnlyExtension(true) : readOnlyExtension(false);

  const buildExtensions = (initial: EditorMode): Extension[] => [
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    rectangularSelection(),
    highlightActiveLine(),
    closeBrackets(),
    startAsteriskList,
    extendEmphasisPair,
    autoCloseCodeFence,
    EditorView.lineWrapping,
    search({ top: true }),
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: [highlightMarkdown, ...obsidianSyntax],
    }),
    markdownLanguage.data.of({
      closeBrackets: { brackets: ['(', '[', '{', "'", '"', '*', '_', '`'] },
    }),
    atomicMarkdownSyntax,
    atomicEditorTheme,
    keymap.of([
      ...closeBracketsKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...markdownKeymap,
      indentWithTab,
      ...defaultKeymap,
    ]),
    Prec.high(
      keymap.of([
        { key: 'Mod-b', run: (v) => { wrapSelection(v, '**', '**'); return true; } },
        { key: 'Mod-i', run: (v) => { wrapSelection(v, '*', '*'); return true; } },
        { key: 'Mod-k', run: insertLink },
        {
          key: 'Mod-s',
          run: () => {
            options.onSaveShortcut();
            return true;
          },
        },
      ]),
    ),
    previewCompartment.of(previewFor(initial)),
    codeCopyButton(),
    readOnlyCompartment.of(readOnlyFor(initial)),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) options.onDocChange(update.state.doc.toString());
    }),
    imageDropHandler({ onImageFile: options.onImageFile }),
  ];

  const view = new EditorView({
    parent: options.parent,
    state: EditorState.create({ doc: '', extensions: buildExtensions(mode) }),
  });

  const setMode = (next: EditorMode): void => {
    mode = next;
    if (view.state.readOnly !== (next === 'reading')) {
      view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyFor(next)) });
    }
    view.dispatch({ effects: previewCompartment.reconfigure(previewFor(next)) });
  };

  return {
    view,
    setDoc(text: string): void {
      view.setState(EditorState.create({ doc: text, extensions: buildExtensions(mode) }));
      view.scrollDOM.scrollTop = 0;
    },
    getDoc(): string {
      return view.state.doc.toString();
    },
    setMode,
    applyMode: setMode,
    focus(): void {
      view.focus();
    },
    openSearch(): void {
      openSearchPanel(view);
    },
    closeSearch(): void {
      closeSearchPanel(view);
    },
    goToLine(line: number): void {
      const clamped = Math.max(1, Math.min(line, view.state.doc.lines));
      const target = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: target.from },
        effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
      });
      view.focus();
    },
    undo(): void {
      undo(view);
    },
    redo(): void {
      redo(view);
    },
    destroy(): void {
      view.destroy();
    },
  };
}

export type ToolbarAction =
  | 'heading'
  | 'bold'
  | 'italic'
  | 'bullet'
  | 'numbered'
  | 'task'
  | 'link'
  | 'code'
  | 'codeBlock'
  | 'table'
  | 'callout';

export function runToolbarAction(view: EditorView, action: ToolbarAction): void {
  if (view.state.readOnly) return;
  switch (action) {
    case 'heading':
      toggleHeading(view);
      break;
    case 'bold':
      wrapSelection(view, '**', '**');
      break;
    case 'italic':
      wrapSelection(view, '*', '*');
      break;
    case 'bullet':
      prefixLine('- ')(view);
      break;
    case 'numbered':
      prefixLine('1. ')(view);
      break;
    case 'task':
      insertTask(view);
      break;
    case 'link':
      insertLink(view);
      break;
    case 'code':
      wrapSelection(view, '`', '`');
      break;
    case 'codeBlock':
      insertCodeBlock(view);
      break;
    case 'table':
      insertTable(view);
      break;
    case 'callout':
      insertCallout(view);
      break;
  }
}

export type { MarkdownHost };
