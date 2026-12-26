import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import About from "./About";

// Newest first.
const jobs = [
  {
    title: "Senior Information Technology Engineer",
    employer: "SecurityMetrics",
    dates: "Apr 2023 - Present",
  },
  {
    title: "Site Reliability Engineer",
    employer: "Utah Valley University",
    dates: "Jun 2022 - Apr 2023",
  },
  {
    title: "System Administrator II",
    employer: "Utah Valley University",
    dates: "Jul 2019 - Jun 2022",
  },
  {
    title: "Full Stack Developer",
    employer: "Red Pepper Software",
    dates: "May 2018 - Mar 2019",
  },
  {
    title: "IT Support Technician",
    employer: "Connexion Point",
    dates: "Aug 2016 - May 2018",
  },
];

const experience = () => screen.getByRole("region", { name: "Experience" });

const jobArticles = () => within(experience()).getAllByRole("article");

const titleOf = (article: HTMLElement) =>
  within(article).getByRole("heading", { level: 3 }).textContent;

// The month and year before the hyphen, as a time.
const startOf = (article: HTMLElement) => {
  const start = article.textContent?.match(
    /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) - /,
  );
  expect(start).toBeTruthy();
  return Date.parse(`1 ${start![1]} ${start![2]}`);
};

// Text nodes joined with spaces, so words in adjacent elements stay apart.
const textOf = (root: Node) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) {
    parts.push(walker.currentNode.textContent ?? "");
  }
  return parts.join(" ");
};

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-9: lists the five jobs newest first, with only SecurityMetrics marked Present", () => {
    const { container } = render(<About />);
    const articles = jobArticles();

    expect(articles.map(titleOf)).toEqual(jobs.map((job) => job.title));
    jobs.forEach((job, index) => {
      expect(articles[index].textContent).toContain(job.employer);
      expect(articles[index].textContent).toContain(job.dates);
    });

    const starts = articles.map(startOf);
    expect(starts).toEqual([...starts].sort((a, b) => b - a));

    expect(textOf(container).match(/\bPresent\b/g)).toHaveLength(1);
    expect(textOf(articles[0])).toMatch(/\bPresent\b/);
    expect(articles[0].textContent).toContain("SecurityMetrics");
  });

  it.each(jobs)("AC-9: the $title job has two to four bullets", ({ title }) => {
    render(<About />);
    const article = within(experience())
      .getByRole("heading", { level: 3, name: title })
      .closest("article");

    expect(article).not.toBeNull();
    const bullets = within(article!).getAllByRole("listitem");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
    expect(bullets.length).toBeLessThanOrEqual(4);
    for (const bullet of bullets) {
      expect(bullet.textContent?.trim()).toBeTruthy();
    }
  });

  it("AC-10: the degree is under Education and not among the jobs", () => {
    render(<About />);
    const education = screen.getByRole("region", { name: "Education" });

    expect(
      within(education).getByRole("heading", { level: 2, name: "Education" }),
    ).toBeTruthy();
    expect(education.textContent).toContain("M.S. Computer Science");
    expect(education.textContent).toContain("Utah Valley University");

    expect(jobArticles()).toHaveLength(5);
    expect(textOf(experience())).not.toMatch(/Master|M\.S\.|Bachelor/);
  });
});

describe("about-bio", () => {
  afterEach(() => {
    cleanup();
  });

  const tagline = "I automate infrastructure and build software.";

  const paragraphs = [
    "I'm a senior IT engineer at SecurityMetrics, where I build applications, APIs and CI/CD pipelines that automate IT work, and manage network security as code. Before that, I was a site reliability engineer at Utah Valley University, where I also earned my master's in computer science.",
    "Outside work, I run my own Kubernetes cluster, which hosts this site. My current projects are Job Alerts, which emails you when a company posts a job that matches your keywords, and AI Bootstrap, a template that lets AI agents plan, build and test code while a human decides what merges.",
    "I started coding as a teenager and turned the hobby into a career after a deployment with the Army.",
  ];

  // Source line breaks don't show on the page.
  const shown = (element: Element) =>
    element.textContent?.replace(/\s+/g, " ").trim();

  it("AC-1: the line under the title and the three bio paragraphs read as specified", () => {
    render(<About />);
    const title = screen.getByRole("heading", { level: 1, name: "About me" });
    const line = title.nextElementSibling!;
    const bio = screen.getByRole("heading", { name: "BIO" }).parentElement!;

    expect(line.tagName).toBe("H2");
    expect(shown(line)).toBe(tagline);
    expect(Array.from(bio.querySelectorAll("p"), shown)).toEqual(paragraphs);
  });

  it("AC-2: the outdated phrases appear nowhere on the page", () => {
    const { container } = render(<About />);
    const text = textOf(container).replace(/\s+/g, " ");

    for (const phrase of [
      /proud graduate/i,
      /jQuery/i,
      /AngularJS/i,
      /avid traveler/i,
    ]) {
      expect(text).not.toMatch(phrase);
    }
  });
});
