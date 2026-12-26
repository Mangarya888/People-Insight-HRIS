import { z } from 'zod';

// Disable Zod v4 eval/new Function JIT compilation probes so strict CSP
// (script-src 'self' without 'unsafe-eval') triggers zero DevTools CSP issues.
z.config({ jitless: true });
