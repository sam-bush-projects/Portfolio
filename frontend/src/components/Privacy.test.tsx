import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import App from "../App";

const ID = "G-TEST12345";
const PARTNER_SITES = "https://policies.google.com/technologies/partner-sites";

const banner = () => screen.queryByRole("region", { name: "Cookie choice" });

const bannerRegion = () =>
  screen.getByRole("region", { name: "Cookie choice" });

const footer = () => screen.getByRole("contentinfo");

const privacyLinkIn = (region: HTMLElement) =>
  within(region).getByRole("link", { name: /privacy/i });

const pageHeading = () => screen.getByRole("heading", { level: 1 });

const queryPrivacyHeading = () =>
  screen.queryByRole("heading", { level: 1, name: /privacy/i });

function expectPrivacyPage() {
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(pageHeading().textContent).toContain("Privacy");
  expect(window.location.pathname).toBe("/privacy");
}

function resetPage() {
  cleanup();
  document
    .querySelectorAll("script")
    .forEach((script) => script.parentNode?.removeChild(script));
  delete (window as unknown as Record<string, unknown>).dataLayer;
  delete (window as unknown as Record<string, unknown>)[`ga-disable-${ID}`];
  window.localStorage.clear();
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name) document.cookie = `${name}=; max-age=0; path=/`;
  }
  window.history.replaceState(null, "", "/");
}

describe("analytics-consent", () => {
  beforeEach(() => {
    resetPage();
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", ID);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [] }),
    );
    // jsdom doesn't implement scrolling.
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetPage();
    vi.unstubAllEnvs();
  });

  it("AC-9: /privacy names what the site uses and links to how Google uses the data", () => {
    window.history.replaceState(null, "", "/privacy");

    render(<App />);

    expectPrivacyPage();
    const main = screen.getByRole("main");
    const text = main.textContent ?? "";
    expect(text).toContain("Google Analytics");
    // `_ga` on its own, not only as the start of `_ga_<ID>`.
    expect(text).toMatch(/_ga(?![A-Za-z0-9_])/);
    expect(text).toContain("_ga_<ID>");
    expect(text).toContain("Cloudflare");
    expect(text).toContain("cf_clearance");
    expect(
      within(main)
        .getByRole("link", {
          name: "How Google uses information from sites or apps that use our services",
        })
        .getAttribute("href"),
    ).toBe(PARTNER_SITES);
  });

  it("AC-9: opening /privacy scrolls to the top", () => {
    render(<App />);
    vi.mocked(window.scrollTo).mockClear();

    fireEvent.click(privacyLinkIn(footer()));

    expectPrivacyPage();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it.each([
    ["banner", bannerRegion],
    ["footer", footer],
  ])(
    "AC-9: the %s links to /privacy and the link opens the page",
    (_case, region) => {
      render(<App />);
      expect(queryPrivacyHeading()).toBeNull();
      const link = privacyLinkIn(region());
      expect(link.getAttribute("href")).toBe("/privacy");

      fireEvent.click(link);

      expectPrivacyPage();
    },
  );

  it("AC-9: without a measurement ID the footer still links to /privacy", () => {
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "");

    render(<App />);
    expect(banner()).toBeNull();
    const link = privacyLinkIn(footer());
    expect(link.getAttribute("href")).toBe("/privacy");
    fireEvent.click(link);

    expectPrivacyPage();
  });

  it.each(["Accept", "Decline"])(
    "AC-9: after %s closes the banner the footer still links to /privacy",
    (button) => {
      render(<App />);
      fireEvent.click(
        within(bannerRegion()).getByRole("button", { name: button }),
      );
      expect(banner()).toBeNull();

      fireEvent.click(privacyLinkIn(footer()));

      expectPrivacyPage();
    },
  );
});
