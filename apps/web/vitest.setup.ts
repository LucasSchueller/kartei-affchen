import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// CI machines can be slow under load; waiting longer never weakens an assertion.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});
