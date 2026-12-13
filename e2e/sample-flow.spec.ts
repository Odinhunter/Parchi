import { expect, test } from "@playwright/test";
import { t } from "../src/i18n";
import { watchForErrors } from "./helpers";

// One phone, one language: the sample family's phone is set up in English, so
// every screen and every read-back is English. (Medicine names are English everywhere.)
const en = (key: Parameters<typeof t>[1]) => t("en-IN", key);

test("a judge with no key can run the whole sample visit", async ({ page }) => {
  const noErrors = watchForErrors(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("built by voice");
  await page.getByRole("button", { name: "Try with a sample family" }).first().click();

  // Home: the family, with Lakshmi picked.
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Today’s medicines for Lakshmi" })).toBeVisible();
  const family = page.getByRole("radiogroup", { name: "Who is this visit for?" });
  await expect(family.getByRole("radio")).toHaveCount(4);
  await expect(family.getByRole("radio", { name: /Lakshmi/ })).toHaveAttribute("aria-checked", "true");

  // The doctor "speaks" (a recording plays), then the sample prescription.
  await page.getByRole("button", { name: "Record a visit", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: en("useSamplePhoto") }).click();

  // The read-back, in the phone's language (English), with the unclear name flagged.
  await expect(page.getByRole("heading", { name: "Check Lakshmi’s visit" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Amlodipine", { exact: true })).toBeVisible();
  await expect(page.getByText("Metformin", { exact: true })).toBeVisible();
  await expect(page.getByText(en("pleaseCheck")).first()).toBeVisible();
  // No Hindi anywhere on an English phone.
  await expect(page.locator('[lang="hi"]')).toHaveCount(0);

  await page.getByRole("button", { name: en("saveVisit") }).click();
  // The saved moment names who it was saved for, and offers to hear it again.
  await expect(page.getByRole("status").filter({ hasText: "Saved for Lakshmi" })).toBeVisible();
  await expect(page.getByRole("button", { name: en("hearSummary") })).toBeVisible();

  // Medicines: mark one taken, and it stays taken after a reload.
  // Saved: the Doctor card is offered first; Back home, then Medicines.
  await expect(page.getByRole("button", { name: en("showDoctorCard") })).toBeVisible();
  await page.getByRole("button", { name: en("backHome") }).click();
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  await expect(page.getByRole("heading", { name: en("tab.medicines"), level: 1 })).toBeVisible();
  const takeButtons = page.getByRole("button", { name: /^Mark as taken: / });
  // Count only once the whole day's list is drawn.
  await expect(page.getByText("Amlodipine 5 mg", { exact: true })).toBeVisible();
  const before = await takeButtons.count();
  expect(before).toBeGreaterThan(0);
  await takeButtons.last().click();
  await expect(takeButtons).toHaveCount(before - 1);

  await page.reload();
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  await expect(page.getByRole("heading", { name: en("tab.medicines"), level: 1 })).toBeVisible();
  await expect(takeButtons).toHaveCount(before - 1);

  // Doctor card: always in English.
  await page.getByRole("button", { name: en("tab.doctor"), exact: true }).click();
  await expect(page.getByText("Lakshmi Sharma").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("name unclear, check prescription")).toBeVisible();

  // Ramesh's card shows his own earlier visit, not Lakshmi's.
  // Whose card: the chip in the title bar drops down the family list.
  await page.getByRole("button", { name: /Whose card/ }).click();
  await page.getByRole("radio", { name: /Ramesh/ }).click();
  await expect(page.getByText("Ramesh Sharma").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Fever and cough").first()).toBeVisible();

  noErrors();
});

test("a direct link opens the sample family inside the app, with no clicks", async ({ page }) => {
  const noErrors = watchForErrors(page);

  await page.goto("/app?sample=1");
  await expect(page.getByRole("heading", { name: "Today’s medicines for Lakshmi" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Who is this visit for?" }).getByRole("radio")).toHaveCount(4);
  // The link is tidied away, so a reload or a shared screenshot shows the plain address.
  await expect(page).toHaveURL(/\/app$/);

  await page.getByRole("button", { name: /Medicines/ }).click();
  await expect(page.getByRole("button", { name: /Mark as taken: Metformin/ }).first()).toBeVisible();

  noErrors();
});

test("the read-back asks before Back throws the visit away", async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("button", { name: "Record a visit", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.locator("[class*=footer] button").first().click();
  await expect(page.getByRole("heading", { name: "Check Lakshmi’s visit" })).toBeVisible({ timeout: 10_000 });

  // Back first asks; keeping it stays on the read-back.
  await page.locator("header button").first().click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toBeVisible();
  await ask.getByRole("button").first().click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Check Lakshmi’s visit" })).toBeVisible();

  // Discarding goes home without saving.
  await page.locator("header button").first().click();
  await page.getByRole("alertdialog").getByRole("button").last().click();
  await expect(page.getByRole("heading", { name: "Today’s medicines for Lakshmi" })).toBeVisible();
  noErrors();
});

test("a tick is drawn once, not again when Medicines is reopened", async ({ page }) => {
  await page.goto("/app?sample=1");
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  await page.getByRole("button", { name: /^Mark as taken: / }).first().click();
  const tick = page.getByRole("img", { name: /Taken/ }).first();
  await expect(tick).toBeVisible();
  // Leave and come back after the moment has passed: the tick is already drawn, not animated.
  await page.waitForTimeout(1600);
  await page.getByRole("button", { name: en("tab.home") }).click();
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  const animation = await page.getByRole("img", { name: /Taken/ }).first().evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe("none");
});

test("an unclear name can be checked against the paper, the tag goes, and the doctor still sees it was unclear", async ({ page }) => {
  const noErrors = watchForErrors(page);
  const shots = process.env.CAPTURE_DIR;
  if (shots) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/app?sample=1");
  await page.getByRole("button", { name: "Medicines", exact: true }).click();

  // "Please check" opens the sheet with the prescription photo.
  await page.getByRole("button", { name: en("pleaseCheck") }).first().click();
  const sheet = page.getByRole("dialog", { name: en("checkTitle") });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("img")).toBeVisible();
  if (shots) await page.waitForTimeout(600);
  if (shots) await page.screenshot({ path: `${shots}/check-sheet.png` });

  // Yes: the tag goes from every Metformin row, and stays gone after a reload.
  await sheet.getByRole("button", { name: en("checkYes") }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: en("pleaseCheck") })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Medicines", exact: true }).click();
  await expect(page.getByRole("heading", { name: en("tab.medicines"), level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: en("pleaseCheck") })).toHaveCount(0);
  await expect(page.getByText(en("checkedTag"), { exact: true })).toHaveCount(0);
  if (shots) await page.waitForTimeout(600);
  if (shots) await page.screenshot({ path: `${shots}/check-medicines.png` });

  // The doctor card keeps the doubt, with the family's check beside it.
  await page.getByRole("button", { name: en("tab.doctor"), exact: true }).click();
  await expect(page.getByText(/name unclear on photo; family checked the paper/)).toBeVisible();
  if (shots) await page.waitForTimeout(600);
  if (shots) await page.screenshot({ path: `${shots}/check-doctor.png`, fullPage: true });
  if (shots) {
    await page.getByRole("heading", { name: "Visits" }).last().evaluate((el) => el.scrollIntoView());
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/check-doctor-visits.png` });
  }

  noErrors();
});

test("Home names whose day it is, keeps an unclear name to check, and a dose marked taken can be undone", async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto("/app?sample=1");
  await expect(page.getByRole("heading", { name: "Today’s medicines for Lakshmi" })).toBeVisible();
  await expect(page.getByText("Visit over? Let the doctor record Lakshmi’s plan.", { exact: true })).toBeVisible();

  // Switching person changes whose day it is and whose visit gets recorded.
  await page.getByRole("radio", { name: /Ramesh/ }).click();
  await expect(page.getByRole("heading", { name: "Today’s medicines for Ramesh" })).toBeVisible();
  await expect(page.getByText("Visit over? Let the doctor record Ramesh’s plan.", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /Lakshmi/ }).click();

  // Taken, then Undo: the dose comes back as not taken.
  const next = page.getByRole("region", { name: en("nextDose") });
  await expect(next).toContainText("Metformin");
  // The unclear name has its own amber row, which opens the check.
  await page.getByRole("button", { name: en("checkNameOne") }).click();
  await expect(page.getByRole("dialog", { name: en("checkTitle") })).toBeVisible();
  await page.keyboard.press("Escape");
  await next.getByRole("button", { name: /^Mark as taken: Metformin/ }).click();
  await expect(page.getByRole("button", { name: /^Undo: / })).toBeVisible();
  await page.getByRole("button", { name: /^Undo: / }).click();
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  await expect(next).toContainText("Metformin");

  noErrors();
});
