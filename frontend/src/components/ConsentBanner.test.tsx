import { StrictMode } from "react";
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
const STORAGE_KEY = "analytics-consent";
const DAY_MS = 24 * 60 * 60 * 1000;

type AnalyticsWindow = Window & { dataLayer?: ArrayLike<unknown>[] };

const googleScripts = () =>
  Array.from(document.querySelectorAll("script")).filter((script) =>
    /^https?:\/\/(www\.)?googletagmanager\.com\//.test(script.src),
  );

const banner = () => screen.queryByRole("region", { name: "Cookie choice" });

function pressInBanner(name: "Accept" | "Decline") {
  const region = screen.getByRole("region", { name: "Cookie choice" });
  fireEvent.click(within(region).getByRole("button", { name }));
}

const storedChoice = () =>
  JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as {
    choice: string;
    at: number;
  } | null;

// A choice made about five months ago: still within the six months.
function storeRecentChoice(choice: "accepted" | "declined") {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ choice, at: Date.now() - 150 * DAY_MS }),
  );
}

function resetPage() {
  cleanup();
  googleScripts().forEach((script) => script.remove());
  delete (window as AnalyticsWindow).dataLayer;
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
  });

  afterEach(() => {
    resetPage();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("AC-1: without a measurement ID there is no banner and no Google script", () => {
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "");

    render(<App />);
    expect(banner()).toBeNull();
    expect(googleScripts()).toHaveLength(0);

    cleanup();
    storeRecentChoice("accepted");
    render(<App />);
    expect(banner()).toBeNull();
    expect(googleScripts()).toHaveLength(0);
  });

  it("AC-2: with no stored choice the banner offers Accept and Decline and loads nothing", () => {
    render(<App />);

    const region = screen.getByRole("region", { name: "Cookie choice" });
    expect(
      within(region).getByRole("button", { name: "Accept" }),
    ).toBeDefined();
    expect(
      within(region).getByRole("button", { name: "Decline" }),
    ).toBeDefined();
    expect(googleScripts()).toHaveLength(0);
  });

  it("AC-3: Accept stores the choice and adds the Google script once with the privacy settings", () => {
    render(<App />);
    const before = Date.now();

    pressInBanner("Accept");

    expect(banner()).toBeNull();
    expect(storedChoice()?.choice).toBe("accepted");
    expect(storedChoice()?.at).toBeGreaterThanOrEqual(before);
    expect(storedChoice()?.at).toBeLessThanOrEqual(Date.now());
    expect(googleScripts().map((script) => script.src)).toEqual([
      `https://www.googletagmanager.com/gtag/js?id=${ID}`,
    ]);

    const calls = (window as AnalyticsWindow).dataLayer ?? [];
    const configs = calls.filter((call) => call[0] === "config");
    expect(configs).toHaveLength(1);
    // gtag.js ignores plain arrays: each call must be an `arguments` object.
    expect(Object.prototype.toString.call(configs[0])).toBe(
      "[object Arguments]",
    );
    expect(configs[0][1]).toBe(ID);
    expect(configs[0][2]).toMatchObject({
      cookie_domain: "none",
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  });

  it("AC-4: Decline stores the choice and adds no Google script", () => {
    render(<App />);

    pressInBanner("Decline");

    expect(banner()).toBeNull();
    expect(storedChoice()?.choice).toBe("declined");
    expect(googleScripts()).toHaveLength(0);
  });

  it("AC-5: a recent choice hides the banner, and only accepted loads the Google script", () => {
    storeRecentChoice("accepted");
    render(<App />);
    expect(banner()).toBeNull();
    expect(googleScripts().map((script) => script.src)).toEqual([
      `https://www.googletagmanager.com/gtag/js?id=${ID}`,
    ]);

    resetPage();
    storeRecentChoice("declined");
    render(<App />);
    expect(banner()).toBeNull();
    expect(googleScripts()).toHaveLength(0);
  });

  it("AC-5: a recent accepted choice adds one Google script in StrictMode", () => {
    storeRecentChoice("accepted");

    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    expect(banner()).toBeNull();
    expect(googleScripts()).toHaveLength(1);
  });
});
