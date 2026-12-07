import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
    // Server tests run in real time over sockets and share the CI runner's cores
    // with the long vehicle QA and bot-match files, so 5 s is too tight to start a
    // server, connect and play 2.5 s. Assertions, not timeouts, judge them.
    testTimeout: 15000,
  },
});
