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

/** Ticks the privacy notice's two boxes (they start unticked; no account without them). */
async function agree(page: Page) {
  await expect(page.getByRole("heading", { name: "Privacy notice" })).toBeVisible();
  await page.getByRole("checkbox", { name: /I have read this notice/ }).check();
  await page.getByRole("checkbox", { name: /I have permission from the adults/ }).check();
}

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
  await agree(a.page);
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

test("a new family needs an account; signing out backs up and clears the phone", async ({ browser }) => {
  test.skip(!live, "set CLOUD_E2E=on against a server with Supabase");
  test.setTimeout(120_000);
  const email = `parchi.e2e.new.${Date.now()}@example.com`;
  const password = "e2e-test-password-1";

  const context = await browser.newContext();
  const page = await context.newPage();
  const noErrors = watchForErrors(page);
  await page.goto("./start");
  await page.getByRole("button", { name: "Set up my family" }).click();
  await page.getByLabel("Name").fill("Asha Rao");
  await page.getByLabel("Birthday").fill("1990-07-01");
  await page.getByRole("button", { name: "Female", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Just me for now" }).click();

  // The last step is the account; there is no way past it without one.
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await agree(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });

  await openSettings(page);
  await expect(page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(`Backing up to ${email}`)).toBeVisible();

  // Signing out removes the family from this phone and goes back to onboarding.
  await page.getByRole("button", { name: "Sign out and remove records from this phone" }).click();
  await expect(page.getByText(/Papers not checked yet are not backed up and will be deleted/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out and remove", exact: true }).click();
  await expect(page).toHaveURL(/\/start/, { timeout: 30_000 });

  // Signing in brings the family back.
  await page.getByRole("button", { name: "Already use Parchi? Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });
  await openSettings(page);
  await expect(page.getByText("Asha Rao").first()).toBeVisible();
  noErrors();
  await context.close();
});

test("a family set up while the backup was unreachable is asked for an account once it is back", async ({ browser }) => {
  test.skip(!live, "set CLOUD_E2E=on against a server with Supabase");
  test.setTimeout(120_000);
  const email = `parchi.e2e.gate.${Date.now()}@example.com`;
  const password = "e2e-test-password-1";

  const context = await browser.newContext();
  const page = await context.newPage();
  const noErrors = watchForErrors(page);
  // The backup is out: setup finishes on the phone, with no account step.
  const outage = (route: import("@playwright/test").Route) => route.fulfill({ json: { sarvam: false, cloud: false } });
  await page.route("**/api/status", outage);
  await page.goto("./start");
  await page.getByRole("button", { name: "Set up my family" }).click();
  await page.getByLabel("Name").fill("Ravi Kumar");
  await page.getByLabel("Birthday").fill("1985-03-14");
  await page.getByRole("button", { name: "Male", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Just me for now" }).click();
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });

  // The backup is back: the family's records wait behind the account screen.
  await page.unroute("**/api/status", outage);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await agree(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toHaveCount(0, { timeout: 20_000 });
  await openSettings(page);
  await expect(page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  noErrors();
  await context.close();
});

test("when the backup is down, a signed-in family keeps its records and a new family can carry on", async ({ browser }) => {
  test.skip(!live, "set CLOUD_E2E=on against a server with Supabase");
  test.setTimeout(120_000);
  const email = `parchi.e2e.down.${Date.now()}@example.com`;
  const password = "e2e-test-password-1";
  const down = (route: import("@playwright/test").Route) => route.fulfill({ status: 502, json: { error: "upstream_error" } });

  // A new family at the account step while the backup is down: it can finish on the phone.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("**/api/cloud/**", down);
  await page.goto("./start");
  await page.getByRole("button", { name: "Set up my family" }).click();
  await page.getByLabel("Name").fill("Meena Shah");
  await page.getByLabel("Birthday").fill("1980-02-02");
  await page.getByRole("button", { name: "Female", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Just me for now" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await agree(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Continue on this phone for now" }).click();
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toHaveCount(0);

  // The backup is back: the account is asked for, and made.
  await page.unroute("**/api/cloud/**", down);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await agree(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await openSettings(page);
  await expect(page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });

  // Down again while signed in: the app opens on the family, shows the failure, and stays signed in.
  await page.route("**/api/cloud/**", down);
  await page.reload();
  await openSettings(page);
  await expect(page.getByText("Sync failed. Your records are safe on this phone.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Meena Shah").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Save your family's records" })).toHaveCount(0);

  // Back again: deleting the account (withdrawing consent) removes the backup and clears the phone.
  await page.unroute("**/api/cloud/**", down);
  await page.reload();
  await openSettings(page);
  await expect(page.getByText(/^Backed up at /)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Delete account and backup" }).click();
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page).toHaveURL(/\/start/, { timeout: 20_000 });
  await context.close();
});
