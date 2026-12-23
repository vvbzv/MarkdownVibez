import '@atomic-editor/editor/styles.css';
import './markdown/markdown.css';
import 'katex/dist/katex.min.css';
import { AppShell } from './app/shell';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app root in index.html');

const shell = new AppShell(root);
void shell.start();

// Offline shell: register only on http(s); file:// single-file builds skip this.
if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js').catch((err: unknown) => {
        console.warn(`MarkdownVibez: service worker registration failed: ${(err as Error).message}`);
      });
    });
  }
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = '/manifest.webmanifest';
  document.head.append(manifest);
}


document.getElementById('boot-open-folder')?.addEventListener('click', () => shell.openFromBoot());
