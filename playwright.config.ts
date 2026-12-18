import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'

const backendDir = path.resolve(import.meta.dirname, '..', 'backend')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: 'http://localhost:5179',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'uv run uvicorn app.main:app --host 127.0.0.1 --port 8000',
      cwd: backendDir,
      url: 'http://127.0.0.1:8000/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        DATABASE_URL: 'sqlite+aiosqlite:///./e2e_engageai.db',
        DEMO_MODE: 'true',
        ALLOWED_ORIGINS: '["http://localhost:5179","http://127.0.0.1:5179","http://localhost:5173","http://localhost:8443"]',
      },
    },
    {
      command: 'npm run dev -- --port 5179 --strictPort --bypass-lock',
      cwd: import.meta.dirname,
      url: 'http://localhost:5179',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
})
