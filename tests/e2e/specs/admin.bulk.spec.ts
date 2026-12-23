import { expect, test, type Page } from "@playwright/test";

const ADMIN = "http://localhost:3001";

async function openSandbox(page: Page) {
  await page.goto(ADMIN);
  await page.evaluate(() => localStorage.clear());
  await page.goto(ADMIN);
  await page.getByRole("button", { name: "Open local sandbox" }).click();
  await expect(page.getByRole("heading", { name: "What to do next" })).toBeVisible();
}

test("opening hours are set on several buildings at once, and only on those", async ({ page }) => {
  await openSandbox(page);
  await page.goto(`${ADMIN}/buildings`);
  const row = (name: string) => page.getByRole("row", { name: new RegExp(name) });
  const libraryBefore = await row("DEMO-LIB").innerText();
  await page.getByLabel("Select Demo Engineering Building").check();
  await page.getByLabel("Select Demo Science Building").check();
  const bar = page.getByRole("region", { name: "Selected records" });
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { name: "Set opening hours" }).click();
  const panel = page.getByRole("dialog", { name: "Set opening hours" });
  await panel.getByLabel("Open on Sunday").check();
  await panel.getByRole("button", { name: "Copy Sunday to Mon–Thu" }).click();
  await panel.getByRole("button", { name: "Apply to 2" }).click();
  await expect(panel).toBeHidden();
  await expect(row("DEMO-ENG")).toContainText("5 days");
  await expect(row("DEMO-SCI")).toContainText("5 days");
  await expect(row("DEMO-ENG")).toContainText("Demo Engineering Building");
  expect(await row("DEMO-LIB").innerText()).toBe(libraryBefore);
  await expect(bar).toBeHidden();
  await page.reload();
  await expect(row("DEMO-SCI")).toContainText("5 days");
});

test("names are translated in one sheet and unsaved text is not lost silently", async ({ page }) => {
  await openSandbox(page);
  await page.goto(`${ADMIN}/buildings?names=1`);
  const sheet = page.getByRole("dialog", { name: "Translate buildings" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Also show names that are already complete").check();
  const ckb = sheet.getByLabel("Kurdish name for Demo Central Library");
  await ckb.fill("کتێبخانەی تاقیکردنەوە");
  page.once("dialog", (d) => void d.dismiss());
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(ckb).toHaveValue("کتێبخانەی تاقیکردنەوە");
  await sheet.getByRole("button", { name: "Save 1" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Edit Demo Central Library" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit Building" });
  await expect(drawer.locator('input[lang="ckb"]').first()).toHaveValue("کتێبخانەی تاقیکردنەوە");
  await expect(drawer.locator("#f-name")).toHaveValue("Demo Central Library");
  // Nothing changed, so closing asks nothing.
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("Ctrl K opens a room's record, filters narrow the list and columns sort", async ({ page }) => {
  await openSandbox(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("DEMO-CS101");
  await expect(page.getByRole("option", { name: /DEMO-CS101/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Edit Course" }).locator("#f-code")).toHaveValue("DEMO-CS101");
  await expect(page).toHaveURL(`${ADMIN}/courses`);

  await page.goto(`${ADMIN}/buildings`);
  const names = page.locator("tbody tr td:nth-child(4)");
  await page.getByRole("button", { name: /^Code/ }).click();
  const asc = await names.allInnerTexts();
  expect(asc).toEqual([...asc].sort());
  await page.getByRole("button", { name: /^Code/ }).click();
  expect(await names.allInnerTexts()).toEqual([...asc].reverse());

  await page.getByRole("button", { name: "+ New building" }).click();
  await page.locator("#f-campusId").selectOption({ index: 1 });
  await page.locator("#f-code").fill("DEMO-NEW");
  await page.locator("#f-name").fill("Demo Unplaced Hall");
  await page.getByRole("button", { name: "Save and add another" }).click();
  await expect(page.locator("#f-code")).toHaveValue("");
  await expect(page.locator("#f-campusId")).not.toHaveValue("");
  await page.keyboard.press("Escape");
  // The new building is the only one without hours.
  await page.getByRole("button", { name: /^No opening hours \(1\)/ }).click();
  await expect(page).toHaveURL(/show=no-hours/);
  await expect(page.getByRole("row", { name: /Demo Unplaced Hall/ })).toBeVisible();
  await expect(names).toHaveCount(1);
});

test("on a phone the building list fits the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSandbox(page);
  for (const p of ["", "/buildings", "/rooms", "/real-map"]) {
    await page.goto(`${ADMIN}${p}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), p).toBeLessThanOrEqual(0);
  }
  await page.goto(`${ADMIN}/buildings`);
  const wrap = page.locator(".cn-tablewrap");
  expect(await wrap.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
});
