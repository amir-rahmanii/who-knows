import { expect, test } from "@playwright/test";

test("home route exposes the private room entry point", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "A fast quiz night for your group." })).toBeVisible();
  await expect(page.getByLabel("Nickname", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Room code")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create a private room" })).toBeDisabled();
});
