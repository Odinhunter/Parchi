import { expect, test } from "@playwright/test";
import { watchForErrors } from "./helpers";

test("Lakshmi's tests over time: one HbA1c line across two labs, each result opens its paper", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");

  // From the Records tab.
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await page.getByRole("button", { name: /Tests over time/ }).click();
  await expect(page.getByRole("heading", { name: "Sugar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kidney and salts" })).toBeVisible();

  // Three reports, two labs, two printed names: one test.
  await page.getByRole("button", { name: /^HbA1c/ }).click();
  await expect(page.getByRole("heading", { name: /HbA1c/ })).toBeVisible();
  await expect(page.getByText("Lower than last time")).toBeVisible();
  await expect(page.getByText("Range printed on the report: 4.0 - 5.6")).toBeVisible();
  const results = page.getByRole("button", { name: /Open the paper/ });
  await expect(results).toHaveCount(3);
  await expect(page.getByText("Printed as Glycosylated Haemoglobin")).toBeVisible();

  // The oldest result opens the March paper from the other lab; Back returns here.
  await results.last().click();
  await expect(page.getByText("Name on the paper: Smt. Lakshmi Sharma")).toBeVisible();
  await expect(page.getByText("City Care Pathology, Jaipur", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: /HbA1c/ })).toBeVisible();

  // Tapping the newest point on the chart opens the September paper.
  await page.locator("svg rect[class*=tap]").last().click();
  await expect(page.getByText(/Sample Diagnostics Lab/).first()).toBeVisible();
  await expect(page.getByLabel("Date on the paper")).toHaveValue("2026-09-02");
  await page.getByRole("button", { name: "Back" }).click();

  // Medicines saved since the first result, with the caption; an unclear name stays flagged.
  await expect(page.getByRole("heading", { name: "Medicines saved since 14 Mar 2026" })).toBeVisible();
  await expect(page.getByText(/does not know when a medicine was stopped/)).toBeVisible();
  await expect(page.locator("li", { hasText: "Metformin" }).getByText("Please check")).toBeVisible();

  // Related tests sit together: fasting sugar is in the same group.
  await page.getByRole("button", { name: /^Fasting Blood Glucose/ }).click();
  await expect(page.getByRole("button", { name: /Open the paper/ })).toHaveCount(3);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Sugar" })).toBeVisible();
  done();
});

test("Ramesh's one report shows single results, with no higher or lower", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("radio", { name: /Ramesh/ }).click();
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await page.getByRole("button", { name: /Tests over time/ }).click();
  await page.getByRole("button", { name: /^HbA1c/ }).click();
  await expect(page.getByRole("button", { name: /Open the paper/ })).toHaveCount(1);
  await expect(page.getByText(/than last time/)).toHaveCount(0);
  done();
});

test("the doctor card shows each test over time, and keeps every report that has more on it", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByText(/Over time \(high and low as printed on each report\)/i)).toBeVisible();
  await expect(page.getByText("HbA1c (%)")).toBeVisible();
  await expect(page.getByText(/6\.8 high \(14 Mar 2026\) → 7\.3 high \(20 Jun 2026\) → 7\.1 high/)).toBeVisible();
  await expect(page.getByText("Printed as: Glycosylated Haemoglobin, HbA1c")).toBeVisible();
  // March has a single creatinine result and June prints a diagnosis, so nothing is folded away.
  await expect(page.getByRole("button", { name: "Original" })).toHaveCount(3);
  await expect(page.getByRole("button", { name: /older report/ })).toHaveCount(0);
  done();
});
