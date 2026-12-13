import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests on the production build, at phone size, with no API key
 * (the way judges run it). Uses the installed Google Chrome locally; set
 * E2E_BROWSER=chromium after `npx playwright install chromium` elsewhere.
 * E2E_BASE_URL=http://127.0.0.1:3000 runs against a server already up, such as
 * `docker compose up`.
 */
const PORT = 3101;
// Point at a server that is already running (for example the Docker container) instead of building one.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: external ?? `http://127.0.0.1:${PORT}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "en-IN",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
    },
  },
  webServer: external
    ? undefined
    : {
    command: `npm run build && npx next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    // An empty key overrides any key in .env, so the app runs in sample mode,
    // and with cloud backup off, as for anyone running it without keys.
    env: { SARVAM_API_KEY: "", SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" },
  },
});
