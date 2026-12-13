import { mkdirSync } from "node:fs";
import path from "node:path";
import { test, type Page } from "@playwright/test";

/**
 * Screenshots of every screen at phone size, for design review. Skipped in the
 * normal test run; run with CAPTURE_DIR=<folder> npx playwright test capture.
 * Each step is best effort: a screen that cannot be reached is reported and
 * skipped, so one change does not stop the whole set.
 */
const dir = process.env.CAPTURE_DIR;

test.skip(!dir, "set CAPTURE_DIR to take review screenshots");
test.use({ reducedMotion: "reduce" });

async function shot(page: Page, name: string, fullPage = false) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(dir as string, `${name}.png`), fullPage });
}

async function attempt(name: string, step: () => Promise<void>) {
  try {
    await step();
  } catch (err) {
    console.warn(`[capture] skipped ${name}: ${err instanceof Error ? err.message.split("\n")[0] : err}`);
  }
}

const footerButton = (page: Page, n = 0) => page.locator("[class*=footer] button").nth(n);

test("capture every screen", async ({ page, browser }) => {
  test.setTimeout(180_000);
  mkdirSync(dir as string, { recursive: true });

  await attempt("landing", async () => {
    await page.goto("/");
    await shot(page, "00-landing", true);
  });

  // Onboarding, in a fresh browser so there is no family yet.
  const fresh = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const ob = await fresh.newPage();
  await attempt("onboarding", async () => {
    await ob.goto("/start");
    await shot(ob, "01-onboarding-first");
    await ob.getByRole("button", { name: /Set up my family/ }).first().click();
    await shot(ob, "02-onboarding-second");
    const name = ob.getByRole("textbox").first();
    if (!(await name.isVisible().catch(() => false))) {
      await ob.getByRole("button", { name: /Next/ }).first().click();
      await shot(ob, "03-onboarding-you");
    }
    await ob.getByRole("textbox").first().fill("Ravi Kumar");
    await shot(ob, "03-onboarding-you-filled");
    await ob.getByRole("button", { name: /Next/ }).first().click();
    await shot(ob, "04-onboarding-family");
    await ob.getByRole("button", { name: /Add someone|Add/ }).first().click();
    await shot(ob, "05-onboarding-add");
  });
  await fresh.close();

  // The app, with the sample family.
  await attempt("home", async () => {
    await page.goto("/app?sample=1");
    await page.getByRole("heading", { name: "Today’s medicines for Lakshmi" }).waitFor();
    await shot(page, "10-home");
  });
  // One visit to the saved screen, then a second one to see the fix screen.
  const toConfirm = async () => {
    await page.goto("/app");
    await page.getByRole("button", { name: "Record a visit", exact: true }).click();
    await page.waitForTimeout(600);
    await shot(page, "11-listening");
    await page.getByRole("button", { name: /Done|हो गया/ }).first().click();
    await page.waitForTimeout(400);
    await shot(page, "12-photo");
    await footerButton(page).click();
    await page.getByRole("heading", { name: /Is this right|क्या यह सही है/ }).waitFor({ timeout: 15_000 });
  };
  await attempt("visit", async () => {
    await toConfirm();
    await shot(page, "13-confirm");
    await shot(page, "13-confirm-full", true);
    await footerButton(page).click();
    await page.getByRole("status").first().waitFor({ timeout: 10_000 });
    await shot(page, "15-saved");
  });
  await attempt("fix", async () => {
    await toConfirm();
    await footerButton(page, 1).click();
    await shot(page, "14-fix");
  });
  for (const [tab, name] of [
    ["Medicines", "20-medicines"],
    ["Records", "21-visits"],
    ["Doctor card", "23-doctor"],
  ] as const) {
    await attempt(name, async () => {
      await page.goto("/app");
      await page.getByRole("button", { name: tab, exact: true }).click();
      await shot(page, name);
      if (tab === "Records") {
        await page.locator("ul button").first().click();
        await shot(page, "22-visit-detail");
      }
      if (tab === "Doctor card") await shot(page, "23-doctor-full", true);
    });
  }
  await attempt("settings", async () => {
    await page.goto("/app");
    await page.getByRole("button", { name: /Settings/ }).first().click();
    await shot(page, "30-settings");
    await page.locator("ul button").first().click();
    await shot(page, "31-person-edit");
  });
});
