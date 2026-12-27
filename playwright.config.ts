import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  preserveOutput: 'never',
  timeout: 35_000,
  reporter: 'line',
  // 使用全新浏览器上下文，禁用跟踪和录屏，避免在测试产物里保存病例。
  use: {
    channel: 'msedge',
    headless: true,
    launchOptions: { chromiumSandbox: true },
    offline: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1600, height: 960 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
  ],
});
