import { defineConfig } from 'vitest/config';

// Relative base so the build works from any sub-path on a static host.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
