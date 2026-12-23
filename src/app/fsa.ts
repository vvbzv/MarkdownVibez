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
