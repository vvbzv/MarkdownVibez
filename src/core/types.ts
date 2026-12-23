// Shared contract between the Workspace core and the app shell. Changing it needs the integration owner.

/** The subset of the File System Access API the Workspace core uses; real handles satisfy it, tests pass a fake. */
export interface DirHandle {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export interface FileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<Blob & { readonly name: string; readonly lastModified: number }>;
  createWritable(): Promise<{ write(data: string | Blob | ArrayBuffer | Uint8Array): Promise<void>; close(): Promise<void> }>;
}

/** Workspace-relative path with `/` separators and no leading slash; the root folder is ''. */
export type WorkspacePath = string;

export type TreeNode =
  | { kind: 'folder'; name: string; path: WorkspacePath; children: TreeNode[] }
  | { kind: 'note'; name: string; path: WorkspacePath }
  | { kind: 'attachment'; name: string; path: WorkspacePath };

export interface OpenedNote {
  path: WorkspacePath;
  /** Text with LF line endings and no BOM: what the editor shows. */
  text: string;
  /** Exact text on disk at read time, the base for conflict detection. */
  diskText: string;
}

export type SaveResult =
  | { ok: true; diskText: string }
  | { ok: false; reason: 'changed-on-disk'; diskText: string }
  | { ok: false; reason: 'missing' };

export interface LinkHit { path: WorkspacePath; line: number; text: string }
export interface SearchResult { path: WorkspacePath; matches: { line: number; text: string }[] }
export interface MovePlan { from: WorkspacePath; to: WorkspacePath; affectedNotes: WorkspacePath[] }

export interface WorkspaceApi {
  readonly name: string;
  tree(): TreeNode;
  notePaths(): WorkspacePath[];
  refresh(): Promise<void>;
  readNote(path: WorkspacePath): Promise<OpenedNote>;
  /** Writes `text` (LF) back with the note's original BOM and line ending; refuses when disk no longer equals `baseDiskText`. */
  saveNote(path: WorkspacePath, text: string, baseDiskText: string): Promise<SaveResult>;
  /** Overwrites without a conflict check (user chose "keep mine"). */
  forceSaveNote(path: WorkspacePath, text: string): Promise<string>;
  createNote(folder: WorkspacePath, name: string): Promise<WorkspacePath>;
  createFolder(parent: WorkspacePath, name: string): Promise<WorkspacePath>;
  planMove(from: WorkspacePath, to: WorkspacePath): Promise<MovePlan>;
  move(plan: MovePlan, options: { updateLinks: boolean }): Promise<void>;
  remove(path: WorkspacePath): Promise<void>;
  saveAttachment(fileName: string, data: Blob): Promise<WorkspacePath>;
  /** Object URL for an attachment; cached per path, revoked on refresh. */
  attachmentUrl(path: WorkspacePath): Promise<string | null>;
  /** Obsidian rules: name without .md, case-insensitive, same folder first, then shortest path; `#heading`/`|label` ignored. */
  resolveLink(target: string, fromPath: WorkspacePath): WorkspacePath | null;
  backlinks(path: WorkspacePath): LinkHit[];
  search(query: string): SearchResult[];
}
