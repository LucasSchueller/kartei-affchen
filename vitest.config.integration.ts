import { defineConfig } from 'vitest/config';

// Integration tests need Postgres via TEST_DATABASE_URL.
// They run strictly one after another: every suite sets the password of the
// cluster-wide role `kartei_app`, so parallel suites race (28P01 auth failures).
export default defineConfig({
  test: {
    include: ['src/**/*.integration.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    fileParallelism: false,
  },
});
