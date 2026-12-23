import { imageBlocks, inlinePreview, tables, wikiLinks } from '@atomic-editor/editor';
import type { Extension } from '@codemirror/state';
import type { MarkdownHost } from './api';
import { codeCopyButton } from './copy-code';
import { previewExtension } from './preview';

export { obsidianSyntax } from './syntax';
export { codeCopyButton };

function wikiTargetName(target: string): string {
  const hash = target.indexOf('#');
  return hash >= 0 ? target.slice(0, hash) : target;
}

/**
 * Obsidian live-preview decorations plus Atomic's wiki links, inline links,
 * image blocks and tables, all wired to the host.
 */
export function obsidianPreview(host: MarkdownHost): Extension {
  return [
    previewExtension(host),
    wikiLinks({
      suggest: async (query) => host.suggestNotes(query),
      resolve: async (target) => {
        const name = wikiTargetName(target);
        if (!name) return null;
        return host.noteExists(name) ? { target, label: target, status: 'resolved' } : null;
      },
      onOpen: (target) => host.openLink(target),
    }),
    inlinePreview({ onLinkClick: (url) => host.openExternal(url) }),
    imageBlocks(),
    tables({ onLinkClick: (url) => host.openExternal(url) }),
  ];
}
