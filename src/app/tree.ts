import type { TreeNode, WorkspacePath } from '../core/types';
import { el, icon } from './dom';

export interface TreeActions {
  openNote(path: WorkspacePath): void;
  newNote(folder: WorkspacePath): void;
  newFolder(parent: WorkspacePath): void;
  rename(path: WorkspacePath): void;
  deleteItem(path: WorkspacePath): void;
  moveItem(from: WorkspacePath, toFolder: WorkspacePath): void;
  insertAttachment(path: WorkspacePath): void;
}

export interface TreeState {
  collapsed: Set<WorkspacePath>;
  filter: string;
  activePath: WorkspacePath | null;
}

interface FlatRow {
  node: TreeNode;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

export class SidebarTree {
  readonly root: HTMLDivElement;
  private treeEl: HTMLDivElement;
  private readonly actions: TreeActions;
  private readonly state: TreeState;
  private data: Extract<TreeNode, { kind: 'folder' }> = { kind: 'folder', name: '', path: '', children: [] };
  private rows: FlatRow[] = [];
  private focusedPath: WorkspacePath | null = null;
  private dragFrom: WorkspacePath | null = null;
  private menu: HTMLDivElement | null = null;

  constructor(actions: TreeActions, state: TreeState) {
    this.actions = actions;
    this.state = state;
    this.root = el('div', { class: 'mv-tree-wrap' });
    this.treeEl = el('div', {
      class: 'mv-tree',
      role: 'tree',
      'aria-label': 'Workspace files',
      'aria-multiselectable': 'false',
      tabindex: '0',
    });
    this.root.append(this.treeEl);
    this.treeEl.addEventListener('keydown', (event) => this.onKeyDown(event));
    this.treeEl.addEventListener('click', (event) => this.onClick(event));
    this.treeEl.addEventListener('contextmenu', (event) => this.onContextMenu(event));
    this.treeEl.addEventListener('dragstart', (event) => this.onDragStart(event));
    this.treeEl.addEventListener('dragover', (event) => this.onDragOver(event));
    this.treeEl.addEventListener('dragleave', (event) => this.onDragLeave(event));
    this.treeEl.addEventListener('drop', (event) => this.onDrop(event));
    this.treeEl.addEventListener('dragend', () => this.clearDropTargets());
    document.addEventListener('click', (event) => {
      if (this.menu && !this.menu.contains(event.target as Node)) this.closeMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.closeMenu();
    });
  }

  setData(tree: TreeNode, activePath: WorkspacePath | null): void {
    if (tree.kind !== 'folder') throw new Error('Workspace tree root must be a folder');
    this.data = tree;
    this.state.activePath = activePath;
    this.render();
  }

  setActive(path: WorkspacePath | null): void {
    this.state.activePath = path;
    this.render();
  }

  setFilter(filter: string): void {
    this.state.filter = filter;
    this.render();
  }

  refresh(): void {
    this.render();
  }

  private matches(node: TreeNode, needle: string): boolean {
    if (node.name.toLowerCase().includes(needle)) return true;
    if (node.kind === 'folder') return node.children.some((child) => this.matches(child, needle));
    return false;
  }

  private flatten(nodes: TreeNode[], depth: number, needle: string, out: FlatRow[]): void {
    const ordered = [...nodes].sort((a, b) => {
      const af = a.kind === 'folder' ? 0 : 1;
      const bf = b.kind === 'folder' ? 0 : 1;
      if (af !== bf) return af - bf;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    for (const node of ordered) {
      if (needle && !this.matches(node, needle)) continue;
      const hasChildren = node.kind === 'folder' && node.children.length > 0;
      const expanded = node.kind === 'folder' && (needle !== '' || !this.state.collapsed.has(node.path));
      out.push({ node, depth, hasChildren, expanded });
      if (node.kind === 'folder' && expanded) this.flatten(node.children, depth + 1, needle, out);
    }
  }

  private render(): void {
    const needle = this.state.filter.trim().toLowerCase();
    this.rows = [];
    this.flatten(this.data.children, 1, needle, this.rows);
    this.treeEl.replaceChildren();
    if (this.rows.length === 0) {
      this.treeEl.append(el('p', { class: 'mv-tree-empty' }, [needle ? 'No files match this filter.' : 'This folder has no notes yet.']));
      return;
    }

    const tabbable = this.rows.find((r) => r.node.path === (this.focusedPath ?? this.state.activePath)) ?? this.rows[0];
    for (const row of this.rows) {
      const node = row.node;
      const isActive = node.path === this.state.activePath;
      const isFolder = node.kind === 'folder';
      const rowEl = el('div', {
        class: `mv-tree-row${isActive ? ' is-active' : ''}`,
        role: 'treeitem',
        tabindex: node.path === tabbable.node.path ? '0' : '-1',
        'aria-level': String(row.depth),
        'aria-selected': isActive ? 'true' : 'false',
        ...(isFolder ? { 'aria-expanded': row.expanded ? 'true' : 'false' } : {}),
        'data-path': node.path,
        'data-kind': node.kind,
        ...(node.kind !== 'folder' ? { draggable: 'true' } : {}),
      });
      rowEl.style.setProperty('--depth', String(row.depth));

      if (isFolder) {
        const twist = el('button', {
          type: 'button',
          class: 'mv-tree-twist',
          tabindex: '-1',
          'aria-label': row.expanded ? `Collapse ${node.name}` : `Expand ${node.name}`,
          'data-action': 'toggle',
        }, [icon(row.expanded ? 'chevronDown' : 'chevronRight', 14)]);
        rowEl.append(twist);
      } else {
        rowEl.append(el('span', { class: 'mv-tree-twist-spacer', 'aria-hidden': 'true' }));
      }

      const glyph = icon(isFolder ? 'folder' : node.kind === 'note' ? 'note' : 'attachment', 16);
      const label = el('span', { class: 'mv-tree-label' }, [isFolder ? `${node.name}/` : node.name]);
      rowEl.append(glyph, label);

      const more = el('button', {
        type: 'button',
        class: 'mv-tree-more',
        tabindex: '-1',
        'aria-label': `Actions for ${node.name}`,
        'data-action': 'menu',
      }, [icon('more', 16)]);
      rowEl.append(more);
      this.treeEl.append(rowEl);
    }
  }

  private rowFromEvent(event: Event): { rowEl: HTMLElement; node: TreeNode } | null {
    const target = event.target as HTMLElement | null;
    const rowEl = target?.closest<HTMLElement>('.mv-tree-row');
    if (!rowEl) return null;
    const path = rowEl.dataset.path;
    const node = this.findNode(this.data, path ?? '');
    if (!node) return null;
    return { rowEl, node };
  }

  private findNode(root: TreeNode, path: WorkspacePath): TreeNode | null {
    if (root.kind !== 'folder') return path === root.path ? root : null;
    if (root.path === path) return root;
    for (const child of root.children) {
      if (child.path === path) return child;
    }
    for (const child of root.children) {
      const found = this.findNode(child, path);
      if (found) return found;
    }
    return null;
  }

  private setFocus(path: WorkspacePath): void {
    this.focusedPath = path;
    for (const rowEl of this.treeEl.querySelectorAll<HTMLElement>('.mv-tree-row')) {
      rowEl.tabIndex = rowEl.dataset.path === path ? 0 : -1;
    }
    this.treeEl.querySelector<HTMLElement>(`.mv-tree-row[data-path="${cssEscape(path)}"]`)?.focus();
  }

  private toggleFolder(node: TreeNode): void {
    if (node.kind !== 'folder') return;
    if (this.state.collapsed.has(node.path)) this.state.collapsed.delete(node.path);
    else this.state.collapsed.add(node.path);
    this.focusedPath = node.path;
    this.render();
    this.setFocus(node.path);
  }

  private onClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    const row = this.rowFromEvent(event);
    if (!row) return;
    const actionEl = target?.closest<HTMLElement>('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'toggle') {
        this.toggleFolder(row.node);
        return;
      }
      if (action === 'menu') {
        // Keep this click from reaching the document listener, which would close the menu at once.
        event.stopPropagation();
        this.openMenu(row.node, actionEl);
        return;
      }
    }
    this.closeMenu();
    this.focusedPath = row.node.path;
    if (row.node.kind === 'folder') {
      this.toggleFolder(row.node);
    } else if (row.node.kind === 'note') {
      this.actions.openNote(row.node.path);
    } else {
      this.actions.insertAttachment(row.node.path);
    }
  }

  private onContextMenu = (event: MouseEvent): void => {
    const row = this.rowFromEvent(event);
    if (!row) return;
    event.preventDefault();
    this.setFocus(row.node.path);
    this.openMenu(row.node, null, event.clientX, event.clientY);
  };

  private openMenu(node: TreeNode, anchor: HTMLElement | null, x?: number, y?: number): void {
    this.closeMenu();
    const menu = el('div', { class: 'mv-menu', role: 'menu', 'aria-label': `Actions for ${node.name}` });
    const add = (label: string, run: () => void, iconName?: Parameters<typeof icon>[0]): void => {
      const button = el('button', { type: 'button', class: 'mv-menu-item', role: 'menuitem' }, [
        ...(iconName ? [icon(iconName, 16)] : []),
        el('span', {}, [label]),
      ]);
      button.addEventListener('click', () => {
        this.closeMenu();
        run();
      });
      menu.append(button);
    };
    if (node.kind === 'folder') {
      add('New note', () => this.actions.newNote(node.path), 'plus');
      add('New folder', () => this.actions.newFolder(node.path), 'folderPlus');
      add('Rename', () => this.actions.rename(node.path), 'edit');
      add('Delete', () => this.actions.deleteItem(node.path), 'trash');
    } else if (node.kind === 'note') {
      add('Open', () => this.actions.openNote(node.path), 'note');
      add('Rename or move', () => this.actions.rename(node.path), 'edit');
      add('Delete', () => this.actions.deleteItem(node.path), 'trash');
    } else {
      add('Rename or move', () => this.actions.rename(node.path), 'edit');
      add('Delete', () => this.actions.deleteItem(node.path), 'trash');
    }
    document.body.append(menu);
    this.menu = menu;
    const rect = anchor ? anchor.getBoundingClientRect() : null;
    const left = x ?? (rect ? rect.left : 0);
    const top = y ?? (rect ? rect.bottom + 4 : 0);
    menu.style.setProperty('--menu-x', `${Math.min(left, window.innerWidth - 200)}px`);
    menu.style.setProperty('--menu-y', `${Math.min(top, window.innerHeight - 220)}px`);
    menu.querySelector<HTMLElement>('.mv-menu-item')?.focus();
  }

  private closeMenu(): void {
    if (this.menu) {
      this.menu.remove();
      this.menu = null;
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.mv-menu')) return;
    const rowEl = target?.closest<HTMLElement>('.mv-tree-row');
    const path = rowEl?.dataset.path ?? this.rows[0]?.node.path;
    if (path === undefined) return;
    const index = this.rows.findIndex((r) => r.node.path === path);
    if (index < 0) return;
    const row = this.rows[index];
    const move = (nextIndex: number): void => {
      const next = this.rows[Math.max(0, Math.min(nextIndex, this.rows.length - 1))];
      if (next) {
        this.focusedPath = next.node.path;
        this.setFocus(next.node.path);
      }
    };

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        move(0);
        break;
      case 'End':
        event.preventDefault();
        move(this.rows.length - 1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (row.node.kind === 'folder') {
          if (!row.expanded) this.toggleFolder(row.node);
          else if (row.hasChildren) move(index + 1);
        }
        break;
      case 'ArrowLeft': {
        event.preventDefault();
        if (row.node.kind === 'folder' && row.expanded) {
          this.toggleFolder(row.node);
        } else {
          for (let i = index - 1; i >= 0; i--) {
            if (this.rows[i].depth < row.depth) {
              move(i);
              break;
            }
          }
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        this.focusedPath = row.node.path;
        if (row.node.kind === 'folder') this.toggleFolder(row.node);
        else if (row.node.kind === 'note') this.actions.openNote(row.node.path);
        else this.actions.insertAttachment(row.node.path);
        break;
      }
      case 'F2':
        event.preventDefault();
        this.actions.rename(row.node.path);
        break;
      case 'Delete':
      case 'Backspace':
        event.preventDefault();
        this.actions.deleteItem(row.node.path);
        break;
      case 'ContextMenu': {
        event.preventDefault();
        this.openMenu(row.node, rowEl ?? null);
        break;
      }
    }
  }

  private onDragStart(event: DragEvent): void {
    const row = this.rowFromEvent(event);
    if (!row) {
      event.preventDefault();
      return;
    }
    this.dragFrom = row.node.path;
    event.dataTransfer?.setData('text/plain', row.node.path);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    row.rowEl.classList.add('is-dragging');
  }

  private dropTarget(event: DragEvent): HTMLElement | null {
    const target = event.target as HTMLElement | null;
    const rowEl = target?.closest<HTMLElement>('.mv-tree-row');
    if (!rowEl || rowEl.dataset.kind !== 'folder') return null;
    return rowEl;
  }

  private onDragOver(event: DragEvent): void {
    if (!this.dragFrom) return;
    const rowEl = this.dropTarget(event);
    if (!rowEl) return;
    const toFolder = rowEl.dataset.path ?? '';
    if (toFolder === parentFolder(this.dragFrom) || this.dragFrom === toFolder) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.clearDropTargets();
    rowEl.classList.add('is-drop-target');
  }

  private onDragLeave(event: DragEvent): void {
    const rowEl = this.dropTarget(event);
    rowEl?.classList.remove('is-drop-target');
  }

  private onDrop(event: DragEvent): void {
    if (!this.dragFrom) return;
    const rowEl = this.dropTarget(event);
    this.clearDropTargets();
    if (!rowEl) return;
    const from = this.dragFrom;
    this.dragFrom = null;
    const toFolder = rowEl.dataset.path ?? '';
    if (toFolder === parentFolder(from) || from === toFolder) return;
    event.preventDefault();
    this.actions.moveItem(from, toFolder);
  }

  private clearDropTargets(): void {
    for (const el of this.treeEl.querySelectorAll('.is-drop-target, .is-dragging')) {
      el.classList.remove('is-drop-target', 'is-dragging');
    }
  }
}

export function parentFolder(path: WorkspacePath): WorkspacePath {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function cssEscape(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/["\\]/g, '\\$&');
}
