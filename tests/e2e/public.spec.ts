import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Google requires a public homepage, privacy policy and terms to publish the OAuth app.
for (const [path, heading] of [
  ["/privacy", "Privacy policy"],
  ["/terms", "Terms of use"],
] as const) {
  test(`${path} is public, readable and accessible`, async ({ page }) => {
    await page.context().clearCookies();
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
}

test("privacy policy includes Google's Limited Use statement and deletion instructions", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByText(/Limited Use requirements/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Google API Services User Data Policy" })).toHaveAttribute("href", /api-services-user-data-policy/);
  await expect(page.getByText(/Delete your account/).first()).toBeVisible();
});

test("welcome page links to the policies", async ({ page }) => {
  await page.goto("/welcome");
  const legal = page.getByRole("navigation", { name: "Legal" });
  await expect(legal.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
  await expect(legal.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
});
