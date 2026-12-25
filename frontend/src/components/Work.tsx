import React from "react";
import GitHubIcon from "@mui/icons-material/GitHub";
import VisibilityIcon from "@mui/icons-material/Visibility";
import portfolioSite from "../assets/projects/portfolio_site.jpg";
import jobAlerts from "../assets/projects/job_alerts.jpg";
import aiBootstrap from "../assets/projects/ai_bootstrap.jpg";
import ieee from "../assets/projects/IEEE.jpg";
import graduateProject from "../assets/projects/Graduate_Project.jpg";
import project4 from "../assets/projects/project4.jpg";
import project5 from "../assets/projects/project5.jpg";
import project6 from "../assets/projects/project6.jpg";

const Work: React.FC = () => (
  <main id="work" className="bg-overlay">
    <h1 className="lg-heading">
      My<span className="text-secondary">Work</span>
    </h1>
    <h2 className="sm-heading">Check out some of my projects...</h2>
    <div className="projects">
      <div className="item">
        <img src={portfolioSite} alt="Project" />
        <a href="https://www.samuelbush.me" className="btn-light">
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> Portfolio Site
        </a>
        <a href="https://github.com/sbush92/Portfolio" className="btn-dark">
          <GitHubIcon style={{ verticalAlign: "middle" }} /> GitHub
        </a>
      </div>
      <div className="item">
        <img src={jobAlerts} alt="Project" />
        <a
          href="https://github.com/sam-bush-projects/job-alerts#readme"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> Job Alerts
        </a>
        <a
          href="https://github.com/sam-bush-projects/job-alerts"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> GitHub
        </a>
      </div>
      <div className="item">
        <img src={aiBootstrap} alt="Project" />
        <a
          href="https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> AI Bootstrap
        </a>
        <a
          href="https://github.com/sam-bush-projects/ai-bootstrap"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> GitHub
        </a>
      </div>
      <div className="item">
        <img src={ieee} alt="Project" />
        <a
          href="https://ieeexplore.ieee.org/document/9249188"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> IEEE
          Publication
        </a>
        <a
          href="https://github.com/sbush92/Virtual-Machine"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> Github
        </a>
      </div>
      <div className="item">
        <img src={graduateProject} alt="Project" />
        <a href="files/Graduate_Project.pdf" className="btn-light">
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> Sentiment
          Analysis with CUDA
        </a>
        <a
          href="https://github.com/sbush92/Sentiment-Analysis"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> Github
        </a>
      </div>
      <div className="item">
        <img src={project4} alt="Project" />
        <a
          href="https://www.overleaf.com/read/ytkvgbhtnvqx"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> Stable Marriage
          Algorithm
        </a>
        <a
          href="https://github.com/sbush92/Stable-Marriage"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> Github
        </a>
      </div>
      <div className="item">
        <img src={project5} alt="Project" />
        <a
          href="https://www.overleaf.com/read/kbtnkkmmsjkz"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} />{" "}
          Two-Wheeled-Robot
        </a>
        <a
          href="https://github.com/sbush92/Two-Wheeled-Robot"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> Github
        </a>
      </div>
      <div className="item">
        <img src={project6} alt="Project" />
        <a
          href="https://github.com/sbush92/Dimension-Reduction"
          className="btn-light"
        >
          <VisibilityIcon style={{ verticalAlign: "middle" }} /> Dimension
          Reduction
        </a>
        <a
          href="https://github.com/sbush92/Dimension-Reduction/blob/main/data_reduction.pdf"
          className="btn-dark"
        >
          <GitHubIcon style={{ verticalAlign: "middle" }} /> Github
        </a>
      </div>
    </div>
  </main>
);

export default Work;
