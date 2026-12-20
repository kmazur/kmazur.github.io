import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  use: {
    baseURL: 'http://127.0.0.1:8000',
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: {
    command: 'npm run serve',
    url: 'http://127.0.0.1:8000',
    stderr: 'ignore',
  },
});
