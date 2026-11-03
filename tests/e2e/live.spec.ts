import { expect, test } from "@playwright/test";

// Requires DATABASE_URL + secrets + ALLOW_DEV_LOGIN=true (see README). Skips otherwise.
test("signed-in workspace: empty state, sample import, persistence", async ({ page }) => {
  await page.goto("/welcome");
  const devForm = page.getByText("Local development sign-in");
  test.skip(!(await devForm.count()), "Dev sign-in not enabled on this server");

  const email = `e2e-${Date.now()}@test.local`;
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("Your name").fill("Robin Tester");
  await page.getByRole("button", { name: "Sign in (dev only)" }).click();
  await expect(page.getByRole("heading", { name: "Get started with Folio" })).toBeVisible();
  await expect(page.getByText("0 of 3 done")).toBeVisible();
  await expect(page.getByText("Demo mode.")).toHaveCount(0);

  await page.getByRole("button", { name: "Load sample data" }).click();
  await expect(page.getByTestId("priority-card").first()).toBeVisible();
  await expect(page.getByText("Sample", { exact: true }).first()).toBeVisible();

  const card = page.getByTestId("priority-card").filter({ hasText: "Invoice MS-2026-031" });
  await card.getByRole("button", { name: /Mark handled/ }).click();
  await expect(page.getByText(/Marked handled/)).toBeVisible();
  await page.reload();
  await page.getByText("Handled", { exact: true }).click();
  await expect(page.locator("#handled").getByRole("button", { name: /Invoice MS-2026-031/ }).first()).toBeVisible();

  await page.goto("/settings/integrations");
  await expect(page.getByText("Not connected", { exact: true }).first()).toBeVisible();
});
