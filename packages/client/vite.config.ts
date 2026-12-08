import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * The game server also runs in the browser, in the Web Worker of a player who hosts a match
 * (src/host). Its Node-only imports resolve to stubs there: the code behind them (listening
 * sockets, files, the admin API, the services link) never runs in a browser.
 */
const nodeStubs = fileURLToPath(new URL('./src/host/nodeStubs.ts', import.meta.url));

export default defineConfig({
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
  resolve: {
    alias: [
      {
        find: /^(node:http|node:fs|node:crypto|ws|@spectrum\/services\/client)$/,
        replacement: nodeStubs,
      },
    ],
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: { main: 'index.html', gallery: 'gallery.html' },
    },
  },
});
