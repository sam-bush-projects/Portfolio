import React, { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import {
  loadAnalytics,
  measurementId,
  readChoice,
  saveChoice,
  type Choice,
} from "../analytics";

const ConsentBanner: React.FC = () => {
  const id = measurementId();
  const [choice, setChoice] = useState(() => (id ? readChoice() : null));

  useEffect(() => {
    if (id && choice === "accepted") loadAnalytics(id);
  }, [id, choice]);

  if (!id || choice) return null;

  const choose = (next: Choice) => {
    saveChoice(next);
    setChoice(next);
  };

  return (
    <section className="consent-banner" aria-label="Cookie choice">
      <p>
        Can I use Google Analytics cookies to see which pages people read? It
        only loads if you accept.
      </p>
      <div className="actions">
        <Button variant="outlined" onClick={() => choose("accepted")}>
          Accept
        </Button>
        <Button variant="outlined" onClick={() => choose("declined")}>
          Decline
        </Button>
      </div>
    </section>
  );
};

export default ConsentBanner;
