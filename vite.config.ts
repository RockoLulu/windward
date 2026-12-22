import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

// Shown in feedback, so a report can be matched to a commit.
const build = () => { try { return execSync('git log -1 --format="%h, %cs"', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'unknown'; } };

// Relative base so the build works from any sub-path on a static host.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build()) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
