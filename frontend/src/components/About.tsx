import React from "react";
import headshot from "../assets/headshot.jpg";

type Entry = {
  title: string;
  organization: string;
  dates: string;
  url?: string;
  bullets: string[];
};

// Newest first.
const jobs: Entry[] = [
  {
    title: "Senior Information Technology Engineer",
    organization: "SecurityMetrics",
    dates: "Apr 2023 - Present",
    bullets: [
      "Build applications and APIs that automate IT processes, including integrations between the learning management system (Absorb LMS) and the HR system (BambooHR).",
      "Automated 802.1X certificate deployment with Django.",
      "Manage network security and configuration as code, and build CI/CD pipelines for software developed by IT.",
      "Secure and maintain firewalls and networks.",
    ],
  },
  {
    title: "Site Reliability Engineer",
    organization: "Utah Valley University",
    dates: "Jun 2022 - Apr 2023",
    bullets: [
      "Built CI/CD pipelines with Jenkins and GitLab, working with the development teams.",
      "Automated testing, deployment and monitoring with Ansible, Python and Bash.",
    ],
  },
  {
    title: "System Administrator II",
    organization: "Utah Valley University",
    dates: "Jul 2019 - Jun 2022",
    bullets: [
      "Managed one of the university's largest print servers, with 200 printers serving 50,000 users.",
      "Trained, mentored and gave escalation support to the student computing technicians.",
      "Monitored performance and fixed issues across the enterprise, including cloud operations and web servers.",
      "Installed and maintained software, servers, hardware and networks.",
    ],
  },
  {
    title: "Full Stack Developer",
    organization: "Red Pepper Software",
    dates: "May 2018 - Mar 2019",
    bullets: [
      "Researched, designed and built full stack software with the team, and supported production systems.",
      "Worked on Utah Water Conservation, X3 Tradesmen Web Portal, Red List Web Application, Employer Advocates and Autosource.",
      "Tested projects against their acceptance criteria and test cases.",
    ],
  },
  {
    title: "IT Support Technician",
    organization: "Connexion Point",
    dates: "Aug 2016 - May 2018",
    bullets: [
      "Wrote scripts and tools that automate recurring IT tasks.",
      "Managed voice and data networks, and provided desktop support for 250 workstations.",
    ],
  },
];

const education: Entry[] = [
  {
    title: "M.S. Computer Science",
    organization: "Utah Valley University",
    dates: "2022",
    url: "https://www.uvu.edu",
    bullets: [
      "Thesis project: Real Time Sentiment Analysis with CUDA. Built a neural network for sentiment analysis of streamed data on GPUs.",
    ],
  },
  {
    title: "B.S.",
    organization: "Utah Valley University",
    dates: "2017",
    bullets: [],
  },
  {
    title: "A.S.",
    organization: "Salt Lake Community College",
    dates: "2012",
    bullets: [],
  },
];

const EntryCard = ({ title, organization, dates, url, bullets }: Entry) => (
  <article className="job">
    <h3>{title}</h3>
    <p className="job-meta">
      {url ? <a href={url}>{organization}</a> : organization} | {dates}
    </p>
    {bullets.length > 0 && (
      <ul>
        {bullets.map((bullet) => (
          <li key={bullet}>{bullet}</li>
        ))}
      </ul>
    )}
  </article>
);

const About: React.FC = () => (
  <main id="about" className="bg-overlay">
    <h1 className="lg-heading">
      About <span className="text-secondary">me</span>
    </h1>
    <h2 className="sm-heading">
      I automate infrastructure and build software.
    </h2>
    <section className="about-info">
      <img src={headshot} alt="Samuel Bush" className="bio-image" />
      <div className="bio">
        <h3 className="text-secondary">BIO</h3>
        <p>
          I'm a senior IT engineer at SecurityMetrics, where I build
          applications, APIs and CI/CD pipelines that automate IT work, and
          manage network security as code. Before that, I was a site reliability
          engineer at Utah Valley University, where I also earned my master's in
          computer science.
        </p>
        <p>
          Outside work, I run my own Kubernetes cluster, which hosts this site.
          My current projects are Job Alerts, which emails you when a company
          posts a job that matches your keywords, and AI Bootstrap, a template
          that lets AI agents plan, build and test code while a human decides
          what merges.
        </p>
        <p>
          I started coding as a teenager and turned the hobby into a career
          after a deployment with the Army.
        </p>
      </div>
    </section>
    <section className="history" aria-label="Experience">
      <h2>Experience</h2>
      {jobs.map((job) => (
        <EntryCard key={job.title} {...job} />
      ))}
    </section>
    <section className="history" aria-label="Education">
      <h2>Education</h2>
      {education.map((degree) => (
        <EntryCard key={degree.title} {...degree} />
      ))}
    </section>
  </main>
);

export default About;
