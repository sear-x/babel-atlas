// Phase 3 check scripts that need the app's own TypeScript (the real resolver). Run with
//   npx vitest run --config scripts/p3/vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['scripts/p3/**/*.p3.ts'], environment: 'node', testTimeout: 600000 } });
