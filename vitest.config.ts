import { defineConfig } from 'vitest/config';

// Root config for editor integration and `vitest` runs from the repo root.
// Package scripts use vitest.config.unit.ts / vitest.config.integration.ts.
export default defineConfig({
  test: {
    include: ['{packages,apps}/*/src/**/*.test.ts'],
    exclude: ['**/*.integration.test.ts', '**/node_modules/**', '**/dist/**'],
  },
});
