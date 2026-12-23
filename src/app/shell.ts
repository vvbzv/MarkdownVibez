import { exportZip, importFiles, normalizeImport, type TransferFile } from '../core/transfer';
import { openWorkspace } from '../core/workspace';
import type {
  DirHandle,
  SaveResult,
  SearchResult,
  WorkspaceApi,
  WorkspacePath,
} from '../core/types';
import type { MarkdownHost } from '../markdown/api';
import {
  confirmDialog,
  conflictDialog,
  missingNoteDialog,
  moveDialog,
  openDialog,
  promptDialog,
} from './dialogs';
import { el, icon } from './dom';
import { createEditor, runToolbarAction, type EditorController, type ToolbarAction } from './editor';
import {
  ensureWritePermission,
  pickDirectory,
  requestWritePermission,
  supportsDirectoryPicker,
} from './fsa';
import { BrowserFolder, openBrowserFolder } from './browser-folder';
import { BROWSER_NOTES, forgetWorkspace, loadRememberedWorkspace, rememberWorkspace, type RememberedWorkspace } from './idb';
import {
  applySettings,
  loadSettings,
  saveSettings,
  type EditorMode,
  type Settings,
} from './settings';
import { openSettingsDialog } from './settings-dialog';
import { parentFolder, SidebarTree } from './tree';
import { downloadBlob, transferDialog } from './transfer-dialog';

const AUTOSAVE_DELAY_MS = 800;
// Names the website when opened from one; the downloaded file and localhost use the app's name.
const PRIVACY_NOTICE = `${location.protocol === 'https:' ? location.hostname : 'MarkdownVibez'} never receives or saves your notes. They stay on this computer.`;
const MODE_LABELS: Record<EditorMode, string> = {
  live: 'Live Preview',
  source: 'Source',
  reading: 'Reading',
};

interface OpenNoteState {
  path: WorkspacePath;
  diskText: string;
  savedText: string;
  dirty: boolean;
  saveTimer: number | null;
}

interface AppElements {
  root: HTMLElement;
  topbar: HTMLElement;
  sidebar: HTMLElement;
  main: HTMLElement;
  right: HTMLElement;
  status: HTMLElement;
  modeButtons: Map<EditorMode, HTMLButtonElement>;
  workspaceName: HTMLElement;
  themeButton: HTMLButtonElement;
  sidebarButton: HTMLButtonElement;
  rightButton: HTMLButtonElement;
  sidebarToggle: HTMLButtonElement;
  searchButton: HTMLButtonElement;
  backlinksButton: HTMLButtonElement;
  settingsButton: HTMLButtonElement;
  filterInput: HTMLInputElement;
  editorHost: HTMLElement;
  toolbar: HTMLElement;
  backlinks: HTMLElement;
  noNote: HTMLElement;
  searchPanel: HTMLElement;
  searchInput: HTMLInputElement;
  searchResults: HTMLElement;
}

type SaveStatus = { kind: 'saved' } | { kind: 'saving' } | { kind: 'failed'; reason: string };

export class AppShell {
  private readonly root: HTMLElement;
  private settings: Settings;
  private elements: AppElements | null = null;
  private workspace: WorkspaceApi | null = null;
  private folder: DirHandle | null = null;
  private tree: SidebarTree | null = null;
  private editor: EditorController | null = null;
  private current: OpenNoteState | null = null;
  private saveChain: Promise<void> = Promise.resolve();
  private sidebarOpen = false;
  private rightCollapsed = false;
  private systemDarkCleanup: (() => void) | null = null;
  private onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.current || !this.current.dirty) return;
    void this.flushCurrent();
    event.preventDefault();
  };
  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') void this.flushCurrent();
  };
  private onPageHide = (): void => {
    void this.flushCurrent();
  };
  private onKeyDown = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void this.flushCurrent();
    }
  };

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    applySettings(this.settings);
    this.watchSystemTheme();
    window.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    window.addEventListener('keydown', this.onKeyDown);
  }

  /** Open the folder picker from the static boot screen in index.html. */
  openFromBoot(): void {
    void this.openFolder();
  }

  async start(): Promise<void> {
    if (!supportsDirectoryPicker()) {
      this.renderUnsupported();
      return;
    }
    this.renderLoading();
    let remembered: RememberedWorkspace | null;
    let permission: 'granted' | 'prompt' | 'denied' = 'granted';
    try {
      remembered = await loadRememberedWorkspace();
      if (remembered && remembered !== BROWSER_NOTES) permission = await ensureWritePermission(remembered);
    } catch (err) {
      this.renderEmpty(`Could not read the remembered workspace: ${(err as Error).message}`);
      return;
    }
    if (!remembered) {
      this.renderEmpty();
      return;
    }
    if (remembered === BROWSER_NOTES) {
      await this.openBrowserNotes();
      return;
    }
    if (permission === 'granted') {
      await this.mountWorkspace(remembered, { persist: false });
      return;
    }
    if (permission === 'denied') {
      this.renderEmpty(`Access to "${remembered.name}" was denied. Open the folder again to continue.`);
      return;
    }
    this.renderReopen(remembered);
  }

  destroy(): void {
    this.systemDarkCleanup?.();
    window.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    window.removeEventListener('keydown', this.onKeyDown);
    this.editor?.destroy();
  }

  // ---- boot states ----

  private clearBoot(): void {
    this.root.replaceChildren();
    this.elements = null;
    this.editor?.destroy();
    this.editor = null;
  }

  private renderLoading(message = 'Opening workspace…'): void {
    this.clearBoot();
    this.root.append(el('p', { class: 'mv-shell-loading', role: 'status' }, [message]));
  }

  private renderUnsupported(): void {
    this.clearBoot();
    this.root.append(
      el('main', { class: 'empty' }, [
        el('div', { class: 'empty-card' }, [
          icon('note', 40),
          el('h1', {}, ['Use Chrome or Edge']),
          el('p', { class: 'empty-lede' }, [
            'MarkdownVibez edits folders on your disk with the File System Access API. Switch to desktop Chrome or Edge to open a workspace.',
          ]),
        ]),
      ]),
    );
  }

  private renderEmpty(message?: string): void {
    this.clearBoot();
    const card = el('div', { class: 'empty-card' }, [
      icon('note', 40),
      el('h1', {}, ['MarkdownVibez']),
      el('p', { class: 'empty-lede' }, [
        'Edit a folder of Markdown notes in place. Saving leaves untouched text exactly as it was.',
      ]),
    ]);
    if (message) card.append(el('p', { class: 'mv-error-text', role: 'alert' }, [message]));
    const button = el('button', { type: 'button', class: 'btn btn-primary' }, ['Open folder']);
    button.addEventListener('click', () => void this.openFolder());
    const browserButton = el('button', { type: 'button', class: 'btn btn-quiet' }, ['Use browser notes']);
    browserButton.addEventListener('click', () => void this.openBrowserNotes());
    card.append(
      el('div', { class: 'mv-transfer-actions' }, [button, browserButton]),
      el('p', { class: 'mv-privacy' }, [PRIVACY_NOTICE]),
      el('p', { class: 'mv-field-hint' }, [
        'If your company blocks opening folders, browser notes keep everything inside this browser. You can import and export them.',
      ]),
    );
    this.root.append(el('main', { class: 'empty' }, [card]));
  }

  private renderReopen(handle: FileSystemDirectoryHandle): void {
    this.clearBoot();
    const reopen = el('button', { type: 'button', class: 'btn btn-primary' }, ['Reopen folder']);
    reopen.addEventListener('click', () => void this.reopenFolder(handle));
    const pick = el('button', { type: 'button', class: 'btn btn-quiet' }, ['Open another folder']);
    pick.addEventListener('click', () => void this.openFolder());
    this.root.append(
      el('main', { class: 'empty' }, [
        el('div', { class: 'empty-card' }, [
          icon('folder', 40),
          el('h1', {}, [handle.name]),
          el('p', { class: 'empty-lede' }, [
            'Your browser needs one click to let MarkdownVibez write to this folder again.',
          ]),
          el('div', { class: 'mv-dialog-actions' }, [pick, reopen]),
        ]),
      ]),
    );
    reopen.focus();
  }

  // ---- workspace lifecycle ----

  private async openFolder(): Promise<void> {
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await pickDirectory();
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        // A blocked window reports the same error as pressing Cancel, so say what to do in both cases.
        this.root.querySelector('.mv-open-hint')?.remove();
        this.root.querySelector('.empty-card')?.append(
          el('p', { class: 'mv-error-text mv-open-hint', role: 'alert' }, [
            'No folder was opened. If no window appeared, this browser is blocking it: use browser notes instead.',
          ]),
        );
        return;
      }
      this.renderEmpty(`Could not open that folder: ${(err as Error).message}`);
      return;
    }
    await this.mountWorkspace(handle, { persist: true });
  }

  private async openBrowserNotes(): Promise<void> {
    let handle: BrowserFolder;
    try {
      handle = await openBrowserFolder();
    } catch (err) {
      this.renderEmpty(`Could not open browser notes: ${(err as Error).message}`);
      return;
    }
    await this.mountWorkspace(handle, { persist: true });
    const root = this.workspace?.tree();
    if (root?.kind === 'folder' && root.children.length === 0) await this.openTransfer();
  }

  private async reopenFolder(handle: FileSystemDirectoryHandle): Promise<void> {
    const state = await requestWritePermission(handle);
    if (state !== 'granted') {
      this.renderReopen(handle);
      return;
    }
    await this.mountWorkspace(handle, { persist: false });
  }

  private async mountWorkspace(handle: FileSystemDirectoryHandle | BrowserFolder, options: { persist: boolean }): Promise<void> {
    // Every note is read before the sidebar appears, which can take a while.
    this.renderLoading(`Reading "${handle.name}". A large folder can take a few minutes…`);
    try {
      if (options.persist) await rememberWorkspace(handle instanceof BrowserFolder ? BROWSER_NOTES : handle);
    } catch (err) {
      console.warn(`MarkdownVibez: ${(err as Error).message}`);
    }
    try {
      // FileSystemDirectoryHandle differs from DirHandle only in its iterator and writable typings.
      const dir = handle as unknown as DirHandle;
      this.workspace = await openWorkspace(dir);
      this.folder = dir;
    } catch (err) {
      this.renderEmpty(`Could not open "${handle.name}": ${(err as Error).message}`);
      return;
    }
    this.buildShell();
    this.tree?.setData(this.workspace.tree(), null);
    this.setStatus({ kind: 'saved' });
  }

  // ---- shell ----

  private buildShell(): void {
    this.clearBoot();
    const workspace = this.workspace;
    if (!workspace) throw new Error('Cannot build the shell without a workspace');

    const modeButtons = new Map<EditorMode, HTMLButtonElement>();
    const seg = el('div', { class: 'mv-seg', role: 'group', 'aria-label': 'Editor mode' });
    for (const mode of ['live', 'source', 'reading'] as const) {
      const button = el('button', {
        type: 'button',
        'aria-pressed': mode === this.settings.mode ? 'true' : 'false',
      }, [MODE_LABELS[mode]]);
      button.addEventListener('click', () => this.setMode(mode));
      modeButtons.set(mode, button);
      seg.append(button);
    }

    const workspaceName = el('span', { class: 'mv-brand-name' }, [workspace.name]);
    const sidebarButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn mv-menu-btn',
      'aria-label': 'Show files',
      'aria-expanded': 'false',
    }, [icon('menu')]);
    sidebarButton.addEventListener('click', () => this.toggleSidebar());
    const brand = el('div', { class: 'mv-brand' }, [
      sidebarButton,
      el('span', { class: 'mv-brand-mark', 'aria-hidden': 'true' }, [icon('note', 20)]),
      workspaceName,
    ]);

    const status = el('span', { class: 'mv-status', role: 'status', 'aria-live': 'polite' }, ['Saved']);

    const backlinksButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Toggle backlinks',
      'aria-pressed': 'true',
    }, [icon('backlink')]);
    backlinksButton.addEventListener('click', () => this.toggleRightPanel());

    const searchButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Search all notes',
    }, [icon('search')]);
    searchButton.addEventListener('click', () => this.openSearchPanel());

    const transferButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Import, export or switch workspace',
      title: 'Import, export or switch workspace',
    }, [icon('folder')]);
    transferButton.addEventListener('click', () => void this.openTransfer());

    const settingsButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Settings',
    }, [icon('settings')]);
    settingsButton.addEventListener('click', () => void this.openSettings());

    const themeButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Switch theme',
    }, [this.themeIcon()]);
    themeButton.addEventListener('click', () => this.toggleTheme());

    const topbar = el('header', { class: 'mv-topbar' }, [
      brand,
      el('div', { class: 'mv-topbar-spacer' }),
      seg,
      status,
      el('div', { class: 'mv-topbar-spacer' }),
      el('div', { class: 'mv-topbar-group' }, [transferButton, backlinksButton, searchButton, settingsButton, themeButton]),
    ]);

    const filterInput = el('input', {
      class: 'mv-input mv-filter',
      type: 'search',
      name: 'filter',
      'aria-label': 'Filter files by name',
      placeholder: 'Filter files',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const newNoteButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'New note',
    }, [icon('plus')]);
    newNoteButton.addEventListener('click', () => void this.createNote(''));
    const newFolderButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'New folder',
    }, [icon('folderPlus')]);
    newFolderButton.addEventListener('click', () => void this.createFolder(''));
    const refreshButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn',
      'aria-label': 'Refresh from disk',
    }, [icon('refresh')]);
    refreshButton.addEventListener('click', () => void this.refreshWorkspace());

    const sidebar = el('aside', { class: 'mv-sidebar', 'aria-label': 'Files' }, [
      el('div', { class: 'mv-sidebar-head' }, [filterInput, newNoteButton, newFolderButton, refreshButton]),
    ]);
    const tree = new SidebarTree(
      {
        openNote: (path) => void this.openNote(path),
        newNote: (folder) => void this.createNote(folder),
        newFolder: (parent) => void this.createFolder(parent),
        rename: (path) => void this.renameItem(path),
        deleteItem: (path) => void this.deleteItem(path),
        moveItem: (from, to) => void this.moveItem(from, to),
        insertAttachment: (path) => this.insertAttachment(path),
      },
      { collapsed: new Set(), filter: '', activePath: null },
    );
    this.tree = tree;
    sidebar.append(tree.root, el('p', { class: 'mv-privacy mv-sidebar-foot' }, [PRIVACY_NOTICE]));
    filterInput.addEventListener('input', () => tree.setFilter(filterInput.value));

    const toolbar = el('div', { class: 'mv-toolbar', role: 'toolbar', 'aria-label': 'Formatting' });
    const addTool = (action: ToolbarAction, label: string, iconName: Parameters<typeof icon>[0]): void => {
      const button = el('button', {
        type: 'button',
        class: 'mv-tool',
        'aria-label': label,
        title: label,
      }, [icon(iconName)]);
      button.addEventListener('click', () => {
        if (this.editor) runToolbarAction(this.editor.view, action);
      });
      toolbar.append(button);
    };
    addTool('heading', 'Heading', 'heading');
    toolbar.append(el('span', { class: 'mv-toolbar-sep', 'aria-hidden': 'true' }));
    addTool('bold', 'Bold', 'bold');
    addTool('italic', 'Italic', 'italic');
    toolbar.append(el('span', { class: 'mv-toolbar-sep', 'aria-hidden': 'true' }));
    addTool('bullet', 'Bullet list', 'bulletList');
    addTool('numbered', 'Numbered list', 'orderedList');
    addTool('task', 'Task', 'task');
    toolbar.append(el('span', { class: 'mv-toolbar-sep', 'aria-hidden': 'true' }));
    addTool('link', 'Link', 'link');
    addTool('code', 'Inline code', 'code');
    addTool('codeBlock', 'Code block', 'codeBlock');
    addTool('table', 'Table', 'table');
    addTool('callout', 'Callout', 'callout');
    const modeHint = el('span', { class: 'mv-toolbar-note' }, []);
    toolbar.append(modeHint);

    // atomic-cm-editor scopes Atomic's reading-width column and light-theme variables.
    const editorHost = el('div', { class: 'mv-editor-host atomic-cm-editor', hidden: true });
    const noNote = el('div', { class: 'mv-no-note' }, [
      el('div', { class: 'mv-no-note-inner' }, [
        el('h2', {}, ['No note open']),
        el('p', {}, ['Pick a note from the sidebar, or create a new one in any folder.']),
      ]),
    ]);
    const main = el('main', { class: 'mv-main' }, [toolbar, noNote, editorHost]);

    const rightButton = el('button', {
      type: 'button',
      class: 'mv-iconbtn mv-right-toggle',
      'aria-label': 'Hide backlinks',
    }, [icon('close')]);
    rightButton.addEventListener('click', () => this.toggleRightPanel());
    const backlinks = el('div', { class: 'mv-backlinks' });
    const right = el('aside', { class: 'mv-right', 'aria-label': 'Backlinks' }, [
      el('div', { class: 'mv-panel-head' }, [
        el('span', { class: 'mv-panel-title' }, ['Backlinks']),
        rightButton,
      ]),
      backlinks,
    ]);

    const searchInput = el('input', {
      class: 'mv-input mv-search-input',
      type: 'search',
      name: 'workspaceSearch',
      'aria-label': 'Search inside all notes',
      placeholder: 'Search inside all notes',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const searchResults = el('div', { class: 'mv-search-results' });
    const closeSearch = el('button', { type: 'button', class: 'mv-iconbtn', 'aria-label': 'Close search' }, [icon('close')]);
    const searchPanel = el('section', { class: 'mv-searchpanel', 'aria-label': 'Search results', hidden: true }, [
      el('div', { class: 'mv-search-head' }, [searchInput, closeSearch]),
      searchResults,
    ]);
    closeSearch.addEventListener('click', () => this.closeSearchPanel());
    let searchTimer: number | null = null;
    searchInput.addEventListener('input', () => {
      if (searchTimer !== null) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        searchTimer = null;
        this.runSearch(searchInput.value, searchResults);
      }, 120);
    });
    searchPanel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeSearchPanel();
      }
    });

    const shell = el('div', { class: 'mv-app is-no-note' }, [topbar, sidebar, main, right, searchPanel]);
    this.root.append(shell);

    this.elements = {
      root: shell,
      topbar,
      sidebar,
      main,
      right,
      status,
      modeButtons,
      workspaceName,
      themeButton,
      sidebarButton,
      rightButton,
      sidebarToggle: rightButton,
      searchButton,
      backlinksButton,
      settingsButton,
      filterInput,
      editorHost,
      toolbar,
      backlinks,
      noNote,
      searchPanel,
      searchInput,
      searchResults,
    };

    const host: MarkdownHost = {
      currentPath: () => this.current?.path ?? '',
      resolveImage: (target) => this.resolveImage(target),
      readEmbeddedNote: (target) => this.readEmbeddedNote(target),
      noteExists: (target) => this.noteExists(target),
      suggestNotes: (query) => this.suggestNotes(query),
      openLink: (target) => void this.openWikilink(target),
      openExternal: (url) => this.openExternal(url),
    };
    this.editor = createEditor({
      parent: editorHost,
      host,
      initialMode: this.settings.mode,
      onDocChange: (text) => this.handleDocChange(text),
      onSaveShortcut: () => void this.flushCurrent(),
      onImageFile: (file) => this.saveDroppedImage(file),
    });
    this.applyModeUi();
  }

  // ---- theme and settings ----

  private themeIcon(): SVGSVGElement {
    const dark = document.documentElement.dataset.mode === 'dark';
    return icon(dark ? 'sun' : 'moon');
  }

  private watchSystemTheme(): void {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (): void => {
      applySettings(this.settings);
      this.updateThemeButton();
    };
    media.addEventListener('change', listener);
    this.systemDarkCleanup = () => media.removeEventListener('change', listener);
  }

  private updateThemeButton(): void {
    if (!this.elements) return;
    const button = this.elements.themeButton;
    button.replaceChildren(this.themeIcon());
    const dark = document.documentElement.dataset.mode === 'dark';
    button.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    button.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
  }

  private toggleTheme(): void {
    const dark = document.documentElement.dataset.mode === 'dark';
    this.settings = { ...this.settings, theme: dark ? 'light' : 'dark' };
    saveSettings(this.settings);
    applySettings(this.settings);
    this.updateThemeButton();
  }

  private async openSettings(): Promise<void> {
    const previous = this.settings;
    await openSettingsDialog({
      settings: this.settings,
      onChange: (next) => {
        this.settings = next;
        saveSettings(next);
        applySettings(next);
        // Font and width changes move line wraps, and CodeMirror can't see CSS variables change.
        this.editor?.view.requestMeasure();
        this.updateThemeButton();
      },
      onClose: () => {
        if (!this.elements) return;
        if (previous.theme !== this.settings.theme) this.updateThemeButton();
      },
    });
  }

  // ---- modes ----

  private setMode(mode: EditorMode): void {
    if (this.settings.mode === mode) return;
    this.settings = { ...this.settings, mode };
    saveSettings(this.settings);
    this.editor?.setMode(mode);
    this.applyModeUi();
    if (mode !== 'reading') this.editor?.focus();
  }

  private applyModeUi(): void {
    if (!this.elements) return;
    for (const [mode, button] of this.elements.modeButtons) {
      button.setAttribute('aria-pressed', mode === this.settings.mode ? 'true' : 'false');
    }
    const note = this.elements.toolbar.querySelector('.mv-toolbar-note');
    if (note) {
      note.textContent = this.settings.mode === 'reading' ? 'Reading mode: editing is off' : '';
    }
    for (const tool of this.elements.toolbar.querySelectorAll<HTMLButtonElement>('.mv-tool')) {
      tool.disabled = this.settings.mode === 'reading' || !this.current;
    }
  }

  private toggleSidebar(): void {
    if (!this.elements) return;
    this.sidebarOpen = !this.sidebarOpen;
    this.elements.root.classList.toggle('is-sidebar-open', this.sidebarOpen);
    this.elements.sidebarButton.setAttribute('aria-expanded', this.sidebarOpen ? 'true' : 'false');
  }

  private toggleRightPanel(): void {
    if (!this.elements) return;
    this.rightCollapsed = !this.rightCollapsed;
    this.elements.root.classList.toggle('is-right-collapsed', this.rightCollapsed);
    this.elements.rightButton.setAttribute('aria-label', this.rightCollapsed ? 'Show backlinks' : 'Hide backlinks');
    this.elements.backlinksButton.setAttribute('aria-pressed', this.rightCollapsed ? 'false' : 'true');
  }

  // ---- notes ----

  private setStatus(status: SaveStatus): void {
    if (!this.elements) return;
    const node = this.elements.status;
    node.classList.toggle('is-error', status.kind === 'failed');
    node.classList.toggle('is-saving', status.kind === 'saving');
    node.textContent = status.kind === 'saved' ? 'Saved' : status.kind === 'saving' ? 'Saving…' : `Save failed: ${status.reason}`;
  }

  private async openNote(path: WorkspacePath, line?: number): Promise<void> {
    if (!this.workspace || !this.editor || !this.elements) return;
    if (this.current?.path === path) {
      if (line !== undefined) this.editor.goToLine(line);
      return;
    }
    await this.flushCurrent();
    if (this.current && this.current.dirty) return;
    let opened;
    try {
      opened = await this.workspace.readNote(path);
    } catch (err) {
      this.showError(`Could not open "${path}": ${(err as Error).message}`);
      return;
    }
    this.current = { path, diskText: opened.diskText, savedText: opened.text, dirty: false, saveTimer: null };
    this.editor.setDoc(opened.text);
    this.editor.setMode(this.settings.mode);
    this.elements.root.classList.remove('is-no-note');
    this.elements.noNote.hidden = true;
    this.elements.editorHost.hidden = false;
    this.tree?.setActive(path);
    if (this.sidebarOpen) {
      this.sidebarOpen = false;
      this.elements.root.classList.remove('is-sidebar-open');
      this.elements.sidebarButton.setAttribute('aria-expanded', 'false');
    }
    if (this.settings.mode !== 'reading' && line === undefined) this.editor.focus();
    if (line !== undefined) this.editor.goToLine(line);
    this.applyModeUi();
    this.renderBacklinks();
    if (this.current && !this.current.dirty) this.setStatus({ kind: 'saved' });
  }

  private handleDocChange(text: string): void {
    if (!this.current) return;
    if (text === this.current.savedText) {
      this.current.dirty = false;
      if (this.current.saveTimer !== null) {
        window.clearTimeout(this.current.saveTimer);
        this.current.saveTimer = null;
      }
      return;
    }
    this.current.dirty = true;
    if (this.current.saveTimer !== null) window.clearTimeout(this.current.saveTimer);
    this.current.saveTimer = window.setTimeout(() => {
      if (this.current) this.current.saveTimer = null;
      void this.saveCurrent();
    }, AUTOSAVE_DELAY_MS);
  }

  /** Flush pending changes for the open note. Returns when the save chain is idle. */
  private async flushCurrent(): Promise<void> {
    if (!this.current) return;
    if (this.current.saveTimer !== null) {
      window.clearTimeout(this.current.saveTimer);
      this.current.saveTimer = null;
    }
    if (!this.current.dirty) {
      await this.saveChain;
      return;
    }
    await this.saveCurrent();
  }

  private saveCurrent(): Promise<void> {
    this.saveChain = this.saveChain.then(async () => {
      const note = this.current;
      if (!note || !this.editor || !this.workspace) return;
      if (!note.dirty) return;
      const text = this.editor.getDoc();
      if (text === note.savedText) {
        note.dirty = false;
        this.setStatus({ kind: 'saved' });
        return;
      }
      await this.writeNote(note, text);
    });
    return this.saveChain;
  }

  private async writeNote(note: OpenNoteState, text: string): Promise<void> {
    if (!this.workspace) return;
    this.setStatus({ kind: 'saving' });
    let result: SaveResult;
    try {
      result = await this.workspace.saveNote(note.path, text, note.diskText);
    } catch (err) {
      if (note === this.current && note.dirty) this.setStatus({ kind: 'failed', reason: (err as Error).message });
      return;
    }
    if (result.ok) {
      note.diskText = result.diskText;
      note.savedText = text;
      if (note === this.current && this.editor?.getDoc() === text) {
        note.dirty = false;
        this.setStatus({ kind: 'saved' });
      }
      this.renderBacklinks();
      return;
    }
    if (result.reason === 'changed-on-disk') {
      const choice = await conflictDialog(note.path);
      if (choice === 'mine') {
        try {
          const diskText = await this.workspace.forceSaveNote(note.path, text);
          note.diskText = diskText;
          note.savedText = text;
          if (note === this.current && this.editor?.getDoc() === text) {
            note.dirty = false;
            this.setStatus({ kind: 'saved' });
          }
          this.renderBacklinks();
        } catch (err) {
          if (note === this.current) this.setStatus({ kind: 'failed', reason: (err as Error).message });
        }
        return;
      }
      if (choice === 'theirs') {
        note.diskText = result.diskText;
        note.savedText = result.diskText;
        note.dirty = false;
        if (note === this.current && this.editor) {
          this.editor.setDoc(result.diskText);
          this.editor.setMode(this.settings.mode);
        }
        this.setStatus({ kind: 'saved' });
        this.renderBacklinks();
        return;
      }
      if (note === this.current) this.setStatus({ kind: 'failed', reason: 'changed on disk' });
      return;
    }
    // missing
    if (note === this.current) this.setStatus({ kind: 'failed', reason: `"${note.path}" is missing` });
    const again = await missingNoteDialog(note.path);
    if (!again) {
      if (note === this.current) this.setStatus({ kind: 'failed', reason: 'missing' });
      return;
    }
    try {
      await this.workspace.createNote(parentFolder(note.path), noteNameOf(note.path));
      const diskText = await this.workspace.forceSaveNote(note.path, text);
      note.diskText = diskText;
      note.savedText = text;
      if (note === this.current && this.editor?.getDoc() === text) {
        note.dirty = false;
        this.setStatus({ kind: 'saved' });
      }
      await this.refreshTree();
      this.renderBacklinks();
    } catch (err) {
      if (note === this.current) this.setStatus({ kind: 'failed', reason: (err as Error).message });
    }
  }

  // ---- tree operations ----

  private async refreshTree(): Promise<void> {
    if (!this.workspace || !this.tree) return;
    this.tree.setData(this.workspace.tree(), this.current?.path ?? null);
  }

  private async refreshWorkspace(): Promise<void> {
    if (!this.workspace) return;
    await this.flushCurrent();
    try {
      await this.workspace.refresh();
    } catch (err) {
      this.showError(`Could not refresh the workspace: ${(err as Error).message}`);
      return;
    }
    await this.refreshTree();
    if (this.current) {
      const path = this.current.path;
      try {
        const opened = await this.workspace.readNote(path);
        this.current = { path, diskText: opened.diskText, savedText: opened.text, dirty: false, saveTimer: null };
        this.editor?.setDoc(opened.text);
        this.editor?.setMode(this.settings.mode);
        this.setStatus({ kind: 'saved' });
      } catch (err) {
        this.showError(`Could not reload "${path}": ${(err as Error).message}`);
      }
    }
    this.renderBacklinks();
  }

  private async openTransfer(): Promise<void> {
    if (!this.workspace || !this.folder) return;
    try {
      const choice = await transferDialog(this.workspace.name, this.folder instanceof BrowserFolder);
      if (!choice) return;
      await this.flushCurrent();
      if (choice.kind === 'import') {
        await this.importIntoWorkspace(choice.files);
        return;
      }
      // Export and switch both need the latest edits stored first.
      if (this.current?.dirty) {
        this.showError(`"${this.current.path}" could not be saved. Fix that first, then try again.`);
        return;
      }
      if (choice.kind === 'export') {
        const date = new Date().toLocaleDateString('sv'); // sv: YYYY-MM-DD in local time
        downloadBlob(await exportZip(this.folder), `${this.workspace.name} ${date}.zip`);
        return;
      }
      await forgetWorkspace();
      this.current = null;
      this.workspace = null;
      this.folder = null;
      this.renderEmpty();
    } catch (err) {
      this.showError((err as Error).message);
    }
  }

  private async importIntoWorkspace(files: TransferFile[]): Promise<void> {
    if (!this.folder) return;
    const wanted = normalizeImport(files);
    try {
      const result = await importFiles(this.folder, wanted);
      const lines = [`Added ${result.added + result.renamed.length} of ${wanted.length} files.`];
      if (result.unchanged > 0) lines.push(`${result.unchanged} were already here.`);
      if (result.renamed.length > 0) {
        lines.push(`${result.renamed.length} had the same name as a different file, so they were added under a new name, such as "${result.renamed[0]}".`);
      }
      await openDialog({
        title: 'Import finished',
        body: [el('p', { class: 'mv-dialog-text' }, [lines.join(' ')])],
        buttons: [{ label: 'Close', value: 'close', variant: 'primary' }],
        cancelValue: 'close',
      });
    } finally {
      // A failed import can still have added some files.
      await this.refreshWorkspace();
    }
  }

  private async createNote(folder: WorkspacePath): Promise<void> {
    if (!this.workspace) return;
    const name = await promptDialog({
      title: folder === '' ? 'New note' : `New note in ${folder}`,
      label: 'Note name',
      confirmLabel: 'Create note',
      placeholder: 'Note name',
    });
    if (!name) return;
    try {
      const path = await this.workspace.createNote(folder, name);
      await this.refreshTree();
      await this.openNote(path);
    } catch (err) {
      this.showError(`Could not create "${name}": ${(err as Error).message}`);
    }
  }

  private async createFolder(parent: WorkspacePath): Promise<void> {
    if (!this.workspace) return;
    const name = await promptDialog({
      title: parent === '' ? 'New folder' : `New folder in ${parent}`,
      label: 'Folder name',
      confirmLabel: 'Create folder',
      placeholder: 'Folder name',
    });
    if (!name) return;
    try {
      await this.workspace.createFolder(parent, name);
      await this.refreshTree();
    } catch (err) {
      this.showError(`Could not create folder "${name}": ${(err as Error).message}`);
    }
  }

  private async renameItem(path: WorkspacePath): Promise<void> {
    if (!this.workspace) return;
    const leaf = path.slice(path.lastIndexOf('/') + 1);
    if (path === '') return;
    const isNote = leaf.toLowerCase().endsWith('.md');
    const base = isNote ? leaf.slice(0, -3) : leaf;
    const input = await promptDialog({
      title: isNote ? 'Rename note' : 'Rename or move',
      label: isNote ? 'Note name' : 'New path',
      initial: isNote ? base : path,
      confirmLabel: 'Continue',
    });
    if (!input) return;
    const to = isNote ? joinPath(parentFolder(path), input.toLowerCase().endsWith('.md') ? input : `${input}.md`) : normalisePath(input);
    if (to === path) return;
    await this.performMove(path, to);
  }

  private async moveItem(from: WorkspacePath, toFolder: WorkspacePath): Promise<void> {
    const leaf = from.slice(from.lastIndexOf('/') + 1);
    const to = joinPath(toFolder, leaf);
    if (to === from) return;
    await this.performMove(from, to);
  }

  private async performMove(from: WorkspacePath, to: WorkspacePath): Promise<void> {
    if (!this.workspace) return;
    await this.flushCurrent();
    let plan;
    try {
      plan = await this.workspace.planMove(from, to);
    } catch (err) {
      this.showError(`Could not plan the move: ${(err as Error).message}`);
      return;
    }
    const choice = await moveDialog(plan);
    if (!choice) return;
    const openPath = this.current?.path ?? null;
    try {
      await this.workspace.move(plan, { updateLinks: choice.updateLinks });
    } catch (err) {
      this.showError(`Could not move "${from}": ${(err as Error).message}`);
      return;
    }
    const nextOpen = await this.resolveMovedOpenPath(openPath, from, to);
    this.current = null;
    if (this.editor) this.editor.setDoc('');
    await this.refreshTree();
    if (nextOpen) await this.openNote(nextOpen);
    else this.clearOpenNote();
  }

  private async resolveMovedOpenPath(openPath: WorkspacePath | null, from: WorkspacePath, to: WorkspacePath): Promise<WorkspacePath | null> {
    if (!openPath || !this.workspace) return null;
    if (openPath === from) return to;
    if (from !== '' && openPath.startsWith(`${from}/`)) return `${to}${openPath.slice(from.length)}`;
    return openPath;
  }

  private async deleteItem(path: WorkspacePath): Promise<void> {
    if (!this.workspace || path === '') return;
    const confirmed = await confirmDialog({
      title: 'Delete from disk?',
      message: `Delete "${path}"? This removes the file from disk immediately and skips the Trash.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    const wasOpen = this.current?.path === path || (this.current?.path.startsWith(`${path}/`) ?? false);
    if (wasOpen) {
      if (this.current?.saveTimer !== null && this.current) window.clearTimeout(this.current.saveTimer);
      this.current = null;
      this.editor?.setDoc('');
      this.clearOpenNote();
    }
    try {
      await this.workspace.remove(path);
    } catch (err) {
      this.showError(`Could not delete "${path}": ${(err as Error).message}`);
      return;
    }
    await this.refreshTree();
  }

  private clearOpenNote(): void {
    if (!this.elements) return;
    this.current = null;
    this.elements.root.classList.add('is-no-note');
    this.elements.noNote.hidden = false;
    this.elements.editorHost.hidden = true;
    this.tree?.setActive(null);
    this.elements.backlinks.replaceChildren();
    this.applyModeUi();
  }

  private insertAttachment(path: WorkspacePath): void {
    if (!this.editor || !this.current) return;
    const name = path.slice(path.lastIndexOf('/') + 1);
    const view = this.editor.view;
    const { from, to } = view.state.selection.main;
    const insert = `![[${name}]]`;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } });
    this.editor.focus();
  }

  private async saveDroppedImage(file: File): Promise<string | null> {
    if (!this.workspace) return null;
    try {
      const path = await this.workspace.saveAttachment(file.name, file);
      const name = path.slice(path.lastIndexOf('/') + 1);
      void this.refreshTree();
      return name;
    } catch (err) {
      this.showError(`Could not save "${file.name}": ${(err as Error).message}`);
      return null;
    }
  }

  // ---- backlinks and search ----

  private renderBacklinks(): void {
    if (!this.elements || !this.workspace) return;
    const container = this.elements.backlinks;
    container.replaceChildren();
    if (!this.current) return;
    const hits = this.workspace.backlinks(this.current.path);
    if (hits.length === 0) {
      container.append(el('p', { class: 'mv-backlinks-empty' }, ['No other note links here yet.']));
      return;
    }
    for (const hit of hits) {
      const button = el('button', { type: 'button', class: 'mv-backlink' }, [
        el('span', { class: 'mv-backlink-note' }, [hit.path]),
        el('span', { class: 'mv-backlink-text' }, [hit.text.trim() || '(empty line)']),
      ]);
      button.addEventListener('click', () => void this.openNote(hit.path, hit.line));
      container.append(button);
    }
  }

  private openSearchPanel(): void {
    if (!this.elements) return;
    this.elements.searchPanel.hidden = false;
    this.elements.searchInput.focus();
    this.elements.searchInput.select();
    if (this.elements.searchInput.value.trim() !== '') {
      this.runSearch(this.elements.searchInput.value, this.elements.searchResults);
    }
  }

  private closeSearchPanel(): void {
    if (!this.elements) return;
    this.elements.searchPanel.hidden = true;
  }

  private runSearch(query: string, container: HTMLElement): void {
    container.replaceChildren();
    if (!this.workspace) return;
    const trimmed = query.trim();
    if (trimmed === '') {
      container.append(el('p', { class: 'mv-search-empty' }, ['Type to search inside every note in this workspace.']));
      return;
    }
    const results: SearchResult[] = this.workspace.search(trimmed);
    if (results.length === 0) {
      container.append(el('p', { class: 'mv-search-empty' }, [`No notes contain "${trimmed}".`]));
      return;
    }
    for (const result of results) {
      const group = el('div', { class: 'mv-search-group' }, [el('div', { class: 'mv-search-note' }, [result.path])]);
      for (const match of result.matches) {
        const hit = el('button', { type: 'button', class: 'mv-search-hit' }, [
          el('span', { class: 'mv-search-line' }, [`Line ${match.line}`]),
          el('span', { class: 'mv-search-text' }, [match.text.trim() || '(empty line)']),
        ]);
        hit.addEventListener('click', () => {
          this.closeSearchPanel();
          void this.openNote(result.path, match.line);
        });
        group.append(hit);
      }
      container.append(group);
    }
  }

  // ---- markdown host ----

  private async resolveImage(target: string): Promise<string | null> {
    if (!this.workspace) return null;
    const path = this.workspace.resolveLink(target, this.current?.path ?? '');
    if (!path) return null;
    try {
      return await this.workspace.attachmentUrl(path);
    } catch (err) {
      console.warn(`MarkdownVibez: could not load image "${target}": ${(err as Error).message}`);
      return null;
    }
  }

  private async readEmbeddedNote(target: string): Promise<{ path: string; text: string } | null> {
    if (!this.workspace) return null;
    const path = this.workspace.resolveLink(target, this.current?.path ?? '');
    if (!path) return null;
    try {
      const note = await this.workspace.readNote(path);
      return { path, text: note.text };
    } catch (err) {
      console.warn(`MarkdownVibez: could not read embedded note "${target}": ${(err as Error).message}`);
      return null;
    }
  }

  private noteExists(target: string): boolean {
    if (!this.workspace) return false;
    return this.workspace.resolveLink(target, this.current?.path ?? '') !== null;
  }

  private suggestNotes(query: string): { target: string; label: string; detail?: string }[] {
    if (!this.workspace) return [];
    const needle = query.toLowerCase();
    const out: { target: string; label: string; detail?: string }[] = [];
    for (const path of this.workspace.notePaths()) {
      const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
      if (needle !== '' && !name.toLowerCase().includes(needle) && !path.toLowerCase().includes(needle)) continue;
      out.push({ target: name, label: name, detail: path });
      if (out.length >= 20) break;
    }
    return out;
  }

  private async openWikilink(target: string): Promise<void> {
    if (!this.workspace) return;
    const existing = this.workspace.resolveLink(target, this.current?.path ?? '');
    if (existing) {
      await this.openNote(existing);
      return;
    }
    const bare = target.split('|')[0].split('#')[0].trim();
    if (bare === '') return;
    const name = bare.toLowerCase().endsWith('.md') ? bare : `${bare}.md`;
    const folder = parentFolder(this.current?.path ?? '');
    const confirmed = await confirmDialog({
      title: 'Create this note?',
      message: `"${bare}" does not exist. Create "${joinPath(folder, name)}" beside the current note?`,
      confirmLabel: 'Create note',
    });
    if (!confirmed) return;
    try {
      const path = await this.workspace.createNote(folder, name);
      await this.refreshTree();
      await this.openNote(path);
    } catch (err) {
      this.showError(`Could not create "${bare}": ${(err as Error).message}`);
    }
  }

  private openExternal(url: string): void {
    try {
      const parsed = new URL(url, window.location.href);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
        window.open(parsed.href, '_blank', 'noopener,noreferrer');
      } else {
        this.showError(`Blocked link with unsupported scheme: ${parsed.protocol}`);
      }
    } catch {
      this.showError(`Could not open link: ${url}`);
    }
  }

  private showError(message: string, statusReason?: string): void {
    if (statusReason) this.setStatus({ kind: 'failed', reason: statusReason });
    const dialog = el('dialog', { class: 'mv-dialog', 'aria-labelledby': 'mv-error-title' });
    const close = el('button', { type: 'button', class: 'btn btn-primary' }, ['Close']);
    const finish = (): void => {
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    close.addEventListener('click', finish);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish();
    });
    dialog.append(
      el('h2', { id: 'mv-error-title', class: 'mv-dialog-title' }, ['Something went wrong']),
      el('div', { class: 'mv-dialog-body' }, [el('p', { class: 'mv-dialog-text', role: 'alert' }, [message])]),
      el('div', { class: 'mv-dialog-actions' }, [close]),
    );
    document.body.append(dialog);
    dialog.showModal();
    close.focus();
  }
}

function noteNameOf(path: WorkspacePath): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function joinPath(folder: WorkspacePath, leaf: string): WorkspacePath {
  return folder === '' ? leaf : `${folder}/${leaf}`;
}

function normalisePath(input: string): WorkspacePath {
  return input
    .replace(/\\/g, '/')
    .split('/')
    .filter((part, index) => part !== '' && !(part === '.' || (part === '..' && index === 0)))
    .join('/');
}
