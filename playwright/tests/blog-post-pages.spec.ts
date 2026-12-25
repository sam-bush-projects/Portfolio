/// <reference lib="dom" />
import { expect, test } from "../fixtures";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];

// The pointer is moved off the Menu button so hover can't change its colours.
async function chrome(page: Page, heading: string) {
  await page.mouse.move(700, 890);
  const font = await page
    .locator(heading)
    .evaluate((el) => getComputedStyle(el).fontFamily);
  const button = await page.locator("#nav-menu-button").evaluate((el) => {
    const { color, backgroundColor } = getComputedStyle(el);
    return { color, backgroundColor };
  });
  return { font, button };
}

test.describe("blog-post-pages", () => {
  test("AC-1: /blog has the site's dark look, with six cards in two rows of three", async ({
    page,
  }) => {
    // Compared at 800 px: the site-wide restyle replaces the Menu button with a
    // top bar on desktop widths. Neither style here depends on the width.
    await page.setViewportSize({ width: 800, height: 900 });
    await page.goto("/");
    await expect(page.locator("#home h1")).toBeVisible();
    const home = await chrome(page, "#home h1");

    await page.setViewportSize({ width: 1440, height: 900 });
    const fontRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "font") fontRequests.push(request.url());
    });
    await page.goto("/blog");
    const cards = page.locator("#blog-posts article.post");
    await expect(cards).toHaveCount(6);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(24, 24, 28)",
    );
    await expect(page.locator("#blog")).toHaveCSS("background-image", "none");
    for (const card of await cards.all())
      await expect(card).toHaveCSS("background-color", "rgb(43, 43, 48)");

    const boxes = await cards.evaluateAll((all) =>
      all.map((card) => {
        const { x, y } = card.getBoundingClientRect();
        return { x: Math.round(x), y: Math.round(y) };
      }),
    );
    const [first, , , fourth] = boxes;
    expect(boxes.map((box) => box.y)).toEqual([
      ...Array(3).fill(first.y),
      ...Array(3).fill(fourth.y),
    ]);
    expect(fourth.y).toBeGreaterThan(first.y);
    for (const row of [boxes.slice(0, 3), boxes.slice(3)]) {
      expect(row[1].x).toBeGreaterThan(row[0].x);
      expect(row[2].x).toBeGreaterThan(row[1].x);
    }

    await expect(page.locator("#blog h1")).toHaveCSS(
      "color",
      "rgb(255, 255, 255)",
    );
    await expect(
      page.locator("#blog h1 span", { hasText: /^Blog$/ }),
    ).toHaveCSS("color", "rgb(238, 206, 26)");
    await page.setViewportSize({ width: 800, height: 900 });
    expect(await chrome(page, "#blog h1")).toEqual(home);
    expect(fontRequests).toEqual([]);
  });

  test("AC-1: a 500 from the API shows the error, with no cards or page buttons", async ({
    page,
  }) => {
    await page.route("**/api/blog", (route) => route.fulfill({ status: 500 }));
    await page.goto("/blog");

    await expect(
      page.getByText(
        "Error loading blog posts: Request failed with status 500",
      ),
    ).toBeVisible();
    await expect(page.locator("#blog article, #blog button")).toHaveCount(0);
  });
});
