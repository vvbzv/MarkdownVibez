// Shared contract between the Markdown syntax module and the app shell. Changing it needs the integration owner.
export interface MarkdownHost {
  /** Path of the note being edited, for relative resolution. */
  currentPath(): string;
  /** Object URL for an image target (`![[x.png]]` or `![](x.png)`), or null when missing. */
  resolveImage(target: string): Promise<string | null>;
  /** Text of a note embedded with `![[Note]]`, or null when missing. */
  readEmbeddedNote(target: string): Promise<{ path: string; text: string } | null>;
  /** Whether a wikilink target exists, for missing-link styling. */
  noteExists(target: string): boolean;
  /** Wikilink suggestions for `[[` autocomplete. */
  suggestNotes(query: string): { target: string; label: string; detail?: string }[];
  /** User clicked a wikilink (target may be missing; the shell asks before creating). */
  openLink(target: string): void;
  /** User clicked an external link. */
  openExternal(url: string): void;
}
