/// <reference lib="dom" />
import { expect, test } from "../fixtures";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];
type Locator = ReturnType<Page["locator"]>;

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

// A mouse click at the element's centre: the card's link overlay covers its
// text, which locator.click() would reject.
async function clickCentre(page: Page, target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const cardText = (page: Page, title: string) =>
  page
    .locator("#blog-posts article.post")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .locator("p")
    .first();

const servePosts = (page: Page, posts: object[]) =>
  page.route("**/api/blog", (route) => route.fulfill({ json: posts }));

const sidewaysScroll = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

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

  test("AC-2: clicking the text of Post 2's card opens /blog/2", async ({
    page,
  }) => {
    await page.goto("/blog");
    await clickCentre(page, cardText(page, "Post 2"));
    await expect(page).toHaveURL("/blog/2");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Post 2");
  });

  test("AC-2: a post opened from a card low in the list starts at the top", async ({
    page,
  }) => {
    const posts = [1, 2, 3, 4, 5, 6].map((id) => ({
      id,
      title: `Post ${id}`,
      content: `Long text of post ${id}. ${"word ".repeat(800)}`,
    }));
    await servePosts(page, posts);
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto("/blog");
    const low = cardText(page, "Post 6");
    await low.evaluate((el) => el.scrollIntoView({ block: "center" }));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);

    await clickCentre(page, low);
    await expect(page).toHaveURL("/blog/6");
    await expect(page.getByText("Long text of post 6.")).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  });

  test("AC-2: browser back from a post returns to ?page=2", async ({
    page,
  }) => {
    await page.goto("/blog?page=2");
    await clickCentre(page, cardText(page, "Post 8"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Post 8");

    await page.goBack();
    await expect(page).toHaveURL("/blog?page=2");
    await expect(page.locator("#blog-posts h5").first()).toHaveText("Post 7");
  });

  test("AC-6: at 390 px the card shows four lines, the post page all of it, with no sideways scroll", async ({
    page,
  }) => {
    const content = `${"word ".repeat(300)}${"x".repeat(200)}`;
    await servePosts(page, [{ id: 1, title: "Long post", content }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/blog");
    const preview = await cardText(page, "Long post").evaluate((el) => ({
      shown: el.clientHeight,
      full: el.scrollHeight,
      line: parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(preview.shown).toBeGreaterThan(0);
    expect(preview.shown).toBeLessThanOrEqual(4 * preview.line + 1);
    expect(preview.full).toBeGreaterThan(preview.shown);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

    await page.goto("/blog/1");
    const article = page.locator("article.post-full");
    await expect(article).toContainText(content);
    const cutOff = await article.evaluate(
      (root) =>
        [root, ...root.querySelectorAll("*")].filter(
          (el) =>
            getComputedStyle(el).overflowY !== "visible" &&
            el.scrollHeight > el.clientHeight + 1,
        ).length,
    );
    expect(cutOff).toBe(0);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  });
});
