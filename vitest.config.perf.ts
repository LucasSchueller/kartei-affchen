import { defineConfig } from 'vitest/config';

// Timing-sensitive tests. Run serially after the parallel unit run (see root `test`).
export default defineConfig({
  test: {
    include: ['src/**/*.perf.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    fileParallelism: false,
  },
});
