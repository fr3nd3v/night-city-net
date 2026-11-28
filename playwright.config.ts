import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',testMatch:'**/*.spec.ts',timeout:35_000,workers:1,
  use:{...devices['Desktop Chrome'],launchOptions:process.env.NCN_CHROMIUM?{executablePath:process.env.NCN_CHROMIUM}:undefined}
});
