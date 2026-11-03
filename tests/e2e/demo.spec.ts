import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function startDemo(page: Page) {
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Open the demo workspace" }).click();
  await expect(page).toHaveURL(/\/attention$/);
}

const nowSection = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Now", exact: true }) });

test.describe("demo workspace", () => {
  test.beforeEach(async ({ page }) => startDemo(page));

  test("attention dashboard groups priorities and labels demo mode", async ({ page }) => {
    await expect(page.getByText("Demo mode.", { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Good morning, Alex/ })).toBeVisible();
    const now = nowSection(page).getByTestId("priority-card");
    await expect(now).toHaveCount(3);
    await expect(now.first()).toContainText("Why it matters");
    await expect(page.getByRole("heading", { name: "Later today" })).toBeVisible();
    await expect(page.getByText("Handled", { exact: true })).toBeVisible();
    await expect(page.getByText("Filtered out", { exact: true })).toBeVisible();
  });

  test("dossier shows explanation, summary, sources and next steps; Escape closes it", async ({ page }) => {
    await page.getByRole("button", { name: /Open dossier: Launch scope/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: /Launch scope/ })).toBeVisible();
    await expect(dialog.getByText("Why this matters")).toBeVisible();
    await expect(dialog.getByText(/Dana Reyes and Priya Shah are waiting on your reply/)).toBeVisible();
    await expect(dialog.getByText("Quoted from the records (no AI)")).toBeVisible();
    await expect(dialog.getByRole("region", { name: "Messages" })).toBeVisible();
    await expect(dialog.getByRole("region", { name: "Events" })).toContainText("Website launch · client call");
    await expect(dialog.getByRole("region", { name: "Tasks" })).toContainText("ACME-142");
    await dialog.getByRole("button", { name: /How Folio ranked this/ }).click();
    await expect(dialog.getByText(/Score 0\.\d+ from fixed rules/)).toBeVisible();
    await expect(page).toHaveURL(/\?d=m_/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("stage a reply, approve the exact action, and see it recorded but not sent", async ({ page }) => {
    await page.getByRole("button", { name: /Open dossier: Launch scope/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Draft reply" }).click();
    await dialog.getByRole("button", { name: "Start from template" }).click();
    await expect(dialog.getByLabel("To", { exact: true })).toHaveValue("dana@acmestudio.com");
    await dialog.getByLabel("Message", { exact: true }).fill("Hi Dana — agreed. Core pages Friday, analytics in phase two.\n\nAlex");
    await dialog.getByRole("button", { name: "Stage for review" }).click();
    await expect(page.getByText("Staged in your review queue. Nothing has been sent.")).toBeVisible();

    // Staging the identical reply again is caught as a duplicate.
    await dialog.getByRole("button", { name: "Draft reply" }).click();
    await dialog.getByRole("button", { name: "Start from template" }).click();
    await expect(dialog.getByLabel("Message", { exact: true })).toHaveValue(/your reply here/);
    await dialog.getByLabel("Message", { exact: true }).fill("Hi Dana — agreed. Core pages Friday, analytics in phase two.\n\nAlex");
    await dialog.getByRole("button", { name: "Stage for review" }).click();
    await expect(page.getByText(/already in your review queue/)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: /Review queue/ }).first().click();
    const item = page.getByTestId("action-item").first();
    await expect(item).toContainText("dana@acmestudio.com");
    await expect(item).toContainText("analytics in phase two");
    await expect(item).toContainText("Demo mode: approving is recorded");
    await item.getByRole("button", { name: "Approve…" }).click();
    await item.getByRole("button", { name: "Yes, approve exactly this" }).click();
    await expect(page.getByTestId("action-item").first()).toHaveAttribute("data-status", "blocked");
    await expect(page.getByText(/nothing was sent or changed/).first()).toBeVisible();

    await page.goto("/settings/audit");
    await expect(page.getByText(/Approved: Reply to dana@acmestudio.com/)).toBeVisible();
    await expect(page.getByText(/Not performed: Reply to dana@acmestudio.com/)).toBeVisible();
  });

  test("mark handled moves a card to Handled", async ({ page }) => {
    const card = nowSection(page).getByTestId("priority-card").filter({ hasText: "Invoice MS-2026-031" });
    await card.getByRole("button", { name: /Mark handled/ }).click();
    await expect(nowSection(page).getByTestId("priority-card")).toHaveCount(2);
    await page.getByText("Handled", { exact: true }).click();
    await expect(page.locator("#handled").getByRole("button", { name: /Invoice MS-2026-031/ }).first()).toBeVisible();
  });

  test("client workspace scopes every view", async ({ page }) => {
    await page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: "Bloom & Co." }).click();
    await expect(nowSection(page).getByTestId("priority-card")).toHaveCount(1);
    await expect(page.getByText("Revised SOW")).toHaveCount(0);
    await page.goto("/inbox");
    await expect(page.getByText("Launch scope")).toHaveCount(0);
    await expect(page.getByText("Invoice MS-2026-031").first()).toBeVisible();
  });

  test("command palette searches the workspace and opens a dossier", async ({ page }) => {
    await page.getByRole("button", { name: "Search and commands" }).click();
    await page.getByPlaceholder(/Search people, clients/).fill("purchase order");
    await page.getByRole("option", { name: /Invoice MS-2026-031/ }).first().click();
    await expect(page.getByRole("dialog", { name: /Invoice MS-2026-031/ })).toBeVisible();
  });

  test("assistant answers with source citations", async ({ page }) => {
    await page.goto("/assistant");
    await page.getByRole("button", { name: "What needs me today?" }).click();
    await expect(page.getByText("Sources")).toBeVisible();
    await expect(page.getByText(/AI answers are turned off/)).toBeVisible();
  });

  test("integrations never show demo accounts as connected", async ({ page }) => {
    await page.goto("/settings/integrations");
    await expect(page.getByText("You're in demo mode")).toBeVisible();
    await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);
    const soon = page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Coming soon" }) }).last();
    for (const name of ["Outlook", "Slack", "Jira"]) await expect(soon.getByText(new RegExp(`^${name}`)).first()).toBeVisible();
    await expect(page.getByText(/GOOGLE_CLIENT|README/)).toHaveCount(0);
  });

  test("dark theme toggles", async ({ page }) => {
    const btn = page.getByRole("button", { name: /Theme:|Switch theme/ });
    for (let i = 0; i < 3 && !(await page.locator("html.dark").count()); i++) await btn.click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  for (const path of ["/attention", "/inbox", "/calendar", "/briefing", "/approvals", "/settings/integrations"]) {
    test(`no serious accessibility violations on ${path}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    });
  }
});
