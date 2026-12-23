import { expect, test } from "@playwright/test";
import { did } from "@campusnav/data/demo";
import { enterDemo } from "../fixtures/student";

const BASE = "http://localhost:3000";
const SUN_0900 = new Date("2026-11-01T06:00:00Z"); // CS101 is on until 10:00, Physics I at 10:30

test("up next: the closed sheet on a phone already says where to go", async ({ page }) => {
  await page.clock.setFixedTime(SUN_0900);
  await enterDemo(page);
  await page.goto(`${BASE}/?v=2d`);
  const bar = page.getByTestId("up-next");
  await expect(bar).toContainText("Now");
  await expect(bar).toContainText("Demo Introduction to Programming");
  await bar.getByRole("link", { name: "Go" }).click();
  await expect(page).toHaveURL(new RegExp(`/navigate\\?to=${did("eng-room-204")}`));
});

test("up next: visitors don't get one", async ({ page }) => {
  await page.clock.setFixedTime(SUN_0900);
  await enterDemo(page, {}, "visitor");
  await page.goto(`${BASE}/?v=2d`);
  await expect(page.getByRole("searchbox").or(page.getByRole("combobox")).first()).toBeVisible();
  await expect(page.getByTestId("up-next")).toHaveCount(0);
});

test("ask: answers what's next, free rooms and a typed question", async ({ page }) => {
  await page.clock.setFixedTime(SUN_0900);
  await enterDemo(page);
  await page.goto(`${BASE}/assistant`);
  await page.getByRole("button", { name: "What's next?" }).click();
  await expect(page.getByTestId("ask-reply").last()).toContainText("Demo Physics I");
  await page.getByRole("button", { name: "Any free rooms?" }).click();
  await expect(page.getByTestId("ask-reply").last()).toContainText("Free now, by the timetable");
  await page.getByLabel("Ask", { exact: true }).fill("where is the nearest toilet");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByTestId("ask-reply").last()).toContainText("Set where you are");
});

test("ask: a question typed in the map search is handed over", async ({ page }) => {
  await page.clock.setFixedTime(SUN_0900);
  await enterDemo(page);
  await page.goto(`${BASE}/?v=2d`);
  await page.getByRole("combobox").first().fill("what is next");
  await page.getByTestId("search-ask").click();
  await expect(page.getByTestId("ask-reply")).toHaveCount(1);
  await expect(page.getByTestId("ask-reply")).toContainText("Demo Physics I");
});

test("ask: visitors are asked to verify instead of seeing a timetable", async ({ page }) => {
  await enterDemo(page, {}, "visitor");
  await page.goto(`${BASE}/assistant?q=${encodeURIComponent("what's next")}`);
  await expect(page.getByTestId("ask-reply")).toContainText("Verify your student email");
});

test("find me: shows a dot only after a tap and keeps the position on the phone", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: BASE });
  await context.setGeolocation({ longitude: 44.0249512, latitude: 36.1438765 });
  await enterDemo(page);
  await page.goto(`${BASE}/?v=map`);
  await expect(page.getByTestId("real-map")).toBeVisible();
  await expect(page.getByTestId("gps-dot")).toHaveCount(0);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url() + (r.postData() ?? "")));
  await page.getByTestId("find-me").click();
  await expect(page.getByTestId("gps-dot")).toBeVisible();
  await expect(page.getByTestId("gps-note")).toContainText("Never sent or saved");
  expect(urls.filter((u) => u.includes("36.1438765"))).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("36.1438765");
});

test("find me: explains what to do when location is blocked", async ({ page, context }) => {
  await context.clearPermissions();
  await enterDemo(page);
  await page.goto(`${BASE}/?v=map`);
  await page.getByTestId("find-me").click();
  await expect(page.getByTestId("gps-note")).toContainText(/Location is off|Couldn't get your location/);
});

test("poll: one tap, once per phone", async ({ page }) => {
  await enterDemo(page);
  await page.goto(`${BASE}/?v=2d`);
  await page.getByRole("button", { name: "Expand" }).or(page.locator(".cn-sidepanel > button")).first().click();
  await page.getByTestId("poll").getByRole("button", { name: "Finding rooms" }).click();
  await expect(page.getByTestId("poll")).toContainText("Thanks");
  await page.reload();
  await expect(page.locator(".cn-sidepanel")).toBeVisible();
  await expect(page.getByTestId("poll")).toHaveCount(0);
});
