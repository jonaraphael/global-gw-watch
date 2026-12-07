import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const publicDir = '.generated';

function fingerprint(content: string | Uint8Array) {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

function dataVersions(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en')).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? dataVersions(path) : [`${path} ${fingerprint(readFileSync(path))}`];
  });
}

const versionApp: Plugin = {
  name: 'version-app-assets',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      const html = bundle['index.html'];
      if (html?.type !== 'asset' || typeof html.source !== 'string') throw new Error('Missing HTML shell.');
      for (const path of ['assets/app.js', 'assets/app.css']) {
        const file = bundle[path];
        if (!file) throw new Error(`Missing bundle asset ${path}.`);
        const version = fingerprint(file.type === 'chunk' ? file.code : file.source);
        html.source = html.source.replace(`${path}"`, `${path}?v=${version}"`);
      }
    },
  },
};

export default defineConfig(({ command }) => ({
  base: process.env.BASE_PATH || '/',
  publicDir,
  define: {
    __DATA_VERSION__: JSON.stringify(command === 'build' ? fingerprint(dataVersions(join(publicDir, 'data')).join('\n')) : ''),
  },
  plugins: [versionApp],
  build: {
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        assetFileNames: (asset) => asset.name?.endsWith('.css') ? 'assets/app.css' : 'assets/[name][extname]',
      },
    },
  },
}));
