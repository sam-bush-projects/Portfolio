import React from "react";
import Button from "@mui/material/Button";

const Contact: React.FC = () => (
  <main id="contact" className="bg-overlay">
    <h1 className="lg-heading">
      Contact <span className="text-secondary">me</span>
    </h1>
    <h2 className="sm-heading">Reach me by email or on LinkedIn.</h2>
    <div className="actions">
      <Button variant="contained" href="mailto:sjbush92@gmail.com">
        Email me
      </Button>
      <span>sjbush92@gmail.com</span>
      <Button
        variant="outlined"
        href="https://www.linkedin.com/in/samuelbush92/"
      >
        LinkedIn
      </Button>
    </div>
  </main>
);

export default Contact;
