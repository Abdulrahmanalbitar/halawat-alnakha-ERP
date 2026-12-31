import { defineConfig } from 'vite';

// The company's server as one file, with nothing to install next to it but Node.
export default defineConfig({
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
  ssr: { noExternal: true },
  publicDir: false,
});
