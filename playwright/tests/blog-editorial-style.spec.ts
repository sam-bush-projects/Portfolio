/// <reference lib="dom" />
import { expect, test } from "../fixtures";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];

async function openBlog(page: Page, width: number, count = 6) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/blog");
  await expect(page.locator("#blog-posts article.post")).toHaveCount(count);
}

const boxes = (page: Page) =>
  page.locator("#blog-posts article.post").evaluateAll((posts) =>
    posts.map((post) => {
      const { x, y, width, height } = post.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );

async function expectOneColumn(page: Page) {
  const posts = await boxes(page);
  for (const [i, post] of posts.entries()) {
    expect(Math.abs(post.x - posts[0].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(post.width - posts[0].width)).toBeLessThanOrEqual(1);
    expect(post.x + post.width).toBeLessThanOrEqual(390);
    const above = posts[i - 1];
    if (above)
      expect(post.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
  }
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow, "sideways scroll in px").toBeLessThanOrEqual(0);
}

const colours = (page: Page) =>
  page.evaluate(() => {
    const css = (selector: string) =>
      getComputedStyle(document.querySelector(selector)!);
    const pair = (selector: string) => ({
      color: css(selector).color,
      background: css(selector).backgroundColor,
    });
    return {
      page: css("body").backgroundColor,
      button: pair("#nav-menu-button"),
      footer: pair("#main-footer"),
    };
  });

test.describe("blog-editorial-style", () => {
  test("AC-3: at 390 px the 6 posts are one column with no sideways scroll", async ({
    page,
  }) => {
    await openBlog(page, 390);
    await expectOneColumn(page);
  });

  test("AC-3: at 390 px a page of 5 posts is one column too", async ({
    page,
  }) => {
    const json = [1, 2, 3, 4, 5].map((id) => ({
      id,
      title: `Post ${id}`,
      content: "A short post.",
    }));
    await page.route("**/api/blog", (route) => route.fulfill({ json }));
    await openBlog(page, 390, 5);
    await expectOneColumn(page);
  });

  test("AC-4: leaving /blog for Home restores Home's background, Menu button and footer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await page.goto("/");
    await expect(page.locator("#home")).toBeVisible();
    const home = await colours(page);
    const image = await page
      .locator("#home")
      .evaluate((el) => getComputedStyle(el).backgroundImage);

    await openBlog(page, 800);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(24, 24, 28)",
    );

    await page.locator("#nav-menu-button").click();
    await page.getByRole("menuitem", { name: "Home" }).click();
    await page.mouse.move(0, 500);
    await expect(page.locator("#home")).toHaveCSS("background-image", image);
    await expect.poll(() => colours(page)).toEqual(home);
  });
});
