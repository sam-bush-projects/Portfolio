/// <reference lib="dom" />
import { expect, test } from "../fixtures";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];

const WHITE = "rgb(255, 255, 255)";

const PAGES = ["/", "/about", "/work", "/contact"];
const LINKS = [
  { name: "Home", path: "/" },
  { name: "About", path: "/about" },
  { name: "Work", path: "/work" },
  { name: "Blog", path: "/blog" },
  { name: "Contact", path: "/contact" },
];

async function open(page: Page, path: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(page.locator("main h1")).toBeVisible();
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

// The text itself, not the h1's box: a main with hidden overflow can clip a
// heading without making the page scroll.
const headingTextRight = (page: Page) =>
  page.locator("main h1").evaluate((h1) => {
    const range = document.createRange();
    range.selectNodeContents(h1);
    return range.getBoundingClientRect().right;
  });

test.describe("desktop-look", () => {
  // Chrome on Android paints the strip under the page, behind the gesture bar,
  // in the body's background colour.
  for (const path of [...PAGES, "/blog", "/code-of-conduct"]) {
    test(`AC-13: ${path} at 390px has the footer's colour behind the page`, async ({
      page,
    }) => {
      await open(page, path, 390);
      for (const selector of ["body", "#main-footer"])
        await expect(page.locator(selector)).toHaveCSS(
          "background-color",
          "rgb(24, 24, 28)",
        );
    });
  }

  for (const path of PAGES) {
    test(`AC-1: ${path} is full width at 1440px and never scrolls sideways`, async ({
      page,
    }) => {
      await open(page, path, 1440);
      const main = (await page.locator("main").boundingBox())!;
      expect(main.width, "width of main in px").toBe(1440);
      expect(
        await sidewaysScroll(page),
        "sideways scroll at 1440px",
      ).toBeLessThanOrEqual(0);

      await open(page, path, 390);
      expect(
        await sidewaysScroll(page),
        "sideways scroll at 390px",
      ).toBeLessThanOrEqual(0);
      expect(
        await headingTextRight(page),
        "right edge of the h1 text at 390px",
      ).toBeLessThanOrEqual(390);
    });

    test(`AC-2: ${path} has a white h1 in light and dark mode`, async ({
      page,
    }) => {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await open(page, path, 1440);
        await expect(
          page.locator("main h1"),
          `h1 colour in ${colorScheme} mode`,
        ).toHaveCSS("color", WHITE);
      }
    });
  }

  for (const current of LINKS) {
    test(`AC-3: ${current.path} at 1440px shows the five links, marks its own and has no Menu button`, async ({
      page,
    }) => {
      await open(page, current.path, 1440);
      const bar = page.getByRole("navigation", { name: "Main" });

      for (const { name, path } of LINKS) {
        const link = bar.getByRole("link", { name, exact: true });
        await expect(link).toBeInViewport();
        await expect(link).toHaveAttribute("href", path);
      }
      const marked = bar.locator('[aria-current="page"]');
      await expect(marked).toHaveCount(1);
      await expect(marked).toHaveAccessibleName(current.name);
      await expect(marked).toHaveAttribute("href", current.path);
      await expect(page.locator("#nav-menu-button")).toBeHidden();
    });

    test(`AC-4: ${current.path} at 390px hides the bar's links and the Menu button lists all five`, async ({
      page,
    }) => {
      await open(page, current.path, 390);
      // Role queries skip hidden elements, so this counts the links on show.
      await expect(
        page.getByRole("navigation", { name: "Main" }).getByRole("link"),
      ).toHaveCount(0);

      await page.getByRole("button", { name: "Menu" }).click();
      const menu = page.getByRole("menu");
      // The five pages, then "Resume" (see "Resume" in the spec's Behaviour).
      await expect(menu.getByRole("menuitem")).toHaveCount(LINKS.length + 1);
      for (const { name, path } of LINKS) {
        const item = menu.getByRole("menuitem", { name, exact: true });
        await expect(item).toBeVisible();
        await expect(item).toHaveAttribute("href", path);
      }
      const resume = menu.getByRole("menuitem", {
        name: "Resume",
        exact: true,
      });
      await expect(resume).toBeVisible();
      await expect(resume).toHaveAttribute(
        "href",
        "/files/Samuel_Bush_Resume.pdf",
      );
    });
  }
});
