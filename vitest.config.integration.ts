import { defineConfig } from 'vitest/config';

// Integration tests need Postgres via DATABASE_URL / DATABASE_MIGRATION_URL.
export default defineConfig({
  test: {
    include: ['src/**/*.integration.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
