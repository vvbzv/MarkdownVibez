import { joinPath } from '../core/paths';
import type { DirHandle, FileHandle } from '../core/types';

// A folder kept in IndexedDB, for computers whose policy blocks folders on disk.
// Not the browser's private file system (OPFS): managed Edge failed there with InvalidStateError.

const DB_NAME = 'markdownvibez-notes';
const FOLDERS = 'folders';
const FILES = 'files';
type StoreName = typeof FOLDERS | typeof FILES;

interface StoredFile {
  data: ArrayBuffer;
  modified: number;
}

// Both stores use [parent path, name] as the key, so one key range lists one folder.
const childrenOf = (path: string): IDBKeyRange => IDBKeyRange.bound([path, ''], [path, []]);
// '0' is the character right after '/', so this covers every deeper parent path.
const deeperThan = (path: string): IDBKeyRange => IDBKeyRange.bound([`${path}/`, ''], [`${path}0`, ''], false, true);

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(FOLDERS);
      request.result.createObjectStore(FILES);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

/** Runs `work` in one transaction and resolves once it is stored. An error thrown by a callback cancels all of it. */
function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: (name: StoreName) => IDBObjectStore, done: (value: T) => void, fail: (err: Error) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([FOLDERS, FILES], mode);
    let result: T;
    let failure: Error | null = null;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Browser storage cancelled the change'));
    work(
      (name) => tx.objectStore(name),
      (value) => { result = value; },
      (err) => { failure = err; tx.abort(); },
    );
  });
}

const notFound = (path: string): Error => new DOMException(`Not found: "${path}"`, 'NotFoundError');
const wrongKind = (path: string): Error => new DOMException(`Not the expected kind of item: "${path}"`, 'TypeMismatchError');

export class BrowserFolder implements DirHandle {
  readonly kind = 'directory' as const;

  constructor(private readonly db: IDBDatabase, readonly name: string, private readonly path: string) {}

  async *values(): AsyncGenerator<DirHandle | FileHandle> {
    const names = await transact<{ folders: IDBValidKey[]; files: IDBValidKey[] }>(this.db, 'readonly', (store, done) => {
      const folders = store(FOLDERS).getAllKeys(childrenOf(this.path));
      const files = store(FILES).getAllKeys(childrenOf(this.path));
      files.onsuccess = () => done({ folders: folders.result, files: files.result });
    });
    for (const [, name] of names.folders as [string, string][]) yield this.folder(name);
    for (const [, name] of names.files as [string, string][]) yield new BrowserFile(this.db, name, this.path);
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle> {
    await this.find(name, FOLDERS, FILES, options?.create ? true : undefined);
    return this.folder(name);
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    const empty: StoredFile = { data: new ArrayBuffer(0), modified: Date.now() };
    await this.find(name, FILES, FOLDERS, options?.create ? empty : undefined);
    return new BrowserFile(this.db, name, this.path);
  }

  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const path = joinPath(this.path, name);
    const key = [this.path, name];
    return transact<void>(this.db, 'readwrite', (store, _done, fail) => {
      const folder = store(FOLDERS).getKey(key);
      const file = store(FILES).getKey(key);
      const childFolders = store(FOLDERS).count(childrenOf(path));
      const childFiles = store(FILES).count(childrenOf(path));
      childFiles.onsuccess = () => {
        if (!folder.result && !file.result) return fail(notFound(path));
        if (!options?.recursive && childFolders.result + childFiles.result > 0) {
          return fail(new DOMException(`Folder is not empty: "${path}"`, 'InvalidModificationError'));
        }
        for (const each of [store(FOLDERS), store(FILES)]) {
          each.delete(key);
          each.delete(childrenOf(path));
          each.delete(deeperThan(path));
        }
      };
    });
  }

  private folder(name: string): BrowserFolder {
    return new BrowserFolder(this.db, name, joinPath(this.path, name));
  }

  /** Fails unless `name` exists in `wanted`; adds it with `initial` when that is given. */
  private find(name: string, wanted: StoreName, other: StoreName, initial?: true | StoredFile): Promise<void> {
    const key = [this.path, name];
    const path = joinPath(this.path, name);
    if (name === '' || name === '.' || name === '..' || name.includes('/')) {
      return Promise.reject(new TypeError(`Name is not allowed: "${name}"`));
    }
    return transact<void>(this.db, initial ? 'readwrite' : 'readonly', (store, _done, fail) => {
      const clash = store(other).getKey(key);
      const existing = store(wanted).getKey(key);
      existing.onsuccess = () => {
        if (clash.result) fail(wrongKind(path));
        else if (existing.result) return;
        else if (initial) store(wanted).put(initial, key);
        else fail(notFound(path));
      };
    });
  }
}

class BrowserFile implements FileHandle {
  readonly kind = 'file' as const;

  constructor(private readonly db: IDBDatabase, readonly name: string, private readonly parent: string) {}

  async getFile(): Promise<File> {
    const stored = await transact<StoredFile | undefined>(this.db, 'readonly', (store, done) => {
      const request = store(FILES).get([this.parent, this.name]);
      request.onsuccess = () => done(request.result as StoredFile | undefined);
    });
    if (!stored) throw notFound(joinPath(this.parent, this.name));
    return new File([stored.data], this.name, { lastModified: stored.modified });
  }

  async createWritable(): Promise<{ write(data: string | Blob | ArrayBuffer | Uint8Array): Promise<void>; close(): Promise<void> }> {
    const parts: BlobPart[] = [];
    return {
      write: async (data) => { parts.push(data as BlobPart); },
      close: async () => {
        const data = await new Blob(parts).arrayBuffer();
        await transact<void>(this.db, 'readwrite', (store) => {
          store(FILES).put({ data, modified: Date.now() } satisfies StoredFile, [this.parent, this.name]);
        });
      },
    };
  }
}

export async function openBrowserFolder(): Promise<BrowserFolder> {
  const db = await openDb();
  // Asks the browser not to evict the notes when the disk fills up. It may refuse, and the notes still work.
  navigator.storage?.persist().catch((err: unknown) => console.warn(`MarkdownVibez: ${(err as Error).message}`));
  return new BrowserFolder(db, 'Browser notes', '');
}
