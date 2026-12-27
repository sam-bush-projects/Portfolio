import React from "react";
import portfolioSite from "../assets/projects/portfolio_site.jpg";
import jobAlerts from "../assets/projects/job_alerts.jpg";
import aiBootstrap from "../assets/projects/ai_bootstrap.jpg";
import travelMap from "../assets/projects/travel_map.jpg";
import chinUp from "../assets/projects/chin_up.jpg";
import animeNotify from "../assets/projects/anime_notify.jpg";
import ieee from "../assets/projects/IEEE.jpg";
import graduateProject from "../assets/projects/Graduate_Project.jpg";
import project4 from "../assets/projects/project4.jpg";
import project5 from "../assets/projects/project5.jpg";
import project6 from "../assets/projects/project6.jpg";

type Project = {
  title: string;
  description: string;
  tools: string[];
  cover: string;
  links: { label: string; href: string }[];
};

const featured: Project[] = [
  {
    title: "Job Alerts",
    description:
      "Watches company career pages and emails you when a new job matches your keywords.",
    tools: ["TypeScript", "Fastify", "PostgreSQL", "Redis", "BullMQ"],
    cover: jobAlerts,
    links: [
      {
        label: "README",
        href: "https://github.com/sam-bush-projects/job-alerts#readme",
      },
      {
        label: "GitHub",
        href: "https://github.com/sam-bush-projects/job-alerts",
      },
    ],
  },
  {
    title: "AI Bootstrap",
    description:
      "A template repository that lets AI agents plan, build and test code while a human decides what merges.",
    tools: ["TypeScript", "Node.js", "Claude Code", "GitHub Actions"],
    cover: aiBootstrap,
    links: [
      {
        label: "Harness plan",
        href: "https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md",
      },
      {
        label: "GitHub",
        href: "https://github.com/sam-bush-projects/ai-bootstrap",
      },
    ],
  },
  {
    title: "IEEE Publication",
    description:
      "Co-authored paper on how time-slice length affects CPU scheduling with a multilevel feedback queue, published at IETC 2020.",
    tools: ["C#", ".NET Core"],
    cover: ieee,
    links: [
      { label: "Paper", href: "https://ieeexplore.ieee.org/document/9249188" },
      { label: "GitHub", href: "https://github.com/sbush92/Virtual-Machine" },
    ],
  },
];

const inProgress: Project[] = [
  {
    title: "Travel Map",
    description:
      "An early prototype of a map that starts dark and clears along the path you travelled. It will read Google Timeline exports without uploading them.",
    tools: ["TypeScript", "MapLibre GL", "WebGL", "Vite"],
    cover: travelMap,
    links: [
      {
        label: "GitHub",
        href: "https://github.com/sam-bush-projects/travel-map",
      },
    ],
  },
  {
    title: "Chin Up",
    description:
      "A party guessing game for your phone: hold it to your forehead, hear the clues, and tilt to answer. The game is still to be built.",
    tools: ["TypeScript", "Vite", "Cloudflare"],
    cover: chinUp,
    links: [
      {
        label: "GitHub",
        href: "https://github.com/sam-bush-projects/chin-up",
      },
    ],
  },
  {
    title: "Anime Notify",
    description:
      "A phone app that will tell you when a new subtitled episode of a show you follow is due. Just started.",
    tools: ["TypeScript", "Claude Code"],
    cover: animeNotify,
    links: [
      {
        label: "GitHub",
        href: "https://github.com/sam-bush-projects/anime-notify",
      },
    ],
  },
];

const others: Project[] = [
  {
    title: "Portfolio Site",
    description:
      "This site: a React app and a small API, running on my own Kubernetes cluster.",
    tools: ["React", "TypeScript", "Express", "PostgreSQL", "Kubernetes"],
    cover: portfolioSite,
    links: [
      { label: "Live site", href: "https://www.samuelbush.me" },
      { label: "GitHub", href: "https://github.com/sbush92/Portfolio" },
    ],
  },
  {
    title: "Sentiment Analysis with CUDA",
    description:
      "Graduate project testing whether GPUs can speed up real-time sentiment analysis of streamed text.",
    tools: ["C++", "CUDA"],
    cover: graduateProject,
    links: [
      { label: "Paper", href: "files/Graduate_Project.pdf" },
      {
        label: "GitHub",
        href: "https://github.com/sbush92/Sentiment-Analysis",
      },
    ],
  },
  {
    title: "Stable Marriage Algorithm",
    description:
      "Pairs up two groups by their preferences with the Gale-Shapley algorithm, with benchmarks.",
    tools: ["Python", "LaTeX"],
    cover: project4,
    links: [
      { label: "Report", href: "https://www.overleaf.com/read/ytkvgbhtnvqx" },
      { label: "GitHub", href: "https://github.com/sbush92/Stable-Marriage" },
    ],
  },
  {
    title: "Two-Wheeled Robot",
    description:
      "A LEGO EV3 robot that balances on two wheels using its gyroscope and motor readings.",
    tools: ["Java", "leJOS EV3"],
    cover: project5,
    links: [
      { label: "Report", href: "https://www.overleaf.com/read/kbtnkkmmsjkz" },
      { label: "GitHub", href: "https://github.com/sbush92/Two-Wheeled-Robot" },
    ],
  },
  {
    title: "Dimension Reduction",
    description:
      "Reduces 13 wine measurements to two with PCA, then classifies the wines with logistic regression.",
    tools: ["Python", "scikit-learn", "pandas", "Jupyter"],
    cover: project6,
    links: [
      {
        label: "GitHub",
        href: "https://github.com/sbush92/Dimension-Reduction",
      },
      {
        label: "Notebook (PDF)",
        href: "https://github.com/sbush92/Dimension-Reduction/blob/main/data_reduction.pdf",
      },
    ],
  },
];

const ProjectCard = ({ title, description, tools, cover, links }: Project) => (
  <article className="item">
    {/* Repeats the first text link, so keyboards and screen readers skip it. */}
    <a href={links[0].href} tabIndex={-1} aria-hidden="true">
      <img src={cover} alt="" />
    </a>
    <h3>{title}</h3>
    <p>{description}</p>
    <ul className="tools" aria-label="Tools">
      {tools.map((tool) => (
        <li key={tool}>{tool}</li>
      ))}
    </ul>
    <div className="actions">
      {links.map(({ label, href }) => (
        <a key={href} href={href} aria-label={`${label}: ${title}`}>
          {label}
        </a>
      ))}
    </div>
  </article>
);

const Work: React.FC = () => (
  <main id="work" className="bg-overlay">
    <h1 className="lg-heading">
      My <span className="text-secondary">work</span>
    </h1>
    <h2 className="sm-heading">Check out some of my projects...</h2>
    <section className="projects featured" aria-label="Featured projects">
      {featured.map((project) => (
        <ProjectCard key={project.title} {...project} />
      ))}
    </section>
    <section className="projects" aria-labelledby="in-progress">
      <h2 id="in-progress" className="sm-heading">
        In progress
      </h2>
      {inProgress.map((project) => (
        <ProjectCard key={project.title} {...project} />
      ))}
    </section>
    <section className="projects" aria-labelledby="more-projects">
      <h2 id="more-projects" className="sm-heading">
        More projects
      </h2>
      {others.map((project) => (
        <ProjectCard key={project.title} {...project} />
      ))}
    </section>
  </main>
);

export default Work;
