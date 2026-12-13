import { expect, test } from "@playwright/test";
import { t } from "../src/i18n";
import { watchForErrors } from "./helpers";

const ta = (key: Parameters<typeof t>[1]) => t("ta-IN", key);

test("a new family sets up on the phone, and it is remembered", async ({ page }) => {
  const noErrors = watchForErrors(page);

  await page.goto("/");
  await page.getByRole("link", { name: "Set up my family" }).first().click();
  await expect(page).toHaveURL(/\/start$/);

  // Hello: welcome and language on one screen. Picking Tamil switches the screen to Tamil.
  await expect(page.getByRole("heading", { name: /language/ })).toBeVisible();
  await page.getByRole("button", { name: /தமிழ்/ }).click();
  await expect(page.getByRole("heading", { name: ta("onb.welcome") })).toBeVisible();
  await page.getByRole("button", { name: ta("onb.start") }).click();

  // About you: name, birthday and sex are all needed before Next works.
  await expect(page.getByRole("heading", { name: ta("onb.you") })).toBeVisible();
  const next = page.getByRole("button", { name: ta("onb.next") });
  await page.getByLabel(ta("patientName")).fill("Ravi Kumar");
  await expect(next).toBeDisabled();
  await page.getByLabel(ta("birthdayLabel")).fill("1985-03-14");
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: ta("sex.M"), exact: true }).click();
  await next.click();

  // Family: add a mother. No language question: one phone, one language.
  await expect(page.getByRole("heading", { name: ta("onb.family") })).toBeVisible();
  await page.getByRole("button", { name: ta("addPerson") }).click();
  await page.getByLabel(ta("patientName")).fill("Kamala");
  await page.getByRole("button", { name: ta("relation.mother"), exact: true }).click();
  await expect(page.getByRole("button", { name: "हिन्दी" })).toHaveCount(0);
  // Birthday and sex are needed for family members too.
  const add = page.getByRole("button", { name: ta("addPerson"), exact: true });
  await expect(add).toBeDisabled();
  await page.getByLabel(ta("birthdayLabel")).fill("1956-08-20");
  await page.getByRole("button", { name: ta("sex.F"), exact: true }).click();
  await add.click();
  await expect(page.getByText("Kamala")).toBeVisible();
  await page.getByRole("button", { name: ta("onb.finish") }).click();

  // The app opens on the phone holder's card, in Tamil.
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: ta("todayFor").replace("{name}", "Ravi") })).toBeVisible();

  // Remembered after a reload; /start now goes straight to the app.
  await page.reload();
  await expect(page.getByRole("radio", { name: /Kamala/ })).toBeVisible();
  await page.goto("/start");
  await expect(page).toHaveURL(/\/app$/);

  // Home is in the phone's language (Tamil) whoever is picked, with no second language.
  await page.getByRole("radio", { name: /Kamala/ }).click();
  await expect(page.getByRole("button", { name: ta("recordVisit"), exact: true })).toBeVisible();
  await expect(page.getByText(t("hi-IN", "recordVisit"), { exact: true })).toHaveCount(0);

  // Kamala's screens are in the phone's language too (Tamil), title and tab bar included.
  await page.getByRole("button", { name: ta("tab.medicines") }).first().click();
  await expect(page.getByRole("heading", { name: ta("tab.medicines"), level: 1 })).toBeVisible();
  await expect(page.getByText(t("hi-IN", "tab.medicines"), { exact: true })).toHaveCount(0);

  noErrors();
});

test("the health-history card on About you sets up the phone holder and starts the interview", async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto("/start");
  await page.getByRole("button", { name: t("en-IN", "onb.start") }).click();

  const card = page.getByRole("button", { name: /Health History/ });
  await expect(card).toBeDisabled();
  await page.getByLabel("Name").fill("Asha Rao");
  await page.getByLabel("Birthday").fill("1990-07-01");
  await page.getByRole("button", { name: "Female", exact: true }).click();
  await expect(card).toHaveAccessibleName(/Asha's Health History/);
  await expect(card).toContainText("Take a 3 minute call");
  await card.click();

  // Straight into her interview (it opens on its short privacy note); the address bar is clean again.
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: t("en-IN", "hx.title"), exact: true })).toBeVisible();

  // The doctor card shows her exact age, with no "As of" date and no "Allergies: not asked".
  await page.goto("/app");
  await page.getByRole("button", { name: t("en-IN", "tab.doctor") }).first().click();
  const age = new Date().getFullYear() - 1990 - (new Date() < new Date(new Date().getFullYear(), 6, 1) ? 1 : 0);
  await expect(page.getByText(`${age} years · Female`)).toBeVisible();
  await expect(page.getByText(/^As of/)).toHaveCount(0);
  await expect(page.getByText("Allergies: not asked")).toHaveCount(0);
  noErrors();
});

test("the app sends someone with no family to onboarding", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/start$/);
});

test("relation and sex fill each other in, and a birthday that does not fit gets a second look", async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("button", { name: "Add someone" }).first().click();
  await page.getByLabel("Name").fill("Soham");

  // Mother already says Female.
  await page.getByRole("button", { name: "Mother", exact: true }).click();
  await expect(page.getByRole("button", { name: "Female", exact: true })).toHaveAttribute("aria-pressed", "true");
  // Male after Mother: they meant Father.
  await page.getByRole("button", { name: "Male", exact: true }).click();
  await expect(page.getByRole("button", { name: "Father", exact: true })).toHaveAttribute("aria-pressed", "true");

  // A father younger than Lakshmi (58): a second look, not a block.
  await page.getByLabel("Birthday").fill("2000-01-01");
  await expect(page.getByText("Please check the birthday: Soham would be 26, and you are 58.", { exact: false })).toBeVisible();
  await page.getByLabel("Birthday").fill("1940-01-01");
  await expect(page.getByText("Please check the birthday", { exact: false })).toHaveCount(0);

  // "Brother or sister" with Male reads "Brother", and is saved as his brother.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Brother", exact: true }).click();
  await page.getByLabel("Birthday").fill("1970-05-05");
  await page.getByRole("button", { name: "Save details" }).click();
  await page.getByRole("button", { name: "Settings" }).first().click();
  const soham = page.getByRole("button", { name: /Soham/ }).filter({ hasText: "Brother" });
  await expect(soham).toBeVisible();
  await expect(soham).not.toContainText("or sister");
  noErrors();
});
