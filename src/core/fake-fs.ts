// In-memory File System Access handles for tests. Tracks writes per path.

import type { DirHandle, FileHandle } from './types';

export type FakeEntry = FakeDir | FakeFileHandle;

export interface FakeFsInit {
  /** Files keyed by workspace-relative path. Strings are encoded as UTF-8. */
  files?: Record<string, string | Uint8Array>;
  /** Empty folders keyed by workspace-relative path. Intermediate folders are created automatically. */
  folders?: string[];
  name?: string;
}

interface Tracker {
  writes: string[];
}

export class FakeDir implements DirHandle {
  readonly kind = 'directory' as const;
  readonly name: string;
  readonly path: string;
  private readonly children = new Map<string, FakeEntry>();
  private readonly tracker: Tracker;
  private readonly root: FakeDir | null;

  constructor(name: string, path: string, tracker: Tracker, root: FakeDir | null = null) {
    this.name = name;
    this.path = path;
    this.tracker = tracker;
    this.root = root ?? this;
  }

  /** Paths of files that have been written through a writable, in order. */
  get writes(): string[] {
    return this.root!.tracker.writes;
  }

  async *values(): AsyncIterable<DirHandle | FileHandle> {
    for (const child of this.children.values()) yield child;
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle> {
    assertEntryName(name);
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== 'directory') {
        throw fsError('TypeMismatchError', `"${name}" is a file, not a folder`);
      }
      return existing;
    }
    if (!options?.create) throw fsError('NotFoundError', `Folder not found: "${name}"`);
    const child = new FakeDir(name, join(this.path, name), this.tracker, this.root);
    this.children.set(name, child);
    return child;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    assertEntryName(name);
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== 'file') {
        throw fsError('TypeMismatchError', `"${name}" is a folder, not a file`);
      }
      return existing;
    }
    if (!options?.create) throw fsError('NotFoundError', `File not found: "${name}"`);
    const child = new FakeFileHandle(name, join(this.path, name), this.tracker);
    this.children.set(name, child);
    return child;
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const existing = this.children.get(name);
    if (!existing) throw fsError('NotFoundError', `Entry not found: "${name}"`);
    if (existing.kind === 'directory' && !options?.recursive) {
      throw fsError('InvalidModificationError', `"${name}" is a folder; recursive removal required`);
    }
    this.children.delete(name);
  }

  /** @internal test setup: get or create a child folder without write tracking. */
  childDirForTest(name: string): FakeDir {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== 'directory') throw new Error(`FakeFs: "${name}" is a file`);
      return existing;
    }
    const child = new FakeDir(name, join(this.path, name), this.tracker, this.root);
    this.children.set(name, child);
    return child;
  }

  /** Test helper: read a file's exact text, or throw when missing. */
  readText(path: string): string {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(this.readBytes(path));
  }

  /** Test helper: read a file's exact bytes, or throw when missing. */
  readBytes(path: string): Uint8Array {
    const entry = this.lookup(path);
    if (!entry || entry.kind !== 'file') throw new Error(`FakeFs: no file at "${path}"`);
    return entry.bytes();
  }

  /** Test helper: whether a path exists as a folder, file, or both never. */
  has(path: string): boolean {
    return this.lookup(path) !== null;
  }

  /** Test helper: overwrite or create a file directly on disk (simulates an outside change). */
  putFile(path: string, data: string | Uint8Array): void {
    const parts = path.split('/');
    const fileName = parts.pop()!;
    let dir: FakeDir = this;
    for (const part of parts) {
      const next = dir.children.get(part);
      if (next && next.kind === 'directory') {
        dir = next;
      } else {
        const created = new FakeDir(part, join(dir.path, part), this.tracker, this.root);
        dir.children.set(part, created);
        dir = created;
      }
    }
    const existing = dir.children.get(fileName);
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data.slice();
    if (existing && existing.kind === 'file') {
      existing.setBytes(bytes, false);
    } else if (existing) {
      throw fsError('TypeMismatchError', `"${path}" is a folder`);
    } else {
      const file = new FakeFileHandle(fileName, path, this.tracker);
      file.setBytes(bytes, false);
      dir.children.set(fileName, file);
    }
  }

  private lookup(path: string): FakeEntry | null {
    if (path === '') return this;
    let dir: FakeDir = this;
    const parts = path.split('/').filter((p) => p !== '');
    for (let i = 0; i < parts.length; i++) {
      const next: FakeEntry | undefined = dir.children.get(parts[i]);
      if (!next) return null;
      if (i === parts.length - 1) return next;
      if (next.kind !== 'directory') return null;
      dir = next;
    }
    return dir;
  }
}

export class FakeFileHandle implements FileHandle {
  readonly kind = 'file' as const;
  readonly name: string;
  readonly path: string;
  private data: Uint8Array = new Uint8Array();
  private modified = 0;
  private readonly tracker: Tracker;

  constructor(name: string, path: string, tracker: Tracker) {
    this.name = name;
    this.path = path;
    this.tracker = tracker;
  }

  setBytes(bytes: Uint8Array, track: boolean): void {
    this.data = bytes.slice();
    this.modified = Date.now();
    if (track) this.tracker.writes.push(this.path);
  }

  bytes(): Uint8Array {
    return this.data.slice();
  }

  async getFile(): Promise<Blob & { readonly name: string; readonly lastModified: number }> {
    const blob = new Blob([this.data.slice()]);
    return Object.assign(blob, { name: this.name, lastModified: this.modified });
  }

  async createWritable(): Promise<{
    write(data: string | Blob | ArrayBuffer | Uint8Array): Promise<void>;
    close(): Promise<void>;
  }> {
    const chunks: Uint8Array[] = [];
    let closed = false;
    const path = this.path;
    const tracker = this.tracker;
    const handle = this;
    return {
      async write(data) {
        if (closed) throw fsError('InvalidStateError', `Writable for "${path}" is closed`);
        if (typeof data === 'string') chunks.push(new TextEncoder().encode(data));
        else if (data instanceof Uint8Array) chunks.push(data.slice());
        else if (data instanceof ArrayBuffer) chunks.push(new Uint8Array(data.slice(0)));
        else chunks.push(new Uint8Array(await data.arrayBuffer()));
      },
      async close() {
        if (closed) throw fsError('InvalidStateError', `Writable for "${path}" is closed`);
        closed = true;
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const out = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.length;
        }
        handle.data = out;
        handle.modified = Date.now();
        tracker.writes.push(path);
      },
    };
  }
}

/** Build a fake workspace root from a file/folder map. */
export function createFakeFs(init: FakeFsInit = {}): FakeDir {
  const tracker: Tracker = { writes: [] };
  const root = new FakeDir(init.name ?? 'Workspace', '', tracker, null);
  for (const folder of init.folders ?? []) {
    const dir = ensureDir(root, folder);
    void dir;
  }
  for (const [path, content] of Object.entries(init.files ?? {})) {
    root.putFile(path, content);
  }
  return root;
}

function ensureDir(root: FakeDir, path: string): FakeDir {
  let dir = root;
  for (const part of path.split('/').filter((p) => p !== '')) {
    dir = dir.childDirForTest(part);
  }
  return dir;
}

function join(parent: string, name: string): string {
  return parent === '' ? name : `${parent}/${name}`;
}

function assertEntryName(name: string): void {
  if (name === '' || name.includes('/') || name === '.' || name === '..') {
    throw fsError('TypeError', `Invalid file or folder name: "${name}"`);
  }
}

function fsError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}
