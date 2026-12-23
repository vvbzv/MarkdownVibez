import { defineConfig, type Plugin } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Fills public/sw.js's precache list with every built file so the app works offline after one visit. */
function precachePlugin(): Plugin {
  let files: string[] = [];
  let outDir = 'dist';
  return {
    name: 'markdownvibez-precache',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      files = Object.keys(bundle).filter((name) => name !== 'index.html'); // cached as '/'
    },
    async writeBundle() {
      const swPath = join(outDir, 'sw.js');
      const source = await readFile(swPath, 'utf8');
      const urls = ['/', ...files.map((name) => `/${name}`), '/manifest.webmanifest', '/icon.svg', '/icon-maskable.svg'];
      const version = createHash('sha256').update(urls.join('\n')).digest('hex').slice(0, 12);
      const placeholder = "const PRECACHE = ['/'];\nconst CACHE_NAME = 'markdownvibez-dev';";
      if (!source.includes(placeholder)) throw new Error(`Precache placeholder not found in ${swPath}`);
      await writeFile(swPath, source.replace(placeholder, `const PRECACHE = ${JSON.stringify(urls)};\nconst CACHE_NAME = 'markdownvibez-${version}';`));
    },
  };
}

/**
 * @atomic-editor/editor's index also re-exports its React wrapper, which
 * imports react/jsx-runtime although the app never uses React. Resolve that
 * import to an inert stub so the unused export tree-shakes away.
 */
function noReactPlugin(): Plugin {
  const stubId = '\0markdownvibez-react-stub';
  return {
    name: 'markdownvibez-no-react',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'react/jsx-runtime' || id === 'react') return stubId;
      return null;
    },
    load(id) {
      if (id !== stubId) return null;
      return 'export const jsx = () => { throw new Error("React is not available in MarkdownVibez"); }; export const jsxs = jsx; export const Fragment = "Fragment"; export const useEffect = () => {}; export const useRef = (v) => ({ current: v }); export const useMemo = (f) => f(); export const useCallback = (f) => f; export const useState = (v) => [v, () => {}]; export default {};';
    },
  };
}

export default defineConfig(({ mode }) => {
  const test = {
    environment: 'node' as const,
    server: { deps: { inline: [/@atomic-editor/] } },
  };
  if (mode === 'single') {
    return {
      plugins: [noReactPlugin(), viteSingleFile()],
      // The single file runs from file://, where service workers and the manifest do not apply.
      publicDir: false,
      build: {
        outDir: 'dist-single',
        emptyOutDir: true,
        target: 'es2022',
        license: { fileName: 'licenses.md' },
      },
      test,
    };
  }
  return {
    plugins: [noReactPlugin(), precachePlugin()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
    },
    test,
  };
});
