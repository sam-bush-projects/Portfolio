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
