import { expect, test, type Browser, type Page } from "@playwright/test";
import { watchForErrors } from "./helpers";

/**
 * Cloud backup. Without Supabase settings (the normal test run, and anyone
 * running Parchi with no keys) Settings has no cloud section at all.
 *
 * With CLOUD_E2E=on against a server that has Supabase set up, two separate
 * browser contexts play two phones: they share nothing but the account.
 *   CLOUD_E2E=on E2E_BASE_URL=http://localhost:3000 npx playwright test e2e/cloud.spec.ts
 * It creates one throwaway account (@example.com) per run.
 */

const live = process.env.CLOUD_E2E === "on";

async function openSettings(page: Page) {
  const home = page.getByRole("button", { name: "Home", exact: true });
  if (await home.isVisible()) await home.click();
  await page.getByRole("button", { name: "Settings" }).first().click();
}

async function medicinesLeft(page: Page): Promise<number> {
  // From Settings, go back first (it has no tab bar).
  const back = page.getByRole("button", { name: "Back", exact: true });
  if (await back.isVisible()) await back.click();
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  await expect(page.getByText("Amlodipine 5 mg", { exact: true })).toBeVisible();
  // Count once the list has stopped changing (screens load in steps).
  const buttons = page.getByRole("button", { name: /^Mark as taken: / });
  let last = -1;
  for (let i = 0; i < 20; i++) {
    const n = await buttons.count();
    if (n === last) return n;
    last = n;
    await page.waitForTimeout(400);
  }
  return last;
}

async function phone(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const noErrors = watchForErrors(page);
  // Relative, so a base URL with a path (https://ishankabra.com/parchi/) works too.
  await page.goto("./app?sample=1");
  return { context, page, noErrors };
}

test("with no cloud set up, Settings has no cloud backup section", async ({ page }) => {
  test.skip(live, "this server has cloud backup on");
  await page.goto("/app?sample=1");
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Family", exact: false }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cloud backup" })).toHaveCount(0);
  // Moving phones works by PDF instead, in Settings and in onboarding.
  await expect(page.getByRole("heading", { name: "Move to another phone" })).toBeVisible();
});

test("with no cloud set up, onboarding offers the PDF import, not sign-in", async ({ page }) => {
  test.skip(live, "this server has cloud backup on");
  await page.goto("/start");
  await expect(page.getByRole("button", { name: /Import your records/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Already use Parchi? Sign in" })).toHaveCount(0);
});

test("backs up on one phone and opens the same records on another", async ({ browser }) => {
  test.skip(!live, "set CLOUD_E2E=on against a server with Supabase");
  test.setTimeout(120_000);
  const email = `parchi.e2e.${Date.now()}@example.com`;
  const password = "e2e-test-password-1";

  // Phone A: sample family, one dose taken, then back up.
  const a = await phone(browser);
  const startA = await medicinesLeft(a.page);
  await a.page.getByRole("button", { name: /^Mark as taken: / }).last().click();
  await expect(a.page.getByRole("button", { name: /^Mark as taken: / })).toHaveCount(startA - 1);
  await openSettings(a.page);
  await a.page.getByRole("button", { name: "Back up and use on another phone" }).click();
  await a.page.getByLabel("Email").fill(email);
  await a.page.getByLabel(/^Password/).fill(password);
  await a.page.getByRole("button", { name: "Create account" }).click();
  await expect(a.page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  await expect(a.page.getByText(`Backing up to ${email}`)).toBeVisible();

  // Phone B: its own sample family is replaced by the backup, including the dose taken on A.
  const b = await phone(browser);
  const startB = await medicinesLeft(b.page);
  expect(startB).toBe(startA);
  await openSettings(b.page);
  await b.page.getByRole("button", { name: "Back up and use on another phone" }).click();
  await b.page.getByLabel("Email").fill(email);
  await b.page.getByLabel(/^Password/).fill(password);
  await b.page.getByRole("button", { name: "Sign in" }).click();
  await expect(b.page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  expect(await medicinesLeft(b.page)).toBe(startA - 1);

  // A dose taken on B reaches A when A next syncs (on reopening the app).
  await b.page.getByRole("button", { name: /^Mark as taken: / }).first().click();
  await expect(b.page.getByRole("button", { name: /^Mark as taken: / })).toHaveCount(startA - 2);
  await openSettings(b.page);
  await expect(b.page.getByText("Syncing…").or(b.page.getByText(/^Backed up at /))).toBeVisible();
  await expect(b.page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  await b.page.waitForTimeout(4000);
  await expect(b.page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });

  await a.page.reload();
  await openSettings(a.page);
  await expect(a.page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => medicinesLeft(a.page), { timeout: 20_000 }).toBe(startA - 2);

  // Phone A's Settings no longer offers moving by PDF, only a copy to keep.
  await openSettings(a.page);
  await expect(a.page.getByRole("heading", { name: "Move to another phone" })).toHaveCount(0);
  await expect(a.page.getByRole("button", { name: "Download a copy (PDF)" })).toBeVisible();

  // A brand-new phone signs in during onboarding and goes straight to the family.
  const c = await browser.newContext();
  const cPage = await c.newPage();
  const cErrors = watchForErrors(cPage);
  await cPage.goto("./start");
  await cPage.getByRole("button", { name: "Already use Parchi? Sign in" }).click();
  await cPage.getByLabel("Email").fill(email);
  await cPage.getByLabel(/^Password/).fill(password);
  await cPage.getByRole("button", { name: "Sign in" }).click();
  await expect(cPage).toHaveURL(/\/app/, { timeout: 30_000 });
  expect(await medicinesLeft(cPage)).toBe(startA - 2);
  cErrors();
  await c.close();

  a.noErrors();
  b.noErrors();
  await a.context.close();
  await b.context.close();
});
