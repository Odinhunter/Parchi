import { expect, test } from "@playwright/test";
import { watchForErrors } from "./helpers";

/**
 * The health-history interview with no API key: every question can be
 * answered by tapping or typing, it saves as it goes, and the Doctor card
 * shows the result.
 */
test.use({ reducedMotion: "reduce" });

test("a tap-only health history reaches the doctor card and survives a reload", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  // Rohan, Lakshmi's son, is the sample family's one blank profile.
  await page.getByRole("radio", { name: /Rohan/ }).click();
  await page.getByRole("button", { name: /Rohan's health history/i }).click();
  await expect(page.getByText("0 of 6 done")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  // Not the phone holder, so it asks who is answering: Rohan himself, or Lakshmi, named as his mother.
  await expect(page.getByRole("button", { name: "Me, Lakshmi (mother)" })).toBeVisible();
  await page.getByRole("button", { name: "Rohan", exact: true }).click();
  // How the call works, before the first question.
  await expect(page.getByRole("heading", { name: "How the call works" })).toBeVisible();
  await page.getByRole("button", { name: "Start the questions" }).click();

  // Illnesses: tap two, answer the follow-ups, confirm.
  await expect(page.getByRole("heading", { name: /long-term illness/ })).toBeVisible();
  await page.getByRole("button", { name: "Sugar (diabetes)" }).click();
  await page.getByRole("button", { name: "BP", exact: true }).click();
  await page.getByRole("button", { name: "That's all" }).click();
  await expect(page.getByRole("heading", { name: "Since when?" })).toBeVisible();
  await page.getByRole("button", { name: "Over 10 years" }).click();
  await page.getByRole("button", { name: "Tablets" }).click();
  await page.getByRole("button", { name: "1 to 5 years" }).click();
  await page.getByRole("button", { name: "Don't know" }).click();
  await expect(page.getByRole("heading", { name: "Is this right?" })).toBeVisible();
  await page.getByRole("button", { name: "Remove BP" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Yes, correct" }).click();

  // Medicines by typing (no key: kept as typed).
  await expect(page.getByRole("heading", { name: /medicine every day/ })).toBeVisible();
  await page.getByRole("button", { name: "Type instead" }).click();
  await page.getByLabel("Type the answer").fill("Glycomet 500, Telma 40");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Telma 40")).toBeVisible();
  await page.getByRole("button", { name: "Yes, correct" }).click();

  // Reactions: a plain No, with Undo offered.
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText(/Saved as no/)).toBeVisible();

  // Close part-way: the hub says where to continue.
  await page.getByRole("button", { name: "Save and close" }).click();
  await expect(page.getByText("3 of 6 done")).toBeVisible();
  await expect(page.getByRole("button", { name: /Continue: Operations/ })).toBeVisible();
  await page.getByRole("button", { name: /Continue: Operations/ }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  // Family: his mother's own record is already on the phone, so it is shown; the question is still asked.
  await expect(page.getByText("Already known from the family on this phone")).toBeVisible();
  await expect(page.getByText("Mother (Lakshmi):")).toBeVisible();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await page.getByRole("button", { name: "B+", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // Everything on one screen to check; take something off, put it back, then save.
  await expect(page.getByRole("heading", { name: "Check everything" })).toBeVisible();
  await expect(page.getByText("Telma 40")).toBeVisible();
  await page.getByRole("button", { name: "Remove Telma 40" }).click();
  await expect(page.getByText("Telma 40", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("B+")).toBeVisible();
  await page.getByRole("button", { name: "All correct, save" }).click();
  await expect(page.getByRole("heading", { name: "Health history saved" })).toBeVisible();
  await page.getByRole("button", { name: "See doctor card" }).click();

  await expect(page.getByText("No known allergies")).toBeVisible();
  await expect(page.getByText("Diabetes", { exact: true })).toHaveCount(2);
  await expect(page.getByText("Telma 40")).toBeVisible();
  // His mother's diabetes comes from her own record, and his "No" means nothing else was said.
  await expect(page.getByText("Lakshmi's own record on this phone, not asked of patient").first()).toBeVisible();
  await expect(page.getByText("No other family history said")).toBeVisible();

  // Everything is on the phone: a reload keeps it.
  await page.reload();
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByText("High blood pressure", { exact: true })).toHaveCount(2);
  done();
});

test("the sample family is filled in, except Rohan", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  // Lakshmi: her own history, a checked lab report, and her age from her birthday.
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByText("58 years · Female")).toBeVisible();
  await expect(page.getByText("No known allergies")).toBeVisible();
  await expect(page.getByText("Caesarean delivery")).toBeVisible();
  await expect(page.getByText("Haemoglobin: 11.4 g/dL")).toBeVisible();
  // Aarav: told by Lakshmi.
  await page.getByRole("button", { name: /Lakshmi/ }).first().click();
  await page.getByRole("radio", { name: /Aarav/ }).click();
  await expect(page.getByText("Allergies: Peanuts (rash)")).toBeVisible();
  await expect(page.getByText("Asthalin inhaler")).toBeVisible();
  // Lakshmi answered for her grandson, and the card says who she is to him.
  await expect(page.getByText("family said (Lakshmi Sharma, grandmother)").first()).toBeVisible();
  // Rohan: blank.
  await page.getByRole("button", { name: /Aarav/ }).first().click();
  await page.getByRole("radio", { name: /Rohan/ }).click();
  await expect(page.getByText("34 years · Male")).toBeVisible();
  await expect(page.getByText("No visits recorded")).toBeVisible();
  await expect(page.getByRole("heading", { name: "From reports" })).toHaveCount(0);
  done();
});

test("Ramesh's card shows the family-reported history", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  await page.getByRole("radio", { name: /Ramesh/ }).click();
  await page.getByRole("button", { name: "Doctor card", exact: true }).click();
  await expect(page.getByText("Allergies: Sulfa drugs (rash)")).toBeVisible();
  await expect(page.getByText(/Health history: family said \(Lakshmi Sharma\)/)).toBeVisible();
  await expect(page.getByText("Cataract operation")).toBeVisible();
  done();
});

test("adding someone new can go straight into their health history", async ({ page }) => {
  const done = watchForErrors(page);
  await page.goto("/app?sample=1");
  // Home's row uses the same words as the card (Lakshmi's history is complete, so Rohan's row is shown).
  await page.getByRole("radio", { name: /Rohan/ }).click();
  await expect(page.getByRole("button", { name: /Rohan's Health History/ })).toContainText("Take a 3 minute call");

  await page.getByRole("button", { name: "Add someone" }).first().click();
  const card = page.getByRole("button", { name: /Health History/ });
  await expect(card).toBeDisabled();
  await page.getByLabel("Name").fill("Soham Sharma");
  await page.getByRole("button", { name: "Son", exact: true }).click();
  await page.getByLabel("Birthday").fill("1995-02-11");
  await page.getByRole("button", { name: "Male", exact: true }).click();
  await expect(card).toHaveAccessibleName(/Soham's Health History/);
  await card.click();

  // Saved and straight into the interview: an adult who is not the phone holder, so it asks who is answering.
  await expect(page.getByText("Who is answering?")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).first().click().catch(() => {});
  await page.goto("/app");
  await expect(page.getByRole("radio", { name: /Soham/ })).toBeVisible();
  done();
});
