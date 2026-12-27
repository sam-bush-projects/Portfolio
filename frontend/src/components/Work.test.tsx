import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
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

describe("work-projects", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-2: every cover is a distinct Vite URL from assets/projects", () => {
    const sources = renderCards().map((card) =>
      card.querySelector("img")?.getAttribute("src"),
    );

    for (const src of sources) {
      expect(coverUrls).toContain(src);
    }
    expect(sources).toHaveLength(11);
    expect(new Set(sources).size).toBe(11);
  });
});

const cardHrefs = [
  {
    title: "Job Alerts",
    hrefs: [
      "https://github.com/sam-bush-projects/job-alerts#readme",
      "https://github.com/sam-bush-projects/job-alerts",
    ],
  },
  {
    title: "AI Bootstrap",
    hrefs: [
      "https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md",
      "https://github.com/sam-bush-projects/ai-bootstrap",
    ],
  },
  {
    title: "IEEE Publication",
    hrefs: [
      "https://ieeexplore.ieee.org/document/9249188",
      "https://github.com/sbush92/Virtual-Machine",
    ],
  },
  {
    title: "Portfolio Site",
    hrefs: [
      "https://www.samuelbush.me",
      "https://github.com/sbush92/Portfolio",
    ],
  },
  {
    title: "Sentiment Analysis with CUDA",
    hrefs: [
      "files/Graduate_Project.pdf",
      "https://github.com/sbush92/Sentiment-Analysis",
    ],
  },
  {
    title: "Stable Marriage Algorithm",
    hrefs: [
      "https://www.overleaf.com/read/ytkvgbhtnvqx",
      "https://github.com/sbush92/Stable-Marriage",
    ],
  },
  {
    title: "Two-Wheeled Robot",
    hrefs: [
      "https://www.overleaf.com/read/kbtnkkmmsjkz",
      "https://github.com/sbush92/Two-Wheeled-Robot",
    ],
  },
  {
    title: "Dimension Reduction",
    hrefs: [
      "https://github.com/sbush92/Dimension-Reduction",
      "https://github.com/sbush92/Dimension-Reduction/blob/main/data_reduction.pdf",
    ],
  },
];

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-7: features Job Alerts, AI Bootstrap and the IEEE paper, then the other five", () => {
    render(<Work />);
    const featured = screen.getByRole("region", { name: "Featured projects" });
    const more = screen.getByRole("region", { name: "More projects" });
    const titles = (region: HTMLElement) =>
      within(region)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent);

    expect(titles(featured)).toEqual([
      "Job Alerts",
      "AI Bootstrap",
      "IEEE Publication",
    ]);
    expect(titles(more)).toEqual([
      "Portfolio Site",
      "Sentiment Analysis with CUDA",
      "Stable Marriage Algorithm",
      "Two-Wheeled Robot",
      "Dimension Reduction",
    ]);
    expect(featured.compareDocumentPosition(more)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it.each(cardHrefs)(
    "AC-8: the $title card has a title, a description, tools and its two links",
    ({ title, hrefs }) => {
      render(<Work />);
      const card = screen
        .getByRole("heading", { level: 3, name: title })
        .closest("article");

      expect(card).not.toBeNull();
      expect(card!.querySelector("p")?.textContent?.trim()).toBeTruthy();

      const tools = within(
        within(card!).getByRole("list", { name: "Tools" }),
      ).getAllByRole("listitem");
      for (const tool of tools) {
        expect(tool.textContent?.trim()).toBeTruthy();
      }

      expect(
        within(card!)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual(hrefs);
    },
  );
});

const inProgressCards = [
  {
    title: "Travel Map",
    description:
      "An early prototype of a map that starts dark and clears along the path you travelled. It will read Google Timeline exports without uploading them.",
    tools: ["TypeScript", "MapLibre GL", "WebGL", "Vite"],
    href: "https://github.com/sam-bush-projects/travel-map",
  },
  {
    title: "Chin Up",
    description:
      "A party guessing game for your phone: hold it to your forehead, hear the clues, and tilt to answer. The game is still to be built.",
    tools: ["TypeScript", "Vite", "Cloudflare"],
    href: "https://github.com/sam-bush-projects/chin-up",
  },
  {
    title: "Anime Notify",
    description:
      "A phone app that will tell you when a new subtitled episode of a show you follow is due. Just started.",
    tools: ["TypeScript", "Claude Code"],
    href: "https://github.com/sam-bush-projects/anime-notify",
  },
];

describe("projects-in-progress", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-1: an In progress region holds the three projects between Featured projects and More projects", () => {
    render(<Work />);
    const featured = screen.getByRole("region", { name: "Featured projects" });
    const inProgress = screen.getByRole("region", { name: "In progress" });
    const more = screen.getByRole("region", { name: "More projects" });

    expect(
      within(inProgress)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Travel Map", "Chin Up", "Anime Notify"]);
    expect(featured.compareDocumentPosition(inProgress)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(inProgress.compareDocumentPosition(more)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it.each(inProgressCards)(
    "AC-2: the $title card has its description, tools and one GitHub link",
    ({ title, description, tools, href }) => {
      render(<Work />);
      const card = screen
        .getByRole("heading", { level: 3, name: title })
        .closest("article");

      expect(card).not.toBeNull();
      expect(card!.querySelector("p")?.textContent).toBe(description);
      expect(
        within(within(card!).getByRole("list", { name: "Tools" }))
          .getAllByRole("listitem")
          .map((tool) => tool.textContent),
      ).toEqual(tools);
      expect(
        within(card!)
          .getAllByRole("link")
          .map((link) => [link.textContent, link.getAttribute("href")]),
      ).toEqual([["GitHub", href]]);
    },
  );

  it.each(["In progress", "More projects"])(
    'AC-3: "%s" is a visible level 2 heading',
    (name) => {
      render(<Work />);

      // getByRole leaves out elements that are hidden from the reader.
      expect(screen.getByRole("heading", { level: 2, name }).textContent).toBe(
        name,
      );
    },
  );
});

// The "image opens" table of docs/specs/work-image-links.md.
const imageLinks = [
  {
    title: "Job Alerts",
    href: "https://github.com/sam-bush-projects/job-alerts#readme",
  },
  {
    title: "AI Bootstrap",
    href: "https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md",
  },
  {
    title: "IEEE Publication",
    href: "https://ieeexplore.ieee.org/document/9249188",
  },
  {
    title: "Travel Map",
    href: "https://github.com/sam-bush-projects/travel-map",
  },
  {
    title: "Chin Up",
    href: "https://github.com/sam-bush-projects/chin-up",
  },
  {
    title: "Anime Notify",
    href: "https://github.com/sam-bush-projects/anime-notify",
  },
  {
    title: "Portfolio Site",
    href: "https://www.samuelbush.me",
  },
  {
    title: "Sentiment Analysis with CUDA",
    href: "files/Graduate_Project.pdf",
  },
  {
    title: "Stable Marriage Algorithm",
    href: "https://www.overleaf.com/read/ytkvgbhtnvqx",
  },
  {
    title: "Two-Wheeled Robot",
    href: "https://www.overleaf.com/read/kbtnkkmmsjkz",
  },
  {
    title: "Dimension Reduction",
    href: "https://github.com/sbush92/Dimension-Reduction",
  },
];

describe("work-image-links", () => {
  afterEach(() => {
    cleanup();
  });

  const renderCard = (title: string) => {
    render(<Work />);
    return screen
      .getByRole("heading", { level: 3, name: title })
      .closest("article")!;
  };

  it("AC-1: the page has a card for each of the eleven projects in the table", () => {
    render(<Work />);

    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(imageLinks.map(({ title }) => title));
  });

  it.each(imageLinks)(
    "AC-1: the $title cover links to its project",
    ({ title, href }) => {
      const link = renderCard(title).querySelector("img")?.closest("a");

      expect(link?.getAttribute("href")).toBe(href);
    },
  );

  it.each(imageLinks)(
    "AC-2: the $title image link is skipped by keyboard and screen readers, and a text link has its address",
    ({ title, href }) => {
      const card = renderCard(title);
      const link = card.querySelector("img")?.closest("a");

      expect(link?.getAttribute("tabindex")).toBe("-1");
      expect(link?.getAttribute("aria-hidden")).toBe("true");
      // getAllByRole leaves out links that are hidden from the reader.
      expect(
        within(card)
          .getAllByRole("link")
          .map((textLink) => textLink.getAttribute("href")),
      ).toContain(href);
    },
  );
});
