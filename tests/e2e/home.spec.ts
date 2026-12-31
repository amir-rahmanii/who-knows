import { expect, test } from "@playwright/test";

test("entry dialogs validate nicknames, normalize codes and restore focus", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "WhoKnows?" })).toBeVisible();
  const create = page.getByRole("button", { name: "Create room" });
  await create.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Create room" })).toBeDisabled();
  await dialog.getByLabel("Nickname").fill("Alex");
  await expect(dialog.getByRole("button", { name: "Create room" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await page.getByText("Join room").click();
  await dialog.getByLabel("Room code").fill("۰۰۴۲۰۷");
  await expect(dialog.getByLabel("Room code")).toHaveValue("004207");
  await dialog.getByLabel("Nickname").fill("Alex");
  await expect(dialog.getByRole("button", { name: "Join room" })).toBeEnabled();
});
