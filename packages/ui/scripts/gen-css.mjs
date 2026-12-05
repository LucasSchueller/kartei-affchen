// Writes src/theme.css from the token source. Run via `pnpm --filter @kartei/ui gen:css`.
import { writeFileSync } from 'node:fs';
import { themeCss } from '../dist/css.js';

writeFileSync(new URL('../src/theme.css', import.meta.url), themeCss());
