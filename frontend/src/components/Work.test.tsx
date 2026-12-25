import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import Work from "./Work";

// The URL Vite gives for each file in assets/projects.
const coverUrls = Object.values(
  import.meta.glob<string>("../assets/projects/*.jpg", {
    eager: true,
    import: "default",
  }),
);

const renderCards = () => [
  ...render(<Work />).container.querySelectorAll(".projects .item"),
];

const label = (card: Element, selector: string) =>
  card.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();

const href = (card: Element, selector: string) =>
  card.querySelector(selector)?.getAttribute("href");

describe("work-projects", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-1: shows eight cards, with Job Alerts and AI Bootstrap second and third", () => {
    const cards = renderCards();

    expect(cards).toHaveLength(8);
    expect(cards.map((card) => label(card, "a.btn-light"))).toEqual([
      "Portfolio Site",
      "Job Alerts",
      "AI Bootstrap",
      "IEEE Publication",
      "Sentiment Analysis with CUDA",
      "Stable Marriage Algorithm",
      "Two-Wheeled-Robot",
      "Dimension Reduction",
    ]);

    const [, jobAlerts, aiBootstrap] = cards;
    expect(href(jobAlerts, "a.btn-light")).toBe(
      "https://github.com/sam-bush-projects/job-alerts#readme",
    );
    expect(href(jobAlerts, "a.btn-dark")).toBe(
      "https://github.com/sam-bush-projects/job-alerts",
    );
    expect(label(jobAlerts, "a.btn-dark")).toBe("GitHub");
    expect(href(aiBootstrap, "a.btn-light")).toBe(
      "https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md",
    );
    expect(href(aiBootstrap, "a.btn-dark")).toBe(
      "https://github.com/sam-bush-projects/ai-bootstrap",
    );
    expect(label(aiBootstrap, "a.btn-dark")).toBe("GitHub");
  });

  it("AC-2: every cover is a distinct Vite URL from assets/projects", () => {
    const sources = renderCards().map((card) =>
      card.querySelector("img")?.getAttribute("src"),
    );

    for (const src of sources) {
      expect(coverUrls).toContain(src);
    }
    expect(sources).toHaveLength(8);
    expect(new Set(sources).size).toBe(8);
  });
});
