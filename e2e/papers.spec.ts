import { expect, test } from "@playwright/test";
import { watchForErrors } from "./helpers";

test("Ramesh's checked lab report is on the doctor card, with its original", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("radio", { name: /Ramesh/ }).click();
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByRole("heading", { name: "From reports" })).toBeVisible();
  await expect(page.getByText("HbA1c: 7.8 %")).toBeVisible();
  await expect(page.getByText("high for printed range").first()).toBeVisible();
  await expect(page.getByText("Range on report: 4.0 - 5.6")).toBeVisible();
  await expect(page.getByText(/Diagnosis on paper: Type 2 diabetes/)).toBeVisible();
  await page.getByRole("button", { name: "Original" }).click();
  await expect(page.getByRole("img", { name: "Test report photo" })).toBeVisible();
  done();
});

test("a photo is saved on the phone at once, kept after a reload, refused twice, and can be deleted", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  // A real JPEG to add: a picture of the page itself.
  const photo = await page.screenshot({ type: "jpeg", quality: 80 });

  await page.getByRole("radio", { name: /Rohan/ }).click();
  await page.getByRole("button", { name: /Rohan's health history/i }).click();
  await page.getByRole("button", { name: /Old papers/ }).click();
  await expect(page.getByText("No papers yet.")).toBeVisible();

  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "report.jpg", mimeType: "image/jpeg", buffer: photo });
  // One photo opens its paper. No key here, so it is saved and waits to be read.
  await expect(page.getByText("Reading needs a connection to the server", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Add another page")).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText(/^Paper added/)).toBeVisible();
  await expect(page.getByText("Saved on this phone", { exact: true })).toBeVisible();

  // The same photo again is refused.
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "again.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByRole("alert").filter({ hasText: "This is already saved." })).toBeVisible();

  // The doctor card says a paper is waiting for the family to check.
  await page.reload();
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByText("1 more paper not yet checked by the family")).toBeVisible();

  // Kept after the reload; delete asks once more.
  await page.getByRole("button", { name: "Home" }).first().click();
  await page.getByRole("button", { name: /Rohan's health history/i }).click();
  await expect(page.getByRole("button", { name: /Old papers/ })).toContainText("1 saved");
  await page.getByRole("button", { name: /Old papers/ }).click();
  await page.getByText(/^Paper added/).click();
  await page.getByRole("button", { name: "Delete this paper" }).click();
  await page.getByRole("button", { name: "Tap again to delete it" }).click();
  await expect(page.getByText("No papers yet.")).toBeVisible();
  done();
});

test("a PDF becomes one paper with a page per PDF page, and only the first 6 are kept", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("radio", { name: /Rohan/ }).click();
  await page.getByRole("button", { name: /Rohan's health history/i }).click();
  await page.getByRole("button", { name: /Old papers/ }).click();
  await expect(page.getByText("Choose photo or PDF")).toBeVisible();

  // A made-up 7-page lab report (scripts/make-test-pdf.py), drawn on the phone by pdf.js.
  await page.locator('input[type="file"][multiple]').setInputFiles("e2e/fixtures/lab-report.pdf");
  await expect(page.getByText("This PDF has 7 pages. Only the first 6 were kept.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /View photo · Page \d of 6/ })).toHaveCount(6);
  // The pages are the PDF; no extra photo pages are added to it.
  await expect(page.getByText("Add another page")).toHaveCount(0);
  // Page 1 was drawn, not left blank: its image has real size.
  const first = page.getByRole("button", { name: "View photo · Page 1 of 6" }).locator("img");
  await expect.poll(() => first.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(1000);

  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("Saved on this phone · 6 pages")).toBeVisible();

  // The same PDF again is refused; a file that is not really a PDF is refused too.
  await page.locator('input[type="file"][multiple]').setInputFiles("e2e/fixtures/lab-report.pdf");
  await expect(page.getByRole("alert").filter({ hasText: "This is already saved." })).toBeVisible();
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByRole("alert").filter({ hasText: "That file couldn't be opened." })).toBeVisible();
  done();
});

test("the Records tab adds a report, and Back returns to Records", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  const photo = await page.screenshot({ type: "jpeg", quality: 80 });
  await page.getByRole("radio", { name: /Rohan/ }).click();
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await page.getByRole("button", { name: /Add a report/ }).click();
  await expect(page.getByText("No papers yet.")).toBeVisible();

  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "report.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByText("Add another page")).toBeVisible();
  // The paper, then its list, then Records again.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("No papers yet.")).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: /Add a report/ })).toContainText("1 saved");
  done();
});
