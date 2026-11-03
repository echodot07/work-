import { expect, test } from "@playwright/test";

test("mobile: navigation drawer and full-screen dossier", async ({ page }) => {
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Open the demo workspace" }).click();
  await expect(page).toHaveURL(/\/attention$/);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await page.goto("/attention");
  await page.getByRole("button", { name: /Open dossier: Launch scope/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.width).toBeGreaterThan(page.viewportSize()!.width - 2);
});
