export interface PermissionDescriptorLike {
  mode: 'read' | 'readwrite';
}

export interface PermissionHandle {
  queryPermission?: (descriptor?: PermissionDescriptorLike) => Promise<PermissionState>;
  requestPermission?: (descriptor?: PermissionDescriptorLike) => Promise<PermissionState>;
}

interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  const pickerWindow = window as PickerWindow;
  return typeof pickerWindow.showDirectoryPicker === 'function';
}

export async function pickDirectory(): Promise<FileSystemDirectoryHandle> {
  const pickerWindow = window as PickerWindow;
  if (!pickerWindow.showDirectoryPicker) {
    throw new Error('This browser does not support opening folders');
  }
  return pickerWindow.showDirectoryPicker({ mode: 'readwrite' });
}

const BROWSER_FOLDER = 'Browser notes';

/** A folder in the browser's private storage, for computers whose policy blocks folders on disk. */
export async function openBrowserFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const folder = await root.getDirectoryHandle(BROWSER_FOLDER, { create: true });
  // Asks the browser not to evict the notes when the disk fills up; it may refuse.
  await navigator.storage.persist();
  return folder;
}

export async function isBrowserFolder(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const root = await navigator.storage.getDirectory();
  return (await root.resolve(handle)) !== null;
}

export async function ensureWritePermission(handle: FileSystemDirectoryHandle): Promise<'granted' | 'prompt' | 'denied'> {
  const permissionHandle = handle as FileSystemDirectoryHandle & PermissionHandle;
  if (typeof permissionHandle.queryPermission !== 'function') return 'granted';
  const state = await permissionHandle.queryPermission({ mode: 'readwrite' });
  return state;
}

export async function requestWritePermission(handle: FileSystemDirectoryHandle): Promise<'granted' | 'prompt' | 'denied'> {
  const permissionHandle = handle as FileSystemDirectoryHandle & PermissionHandle;
  if (typeof permissionHandle.requestPermission !== 'function') return 'granted';
  return permissionHandle.requestPermission({ mode: 'readwrite' });
}
