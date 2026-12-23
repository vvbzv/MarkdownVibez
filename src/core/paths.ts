// Workspace-relative path helpers. Paths use `/` separators, no leading slash; root is ''.

export function splitPath(path: string): string[] {
  return path === '' ? [] : path.split('/');
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

export function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

export function joinPath(dir: string, name: string): string {
  return dir === '' ? name : `${dir}/${name}`;
}

export function isNoteName(name: string): boolean {
  return name.toLowerCase().endsWith('.md');
}

export function noteStem(name: string): string {
  return isNoteName(name) ? name.slice(0, -3) : name;
}

/** Resolve `.` and `..` segments in a workspace-relative path; null when it escapes the root. */
export function normalizePath(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join('/');
}

/** Resolve `raw` relative to workspace folder `fromDir`; null when it escapes the root. */
export function resolveRelative(fromDir: string, raw: string): string | null {
  return normalizePath(fromDir === '' ? raw : `${fromDir}/${raw}`);
}

/** Relative URL path from folder `fromDir` to file `toPath`. */
export function relativePath(fromDir: string, toPath: string): string {
  const from = splitPath(fromDir);
  const to = splitPath(toPath);
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  const parts: string[] = [];
  for (let j = i; j < from.length; j++) parts.push('..');
  for (let j = i; j < to.length; j++) parts.push(to[j]);
  return parts.join('/');
}

/** Throw a clear error naming the offending name when it cannot be used as a file or folder name. */
export function assertValidName(name: string, label = 'name'): void {
  if (name.trim() === '') {
    throw new Error(`Invalid ${label} ${JSON.stringify(name)}: name cannot be empty`);
  }
  if (name.includes('/')) {
    throw new Error(`Invalid ${label} ${JSON.stringify(name)}: name cannot contain "/"`);
  }
  if (name === '.' || name === '..') {
    throw new Error(`Invalid ${label} ${JSON.stringify(name)}: name cannot be "." or ".."`);
  }
}

/** Split `name` into stem and extension (including the dot); dotfiles have no extension. */
export function splitExtension(name: string): { stem: string; ext: string } {
  const i = name.lastIndexOf('.');
  if (i <= 0) return { stem: name, ext: '' };
  return { stem: name.slice(0, i), ext: name.slice(i) };
}

export function compareNames(a: string, b: string): number {
  const ci = a.localeCompare(b, undefined, { sensitivity: 'base' });
  if (ci !== 0) return ci;
  return a < b ? -1 : a > b ? 1 : 0;
}
