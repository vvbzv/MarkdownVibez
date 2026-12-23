import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { fencedCodeInfo, isMermaidFence } from './preview';
import { CopyButtonWidget } from './widgets';

function buildCopyButtons(state: EditorState): DecorationSet {
  const doc = state.doc;
  const ranges: Range<Decoration>[] = [];
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter: (node: import('@lezer/common').SyntaxNodeRef) => {
      if (node.name !== 'FencedCode') return undefined;
      if (isMermaidFence(state, node.node)) return false;
      const { code } = fencedCodeInfo(state, node.node);
      const firstLine = doc.lineAt(node.from);
      ranges.push(
        Decoration.widget({
          widget: new CopyButtonWidget(code),
          side: 1,
          block: false,
        }).range(firstLine.to),
      );
      return false;
    },
  });
  return Decoration.set(ranges, true);
}

/** Copy button at the top right of every non-mermaid fenced code block. */
export function codeCopyButton(): Extension {
  const field = StateField.define<DecorationSet>({
    create: (state) => buildCopyButtons(state),
    update(deco, tr) {
      if (!tr.docChanged) return deco;
      return buildCopyButtons(tr.state);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return field;
}
