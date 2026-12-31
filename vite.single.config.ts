import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const FILE = 'halawat-alnakha-erp.html';

/** Moves the script, the stylesheet and the icon inside the page, because a browser does not load them from disk. */
function singleFile(): Plugin {
  return {
    name: 'single-file',
    enforce: 'post',
    // After Vite's own step that fills in the addresses of lazily loaded parts.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('index.html is missing from the build');
        let html = String(page.source);
        const inline = (tag: RegExp, content: string) => {
          if (!tag.test(html)) throw new Error(`nothing in index.html matches ${tag}`);
          html = html.replace(tag, () => content);
        };
        for (const [name, item] of Object.entries(bundle)) {
          if (item.type === 'chunk') {
            // "</script" or "<!--" inside the code would end the tag early.
            const code = item.code.replace(/<(\/script|!--)/gi, '\\x3C$1');
            inline(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/, `<script type="module">${code}</script>`);
          } else if (name.endsWith('.css')) {
            inline(/<link rel="stylesheet"[^>]*>/, `<style>${String(item.source)}</style>`);
          } else if (name !== 'index.html') {
            throw new Error(`${name} would stay outside the single file`);
          }
          delete bundle[name];
        }
        const icon = readFileSync(new URL('./public/favicon.svg', import.meta.url)).toString('base64');
        inline(/href="\.\/favicon\.svg"/, `href="data:image/svg+xml;base64,${icon}"`);
        // A file on a disk is not put on a home screen
        inline(/ *<link rel="apple-touch-icon"[^>]*>\n/, '');
        inline(/ *<link rel="manifest"[^>]*>\n/, '');
        this.emitFile({ type: 'asset', fileName: FILE, source: html });
      },
    },
  };
}

// The whole app as one page that opens with a double click and works offline: npm run build:single
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react(), singleFile()],
  build: {
    outDir: 'dist-single',
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
