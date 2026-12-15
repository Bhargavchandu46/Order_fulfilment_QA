const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  // Tests share one database, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server.js',
    url: 'http://127.0.0.1:3100/api/inventory',
    reuseExistingServer: false,
    env: { PORT: '3100', DB_FILE: './data/test.db', ENABLE_TEST_RESET: '1' },
  },
});
