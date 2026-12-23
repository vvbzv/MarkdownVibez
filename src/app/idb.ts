const DB_NAME = 'markdownvibez';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'workspace';

function isDirectoryHandle(value: unknown): value is FileSystemDirectoryHandle {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'directory' &&
    'values' in value &&
    typeof value.values === 'function'
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (err) {
      reject(new Error(`IndexedDB unavailable: ${(err as Error).message}`));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onerror = () => reject(new Error(`IndexedDB open failed: ${request.error?.message ?? 'unknown error'}`));
    request.onsuccess = () => resolve(request.result);
  });
}

export async function rememberWorkspace(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(`Could not remember workspace: ${tx.error?.message ?? 'unknown error'}`));
      tx.onabort = () => reject(new Error(`Remembering workspace was aborted: ${tx.error?.message ?? 'unknown error'}`));
    });
  } finally {
    db.close();
  }
}

export async function loadRememberedWorkspace(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  try {
    return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
      request.onsuccess = () => {
        const value: unknown = request.result;
        if (isDirectoryHandle(value)) resolve(value);
        else resolve(null);
      };
      request.onerror = () => reject(new Error(`Could not read remembered workspace: ${request.error?.message ?? 'unknown error'}`));
    });
  } finally {
    db.close();
  }
}

export async function forgetWorkspace(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(`Could not forget workspace: ${tx.error?.message ?? 'unknown error'}`));
    });
  } finally {
    db.close();
  }
}
