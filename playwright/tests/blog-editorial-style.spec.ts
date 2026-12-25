/// <reference lib="dom" />
import { expect, test } from "../fixtures";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];

const WHITE = "rgb(255, 255, 255)";
// Opaque, with every channel dark: black or near-black.
const BLACK = /^rgb\(([0-3]?\d), ([0-3]?\d), ([0-3]?\d)\)$/;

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
  test("AC-1: /blog is black on white with a self-hosted Source Serif 4 headline", async ({
    page,
  }) => {
    const fontUrls: string[] = [];
    page.on("response", (response) => {
      if (response.request().resourceType() === "font" && response.ok())
        fontUrls.push(response.url());
    });
    await openBlog(page, 1440);
    const headline = page.locator("#blog-posts h5").first();

    await expect(page.locator("body")).toHaveCSS("background-color", WHITE);
    await expect(page.locator("#blog")).toHaveCSS("background-image", "none");
    await expect(page.locator("#blog h1")).toHaveCSS("color", BLACK);
    await expect(headline).toHaveCSS("color", BLACK);
    await expect(page.locator("#blog-posts p").first()).toHaveCSS(
      "color",
      BLACK,
    );
    await expect(headline).toHaveCSS(
      "font-family",
      /^"?Source Serif 4 Variable/,
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.fonts].some(
            (font) =>
              font.family.includes("Source Serif 4 Variable") &&
              font.status === "loaded",
          ),
        ),
      )
      .toBe(true);
    const origin = new URL(page.url()).origin;
    expect(
      fontUrls.filter(
        (url) => url.startsWith(origin) && url.includes("source-serif-4"),
      ),
    ).not.toEqual([]);
  });

  test("AC-1: a 500 shows the error in black on white, with no stories or page buttons", async ({
    page,
  }) => {
    await page.route("**/api/blog", (route) => route.fulfill({ status: 500 }));
    await page.goto("/blog");
    const error = page.getByText(
      "Error loading blog posts: Request failed with status 500",
    );

    await expect(error).toBeVisible();
    await expect(error).toHaveCSS("color", BLACK);
    await expect(page.locator("body")).toHaveCSS("background-color", WHITE);
    await expect(page.locator("#blog article")).toHaveCount(0);
    await expect(page.locator("#blog button")).toHaveCount(0);
  });

  test("AC-2: at 1440 px Post 1 leads, 2-3 share a row, 4-6 share the next", async ({
    page,
  }) => {
    await openBlog(page, 1440);
    const [lead, two, three, four, five, six] = await boxes(page);
    const area = (await page.locator("#blog-posts").boundingBox())!;
    const near = (a: number, b: number) =>
      expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

    near(lead.x, area.x);
    near(lead.width, area.width);
    near(two.y, three.y);
    near(four.y, five.y);
    near(four.y, six.y);
    expect(two.y).toBeGreaterThanOrEqual(lead.y + lead.height - 1);
    expect(four.y).toBeGreaterThanOrEqual(two.y + two.height - 1);
    expect(three.x).toBeGreaterThanOrEqual(two.x + two.width - 1);
    expect(five.x).toBeGreaterThanOrEqual(four.x + four.width - 1);
    expect(six.x).toBeGreaterThanOrEqual(five.x + five.width - 1);
    const [leadSize, ...sizes] = await page
      .locator("#blog-posts h5")
      .evaluateAll((all) =>
        all.map((h) => parseFloat(getComputedStyle(h).fontSize)),
      );
    expect(leadSize).toBeGreaterThan(Math.max(...sizes));
  });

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
    await page.goto("/");
    await expect(page.locator("#home")).toBeVisible();
    const home = await colours(page);
    const image = await page
      .locator("#home")
      .evaluate((el) => getComputedStyle(el).backgroundImage);

    await openBlog(page, 1280);
    await expect(page.locator("body")).toHaveCSS("background-color", WHITE);
    await expect(page.locator("#nav-menu-button")).toHaveCSS(
      "background-color",
      BLACK,
    );
    await expect(page.locator("#main-footer")).toHaveCSS(
      "background-color",
      BLACK,
    );

    await page.locator("#nav-menu-button").click();
    await page.getByRole("menuitem", { name: "Home" }).click();
    await page.mouse.move(0, 500);
    await expect(page.locator("#home")).toHaveCSS("background-image", image);
    await expect.poll(() => colours(page)).toEqual(home);
  });
});
