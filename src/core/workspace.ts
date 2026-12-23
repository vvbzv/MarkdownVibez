// Workspace core: the only module that touches the file system. Owns the tree, note reads
// and saves with format fidelity, create/rename/move/remove, attachments, link resolution,
// link rewriting, Backlinks and search.

import { decodeUtf8, encodeUtf8, parseDiskText, serializeDiskText, type NoteFormat } from './format';
import {
  findNoteLinks,
  isWithin,
  resolveLinkRecord,
  resolveWikiTarget,
  rewriteLinksInText,
  type MoveMapping,
} from './links';
import {
  assertValidName,
  basename,
  compareNames,
  dirname,
  isNoteName,
  joinPath,
  resolveRelative,
  splitExtension,
  splitPath,
} from './paths';
import type {
  DirHandle,
  FileHandle,
  LinkHit,
  MovePlan,
  OpenedNote,
  SaveResult,
  SearchResult,
  TreeNode,
  WorkspaceApi,
  WorkspacePath,
} from './types';

interface CachedNote {
  diskText: string;
  text: string;
  format: NoteFormat;
}

interface TreeFolder {
  name: string;
  path: string;
  folders: Map<string, TreeFolder>;
  notes: TreeNode[];
  attachments: TreeNode[];
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'NotFoundError';
}

function notFound(path: string): Error {
  const err = new Error(`Path not found: "${path}"`);
  err.name = 'NotFoundError';
  return err;
}

function existingPath(path: string): Error {
  const err = new Error(`Path already exists: "${path}"`);
  err.name = 'AlreadyExistsError';
  return err;
}

class Workspace implements WorkspaceApi {
  readonly name: string;
  private readonly root: DirHandle;
  private readonly folders = new Set<string>();
  private readonly notes = new Set<string>();
  private readonly attachments = new Set<string>();
  private readonly cache = new Map<WorkspacePath, CachedNote>();
  private readonly urls = new Map<WorkspacePath, string>();
  private readonly pendingUrlLoads = new Map<WorkspacePath, Promise<string | null>>();

  constructor(root: DirHandle) {
    this.root = root;
    this.name = root.name;
  }

  async init(): Promise<void> {
    await this.refresh();
  }

  // ---- scanning and tree ----

  async refresh(): Promise<void> {
    this.revokeUrls();
    this.folders.clear();
    this.notes.clear();
    this.attachments.clear();
    this.cache.clear();

    const notePaths: string[] = [];
    const walk = async (dir: DirHandle, path: string): Promise<void> => {
      for await (const entry of dir.values()) {
        if (entry.name.startsWith('.')) continue;
        const childPath = joinPath(path, entry.name);
        if (entry.kind === 'directory') {
          this.folders.add(childPath);
          await walk(entry, childPath);
        } else if (isNoteName(entry.name)) {
          this.notes.add(childPath);
          notePaths.push(childPath);
        } else {
          this.attachments.add(childPath);
        }
      }
    };
    await walk(this.root, '');

    notePaths.sort((a, b) => compareNames(a, b));
    for (const path of notePaths) {
      const bytes = await this.readBytes(path);
      const diskText = decodeUtf8(bytes);
      const parsed = parseDiskText(diskText);
      this.cache.set(path, { diskText, text: parsed.text, format: parsed.format });
    }
  }

  tree(): TreeNode {
    const root: TreeFolder = {
      name: this.name,
      path: '',
      folders: new Map(),
      notes: [],
      attachments: [],
    };
    const allFolders = [...this.folders].sort((a, b) => a.length - b.length || compareNames(a, b));
    for (const folderPath of allFolders) {
      if (this.isHiddenPath(folderPath)) continue;
      const parent = this.folderFor(root, dirname(folderPath));
      if (!parent) continue;
      parent.folders.set(basename(folderPath), {
        name: basename(folderPath),
        path: folderPath,
        folders: new Map(),
        notes: [],
        attachments: [],
      });
    }
    for (const notePath of this.notes) {
      if (this.isHiddenPath(notePath)) continue;
      const parent = this.folderFor(root, dirname(notePath));
      if (!parent) continue;
      parent.notes.push({ kind: 'note', name: basename(notePath), path: notePath });
    }
    for (const attachmentPath of this.attachments) {
      if (this.isHiddenPath(attachmentPath)) continue;
      const parent = this.folderFor(root, dirname(attachmentPath));
      if (!parent) continue;
      parent.attachments.push({ kind: 'attachment', name: basename(attachmentPath), path: attachmentPath });
    }
    const toNode = (folder: TreeFolder): TreeNode => {
      const folders = [...folder.folders.values()].sort((a, b) => compareNames(a.name, b.name));
      const files = [...folder.notes, ...folder.attachments].sort((a, b) => compareNames(a.name, b.name));
      return {
        kind: 'folder',
        name: folder.name,
        path: folder.path,
        children: [...folders.map(toNode), ...files],
      };
    };
    return toNode(root);
  }

  private folderFor(root: TreeFolder, path: string): TreeFolder | null {
    if (path === '') return root;
    let current = root;
    for (const part of splitPath(path)) {
      const next = current.folders.get(part);
      if (!next) return null;
      current = next;
    }
    return current;
  }

  private isHiddenPath(path: string): boolean {
    return path.split('/').some((p) => p.startsWith('.'));
  }

  notePaths(): WorkspacePath[] {
    return [...this.notes].sort((a, b) => compareNames(a, b));
  }

  private allPaths(): WorkspacePath[] {
    return [...this.notes, ...this.attachments].sort((a, b) => compareNames(a, b));
  }

  // ---- disk access helpers ----

  private async resolveDir(path: string): Promise<DirHandle> {
    let dir = this.root;
    for (const part of splitPath(path)) {
      dir = await dir.getDirectoryHandle(part);
    }
    return dir;
  }

  private async resolveFileHandle(path: string): Promise<FileHandle> {
    const dir = await this.resolveDir(dirname(path));
    return dir.getFileHandle(basename(path));
  }

  private async readBytes(path: string): Promise<Uint8Array> {
    const handle = await this.resolveFileHandle(path);
    const blob = await handle.getFile();
    const buffer = await blob.arrayBuffer();
    return new Uint8Array(buffer);
  }

  private async writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    const dir = await this.resolveDir(dirname(path));
    const handle = await dir.getFileHandle(basename(path), { create: true });
    const writable = await handle.createWritable();
    await writable.write(bytes);
    await writable.close();
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await this.resolveFileHandle(path);
      return true;
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
    try {
      await this.resolveDir(path);
      return true;
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
    return false;
  }

  // ---- notes ----

  async readNote(path: WorkspacePath): Promise<OpenedNote> {
    if (!isNoteName(basename(path))) {
      throw new Error(`Not a note (expected a .md file): "${path}"`);
    }
    let bytes: Uint8Array;
    try {
      bytes = await this.readBytes(path);
    } catch (err) {
      if (isNotFound(err)) throw new Error(`Note not found: "${path}"`);
      throw err;
    }
    const diskText = decodeUtf8(bytes);
    const parsed = parseDiskText(diskText);
    this.cache.set(path, { diskText, text: parsed.text, format: parsed.format });
    return { path, text: parsed.text, diskText };
  }

  async saveNote(path: WorkspacePath, text: string, baseDiskText: string): Promise<SaveResult> {
    let bytes: Uint8Array;
    try {
      bytes = await this.readBytes(path);
    } catch (err) {
      if (isNotFound(err)) return { ok: false, reason: 'missing' };
      throw err;
    }
    const diskText = decodeUtf8(bytes);
    if (diskText !== baseDiskText) {
      return { ok: false, reason: 'changed-on-disk', diskText };
    }
    const { format } = parseDiskText(diskText);
    const newDiskText = serializeDiskText(text, format);
    await this.writeBytes(path, encodeUtf8(newDiskText));
    const parsed = parseDiskText(newDiskText);
    this.cache.set(path, { diskText: newDiskText, text: parsed.text, format: parsed.format });
    return { ok: true, diskText: newDiskText };
  }

  async forceSaveNote(path: WorkspacePath, text: string): Promise<string> {
    let format: NoteFormat | null = this.cache.get(path)?.format ?? null;
    if (!format) {
      try {
        format = parseDiskText(decodeUtf8(await this.readBytes(path))).format;
      } catch (err) {
        if (!isNotFound(err)) throw err;
      }
    }
    const effective: NoteFormat = format ?? { bom: false, eol: '\n' };
    const newDiskText = serializeDiskText(text, effective);
    await this.writeBytes(path, encodeUtf8(newDiskText));
    const parsed = parseDiskText(newDiskText);
    this.cache.set(path, { diskText: newDiskText, text: parsed.text, format: parsed.format });
    this.notes.add(path);
    return newDiskText;
  }

  async createNote(folder: WorkspacePath, name: string): Promise<WorkspacePath> {
    assertValidName(name, 'note name');
    const fileName = isNoteName(name) ? name : `${name}.md`;
    const path = joinPath(folder, fileName);
    if (this.notes.has(path) || this.attachments.has(path) || this.folders.has(path) || (await this.exists(path))) {
      throw existingPath(path);
    }
    let dir: DirHandle;
    try {
      dir = await this.resolveDir(folder);
    } catch (err) {
      if (isNotFound(err)) throw new Error(`Folder not found: "${folder}"`);
      throw err;
    }
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    await writable.write(new Uint8Array());
    await writable.close();
    this.notes.add(path);
    this.cache.set(path, { diskText: '', text: '', format: { bom: false, eol: '\n' } });
    return path;
  }

  async createFolder(parent: WorkspacePath, name: string): Promise<WorkspacePath> {
    assertValidName(name, 'folder name');
    const path = joinPath(parent, name);
    if (this.folders.has(path) || this.notes.has(path) || this.attachments.has(path) || (await this.exists(path))) {
      throw existingPath(path);
    }
    let dir: DirHandle;
    try {
      dir = await this.resolveDir(parent);
    } catch (err) {
      if (isNotFound(err)) throw new Error(`Folder not found: "${parent}"`);
      throw err;
    }
    await dir.getDirectoryHandle(name, { create: true });
    this.folders.add(path);
    return path;
  }

  // ---- move and rename ----

  async planMove(from: WorkspacePath, to: WorkspacePath): Promise<MovePlan> {
    const kind = this.kindOf(from);
    this.validateMoveTarget(from, to, kind);
    const mapping: MoveMapping = { from, to };
    const beforePaths = this.allPaths();
    const affectedNotes: WorkspacePath[] = [];
    for (const notePath of [...this.notes].sort((a, b) => compareNames(a, b))) {
      const entry = this.cache.get(notePath);
      if (!entry) continue;
      const newNotePath = isWithin(notePath, from) ? to + notePath.slice(from.length) : notePath;
      const rewritten = rewriteLinksInText(entry.text, notePath, newNotePath, beforePaths, mapping);
      if (rewritten !== entry.text) affectedNotes.push(notePath);
    }
    return { from, to, affectedNotes };
  }

  async move(plan: MovePlan, options: { updateLinks: boolean }): Promise<void> {
    const { from, to } = plan;
    const kind = this.kindOf(from);
    this.validateMoveTarget(from, to, kind);
    const mapping: MoveMapping = { from, to };
    const beforePaths = this.allPaths();

    const rewrites: { path: WorkspacePath; text: string; format: NoteFormat }[] = [];
    if (options.updateLinks) {
      for (const notePath of plan.affectedNotes) {
        const entry = this.cache.get(notePath);
        if (!entry) continue;
        const newNotePath = isWithin(notePath, from) ? to + notePath.slice(from.length) : notePath;
        const rewritten = rewriteLinksInText(entry.text, notePath, newNotePath, beforePaths, mapping);
        if (rewritten !== entry.text) {
          rewrites.push({ path: newNotePath, text: rewritten, format: entry.format });
        }
      }
    }

    const srcParent = await this.resolveDir(dirname(from));
    const srcName = basename(from);
    const dstParent = await this.resolveDir(dirname(to));
    const dstName = basename(to);

    if (kind === 'folder') {
      const srcDir = await srcParent.getDirectoryHandle(srcName);
      const dstDir = await dstParent.getDirectoryHandle(dstName, { create: true });
      await copyDirectory(srcDir, dstDir);
    } else {
      const srcFile = await srcParent.getFileHandle(srcName);
      const buffer = await (await srcFile.getFile()).arrayBuffer();
      const dstFile = await dstParent.getFileHandle(dstName, { create: true });
      const writable = await dstFile.createWritable();
      await writable.write(new Uint8Array(buffer));
      await writable.close();
    }
    await srcParent.removeEntry(srcName, { recursive: true });

    for (const rw of rewrites) {
      await this.writeBytes(rw.path, encodeUtf8(serializeDiskText(rw.text, rw.format)));
    }

    await this.refresh();
  }

  private kindOf(path: WorkspacePath): 'folder' | 'file' {
    if (path === '') throw new Error('Cannot move the workspace root');
    if (this.folders.has(path)) return 'folder';
    if (this.notes.has(path) || this.attachments.has(path)) return 'file';
    throw notFound(path);
  }

  private validateMoveTarget(from: WorkspacePath, to: WorkspacePath, kind: 'folder' | 'file'): void {
    if (to === '' || to.endsWith('/')) throw new Error(`Invalid destination path: "${to}"`);
    if (to === from) throw new Error(`Destination equals source: "${from}"`);
    if (kind === 'folder' && isWithin(to, from)) {
      throw new Error(`Cannot move folder "${from}" into itself: "${to}"`);
    }
    assertValidName(basename(to), 'destination name');
    const parent = dirname(to);
    if (parent !== '' && !this.folders.has(parent)) {
      throw new Error(`Destination folder not found: "${parent}"`);
    }
    if (this.folders.has(to) || this.notes.has(to) || this.attachments.has(to)) {
      throw existingPath(to);
    }
  }

  async remove(path: WorkspacePath): Promise<void> {
    if (path === '') throw new Error('Cannot remove the workspace root');
    const kind = this.kindOf(path);
    let parent: DirHandle;
    try {
      parent = await this.resolveDir(dirname(path));
      await parent.removeEntry(basename(path), { recursive: kind === 'folder' });
    } catch (err) {
      if (isNotFound(err)) throw notFound(path);
      throw err;
    }
    await this.refresh();
  }

  // ---- attachments ----

  async saveAttachment(fileName: string, data: Blob): Promise<WorkspacePath> {
    assertValidName(fileName, 'attachment file name');
    let dir: DirHandle;
    try {
      dir = await this.root.getDirectoryHandle('attachments', { create: true });
    } catch (err) {
      if (isNotFound(err)) throw new Error('Cannot create attachments folder');
      throw err;
    }
    const taken = new Set<string>();
    for await (const entry of dir.values()) taken.add(entry.name.toLowerCase());
    for (const existing of this.attachments) {
      if (dirname(existing) === 'attachments') taken.add(basename(existing).toLowerCase());
    }
    let candidate = fileName;
    if (taken.has(candidate.toLowerCase())) {
      const { stem, ext } = splitExtension(fileName);
      let n = 1;
      while (taken.has(`${stem} ${n}${ext}`.toLowerCase())) n++;
      candidate = `${stem} ${n}${ext}`;
    }
    const handle = await dir.getFileHandle(candidate, { create: true });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    const path = `attachments/${candidate}`;
    if (!this.folders.has('attachments')) this.folders.add('attachments');
    this.attachments.add(path);
    return path;
  }

  async attachmentUrl(path: WorkspacePath): Promise<string | null> {
    if (this.urls.has(path)) return this.urls.get(path)!;
    const pending = this.pendingUrlLoads.get(path);
    if (pending) return pending;
    const load = (async (): Promise<string | null> => {
      let handle: FileHandle;
      try {
        handle = await this.resolveFileHandle(path);
      } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
      }
      const file = await handle.getFile();
      let url: string;
      try {
        url = URL.createObjectURL(file);
      } catch (err) {
        throw new Error(`Cannot create object URL for "${path}": ${(err as Error).message}`);
      }
      this.urls.set(path, url);
      return url;
    })();
    this.pendingUrlLoads.set(path, load);
    try {
      return await load;
    } finally {
      this.pendingUrlLoads.delete(path);
    }
  }

  private revokeUrls(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  // ---- links, backlinks, search ----

  resolveLink(target: string, fromPath: WorkspacePath): WorkspacePath | null {
    // `#heading` and `|label` are ignored when resolving, as in Obsidian.
    const pipe = target.indexOf('|');
    const beforeLabel = pipe === -1 ? target : target.slice(0, pipe);
    const hash = beforeLabel.indexOf('#');
    const withoutFragment = hash === -1 ? beforeLabel : beforeLabel.slice(0, hash);
    const cleaned = withoutFragment.trim();
    if (cleaned === '' || beforeLabel.trimStart().startsWith('#')) return null;
    if (cleaned.startsWith('./') || cleaned.startsWith('../')) {
      const clean = resolveRelative(dirname(fromPath), cleaned);
      if (clean === null) return null;
      const lower = clean.toLowerCase();
      for (const p of this.allPaths()) {
        const pLower = p.toLowerCase();
        if (pLower === lower || (pLower.endsWith('.md') && pLower.slice(0, -3) === lower)) return p;
      }
      return null;
    }
    return resolveWikiTarget(cleaned, fromPath, this.allPaths());
  }

  backlinks(path: WorkspacePath): LinkHit[] {
    const hits: LinkHit[] = [];
    const paths = this.allPaths();
    for (const notePath of this.notePaths()) {
      if (notePath === path) continue;
      const entry = this.cache.get(notePath);
      if (!entry) continue;
      const seenLines = new Set<number>();
      for (const { line, lineText, link } of findNoteLinks(entry.text)) {
        if (seenLines.has(line)) continue;
        if (resolveLinkRecord(link, notePath, paths) === path) {
          seenLines.add(line);
          hits.push({ path: notePath, line, text: lineText });
        }
      }
    }
    hits.sort((a, b) => compareNames(a.path, b.path) || a.line - b.line);
    return hits;
  }

  search(query: string): SearchResult[] {
    if (query === '') return [];
    const needle = query.toLowerCase();
    const results: SearchResult[] = [];
    for (const notePath of this.notePaths()) {
      const entry = this.cache.get(notePath);
      if (!entry) continue;
      const matches: { line: number; text: string }[] = [];
      const lines = entry.text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          matches.push({ line: i + 1, text: lines[i] });
        }
      }
      if (matches.length > 0) results.push({ path: notePath, matches });
    }
    return results;
  }
}

async function copyDirectory(src: DirHandle, dst: DirHandle): Promise<void> {
  for await (const entry of src.values()) {
    if (entry.kind === 'directory') {
      const dstChild = await dst.getDirectoryHandle(entry.name, { create: true });
      await copyDirectory(entry, dstChild);
    } else {
      const buffer = await (await entry.getFile()).arrayBuffer();
      const dstFile = await dst.getFileHandle(entry.name, { create: true });
      const writable = await dstFile.createWritable();
      await writable.write(new Uint8Array(buffer));
      await writable.close();
    }
  }
}

export async function openWorkspace(root: DirHandle): Promise<WorkspaceApi> {
  const ws = new Workspace(root);
  await ws.init();
  return ws;
}
