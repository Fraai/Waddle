// Browser tests against the built Worker in `wrangler dev`, once per look: the duck and BRAND=fraai.
import { defineConfig } from '@playwright/test';

const PORTS = { waddle: 8796, fraai: 8797 };
const serve = (name, port, extra = '') => ({
  command: `node -e "require('node:fs').rmSync('.wrangler/e2e-${name}', { recursive: true, force: true })" && npx wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e-${name} && npx wrangler d1 execute DB --local --persist-to .wrangler/e2e-${name} --file e2e/seed.sql && npx wrangler dev -c dist/server/wrangler.json --port ${port} --inspector-port ${port + 1000} --persist-to .wrangler/e2e-${name} --var JWT_SECRET:e2e-only-secret-of-32-characters-or-more --var ALLOWED_EMAIL_DOMAIN:example.com --var AUTH_GITHUB_ID:e2e-github-id --var AUTH_GITHUB_SECRET:e2e-github-secret ${extra}`,
  url: `http://localhost:${port}/login`,
  timeout: 120_000,
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce',
    ...(process.env.CHROMIUM_PATH && { launchOptions: { executablePath: process.env.CHROMIUM_PATH } }),
  },
  projects: Object.entries(PORTS).map(([name, port]) => ({ name, use: { baseURL: `http://localhost:${port}` } })),
  webServer: [serve('waddle', PORTS.waddle), serve('fraai', PORTS.fraai, '--var BRAND:fraai')],
});
