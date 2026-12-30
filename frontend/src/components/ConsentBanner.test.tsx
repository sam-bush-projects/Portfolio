// A two-level host, so that cookies can sit on a parent domain (AC-6).
// @vitest-environment-options { "url": "https://www.example.com/" }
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

const PARENT_DOMAIN = "example.com";
const GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${ID}`;

const gaDisabled = () =>
  (window as unknown as Record<string, unknown>)[`ga-disable-${ID}`];

const cookieNames = () =>
  document.cookie
    .split(";")
    .map((cookie) => cookie.split("=")[0].trim())
    .filter(Boolean)
    .sort();

// `_gallery` only looks like an analytics cookie, so it must stay, as `theme`
// does.
const OTHER_COOKIES = ["_gallery", "theme"];
// Each analytics cookie exists twice: on the host and on its parent domain.
const ALL_COOKIES = [
  "_ga",
  "_ga",
  "_ga_ABC123",
  "_ga_ABC123",
  ...OTHER_COOKIES,
].sort();

function setCookies() {
  for (const name of ["_ga", "_ga_ABC123"]) {
    document.cookie = `${name}=host; path=/`;
    document.cookie = `${name}=parent; path=/; domain=${PARENT_DOMAIN}`;
  }
  for (const name of OTHER_COOKIES) document.cookie = `${name}=keep; path=/`;
  expect(cookieNames()).toEqual(ALL_COOKIES);
}

// Older than the six months (183 days) that a choice lasts.
function storeExpiredChoice(choice: "accepted" | "declined") {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ choice, at: Date.now() - 184 * DAY_MS }),
  );
}

const cookieSettings = () =>
  within(screen.getByRole("contentinfo")).getByRole("button", {
    name: "Cookie settings",
  });

// jsdom can't reload, so `location` is replaced by a copy with a fake `reload`,
// which records what was already done at the moment of the reload.
function stubReload() {
  const atReload: unknown[] = [];
  const reload = vi.fn(() => {
    atReload.push({
      stored: storedChoice()?.choice,
      disabled: gaDisabled(),
      cookies: cookieNames(),
    });
  });
  vi.stubGlobal("location", { ...window.location, reload });
  expect(window.location.reload).toBe(reload);
  return { reload, atReload };
}

function blockStorage() {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("storage is blocked", "SecurityError");
  });
}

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
    if (!name) continue;
    document.cookie = `${name}=; max-age=0; path=/`;
    document.cookie = `${name}=; max-age=0; path=/; domain=${PARENT_DOMAIN}`;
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
    // First, so that the reset sees the real `localStorage` and `location`.
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetPage();
    vi.unstubAllEnvs();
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

  it.each([
    ["no stored choice", () => {}],
    ["a stored declined", () => storeRecentChoice("declined")],
    ["an expired accepted", () => storeExpiredChoice("accepted")],
    [
      "no measurement ID",
      () => {
        vi.stubEnv("VITE_GA_MEASUREMENT_ID", "");
      },
    ],
  ])(
    "AC-6: a page load with %s deletes the analytics cookies and no others",
    (_case, arrange) => {
      arrange();
      setCookies();

      render(<App />);

      expect(cookieNames()).toEqual(OTHER_COOKIES);
    },
  );

  it("AC-6: Decline in the banner deletes the analytics cookies and no others", () => {
    render(<App />);
    // Set after the page load, so that only Decline can delete them.
    setCookies();

    pressInBanner("Decline");

    expect(cookieNames()).toEqual(OTHER_COOKIES);
  });

  it("AC-6: a page load with a valid accepted keeps every cookie", () => {
    storeRecentChoice("accepted");
    setCookies();

    render(<App />);

    expect(cookieNames()).toEqual(ALL_COOKIES);
  });

  it.each([
    [
      "accepted on this page",
      () => {
        render(<App />);
        pressInBanner("Accept");
        setCookies();
      },
    ],
    [
      "accepted on an earlier visit",
      () => {
        storeRecentChoice("accepted");
        setCookies();
        render(<App />);
      },
    ],
  ])(
    "AC-7: a visitor who %s can withdraw with Cookie settings and Decline",
    (_case, arrive) => {
      arrive();
      const { reload, atReload } = stubReload();
      expect(banner()).toBeNull();

      fireEvent.click(cookieSettings());

      expect(banner()).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();

      pressInBanner("Decline");

      expect(gaDisabled()).toBe(true);
      expect(cookieNames()).toEqual(OTHER_COOKIES);
      expect(storedChoice()?.choice).toBe("declined");
      expect(reload).toHaveBeenCalledTimes(1);
      expect(atReload).toEqual([
        { stored: "declined", disabled: true, cookies: OTHER_COOKIES },
      ]);
    },
  );

  it("AC-7: accepting again from Cookie settings reloads nothing and adds no second script", () => {
    render(<App />);
    pressInBanner("Accept");
    setCookies();
    const { reload } = stubReload();

    fireEvent.click(cookieSettings());
    pressInBanner("Accept");

    expect(banner()).toBeNull();
    expect(storedChoice()?.choice).toBe("accepted");
    expect(googleScripts().map((script) => script.src)).toEqual([GTAG_SRC]);
    expect(gaDisabled()).not.toBe(true);
    expect(cookieNames()).toEqual(ALL_COOKIES);
    expect(reload).not.toHaveBeenCalled();
  });

  it("AC-7: withdrawing reloads when Google is loaded but the stored choice is gone", () => {
    render(<App />);
    pressInBanner("Accept");
    window.localStorage.clear();
    const { reload } = stubReload();

    fireEvent.click(cookieSettings());
    pressInBanner("Decline");

    expect(gaDisabled()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("AC-7: declining again after an earlier Decline reloads nothing", () => {
    storeRecentChoice("declined");
    render(<App />);
    const { reload } = stubReload();

    fireEvent.click(cookieSettings());
    expect(banner()).not.toBeNull();
    pressInBanner("Decline");

    expect(banner()).toBeNull();
    expect(storedChoice()?.choice).toBe("declined");
    expect(googleScripts()).toHaveLength(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it("AC-7: without a measurement ID there is no Cookie settings button", () => {
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "");
    storeRecentChoice("accepted");

    render(<App />);

    expect(
      screen.queryByRole("button", { name: "Cookie settings" }),
    ).toBeNull();
  });

  const expectAskedAgain = () => {
    expect(screen.getByRole("contentinfo")).toBeDefined();
    expect(banner()).not.toBeNull();
    expect(googleScripts()).toHaveLength(0);
  };

  it.each(["accepted", "declined"] as const)(
    "AC-8: a choice of %s older than six months is asked again",
    (choice) => {
      storeExpiredChoice(choice);

      render(<App />);

      expectAskedAgain();
    },
  );

  it.each([
    ["a value that is not JSON", "{accepted"],
    ["a JSON null", "null"],
    ["an unknown choice", JSON.stringify({ choice: "maybe", at: Date.now() })],
    ["a missing time", JSON.stringify({ choice: "accepted" })],
    [
      "a time that is not a number",
      JSON.stringify({ choice: "accepted", at: String(Date.now()) }),
    ],
  ])("AC-8: %s counts as no choice", (_case, value) => {
    window.localStorage.setItem(STORAGE_KEY, value);

    render(<App />);

    expectAskedAgain();
  });

  it("AC-8: blocked storage counts as no choice", () => {
    blockStorage();

    render(<App />);

    expectAskedAgain();
  });

  it.each(["Accept", "Decline"] as const)(
    "AC-8: with blocked storage, %s closes the banner and the page stays",
    (button) => {
      blockStorage();
      render(<App />);

      pressInBanner(button);

      expect(banner()).toBeNull();
      expect(screen.getByRole("contentinfo")).toBeDefined();
      if (button === "Decline") expect(googleScripts()).toHaveLength(0);
    },
  );
});
