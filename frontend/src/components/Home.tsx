import React from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import GitHubIcon from "@mui/icons-material/GitHub";
import LinkedInIcon from "@mui/icons-material/LinkedIn";

const Home: React.FC = () => (
  <main id="home" className="bg-overlay">
    <h1 className="lg-heading" data-testid="home-heading">
      Samuel <span className="text-secondary">Bush</span>
    </h1>
    <h2 className="sm-heading">
      Senior IT Engineer at SecurityMetrics, Master of Computer Science
    </h2>
    <div className="actions">
      <Button variant="contained" component={Link} to="/work">
        See my work
      </Button>
      <Button variant="outlined" component={Link} to="/contact">
        Contact me
      </Button>
      <Button
        variant="outlined"
        component="a"
        href="/files/Samuel_Bush_Resume.pdf"
        download
      >
        Download resume
      </Button>
    </div>
    <div className="icons">
      <a href="https://www.linkedin.com/in/samuelbush92/" aria-label="LinkedIn">
        <LinkedInIcon fontSize="large" />
      </a>
      <a href="https://github.com/sbush92" aria-label="GitHub">
        <GitHubIcon fontSize="large" />
      </a>
    </div>
  </main>
);

export default Home;
