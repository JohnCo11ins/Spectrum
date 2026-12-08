import { defineConfig } from 'vitest/config';

// The shared rules (src/shared) are plain TypeScript with no Roblox APIs, so they run in Node.
// roblox-ts arrays have `size()` where JavaScript has `length`: test/setup.ts adds it.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    environment: 'node',
  },
});
