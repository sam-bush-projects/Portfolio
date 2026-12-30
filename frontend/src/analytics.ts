// Google Analytics, loaded only after consent (spec: analytics-consent).

export type Choice = "accepted" | "declined";

const STORAGE_KEY = "analytics-consent";
const GTAG_URL = "https://www.googletagmanager.com/gtag/js";
// Six months: then the banner asks again.
const CHOICE_LIFETIME_MS = 183 * 24 * 60 * 60 * 1000;

// Read on each call, so that tests can stub it.
export function measurementId(): string {
  return import.meta.env.VITE_GA_MEASUREMENT_ID ?? "";
}

// Blocked storage and unreadable or expired values all count as no choice.
export function readChoice(): Choice | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY) ?? "null";
    const { choice, at } = JSON.parse(stored) as {
      choice: unknown;
      at: unknown;
    };
    if (choice !== "accepted" && choice !== "declined") return null;
    const current =
      typeof at === "number" && Date.now() - at < CHOICE_LIFETIME_MS;
    return current ? choice : null;
  } catch {
    return null;
  }
}

export function saveChoice(choice: Choice): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ choice, at: Date.now() }),
    );
  } catch {
    // Blocked storage: the choice holds only for this page view.
  }
}

// A cookie is expired only by naming the domain it was set on, so try the
// host-only form, the host and each parent domain.
export function deleteAnalyticsCookies(): void {
  const labels = window.location.hostname.split(".");
  const domains = labels.map((_, i) => `; domain=${labels.slice(i).join(".")}`);
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name !== "_ga" && !name.startsWith("_ga_")) continue;
    for (const domain of ["", ...domains]) {
      document.cookie = `${name}=; max-age=0; path=/${domain}`;
    }
  }
}

export function declineAnalytics(id: string): void {
  // The page says whether Google is running: storage may have been cleared.
  const loaded = document.querySelector(`script[src^="${GTAG_URL}"]`);
  saveChoice("declined");
  if (loaded) {
    (window as unknown as Record<string, boolean>)[`ga-disable-${id}`] = true;
  }
  deleteAnalyticsCookies();
  // The running script could write the cookies again.
  if (loaded) window.location.reload();
}

export function loadAnalytics(id: string): void {
  const src = `${GTAG_URL}?id=${id}`;
  // The page itself says whether it is loaded: StrictMode runs effects twice.
  if (document.querySelector(`script[src="${src}"]`)) return;

  const analyticsWindow = window as Window & { dataLayer?: unknown[] };
  const dataLayer = (analyticsWindow.dataLayer ??= []);
  // gtag.js ignores plain arrays: it needs the `arguments` object.
  const gtag: (...args: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  };
  gtag("js", new Date());
  gtag("config", id, {
    // The exact host: each of samuelbush.me and www keeps its own choice.
    cookie_domain: "none",
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}
