// Google Analytics, loaded only after consent (spec: analytics-consent).

export type Choice = "accepted" | "declined";

const STORAGE_KEY = "analytics-consent";
const GTAG_URL = "https://www.googletagmanager.com/gtag/js";

// Read on each call, so that tests can stub it.
export function measurementId(): string {
  return import.meta.env.VITE_GA_MEASUREMENT_ID ?? "";
}

export function readChoice(): Choice | null {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored ? (JSON.parse(stored) as { choice: Choice }).choice : null;
}

export function saveChoice(choice: Choice): void {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ choice, at: Date.now() }),
  );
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
