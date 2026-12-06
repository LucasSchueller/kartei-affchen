import { z } from 'zod';

// Zod 4 probes for eval with `new Function`. The server's CSP has no 'unsafe-eval', so the browser
// would report a CSP violation for the (caught) probe. This module must be imported first.
z.config({ jitless: true });
