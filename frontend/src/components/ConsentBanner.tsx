import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import {
  declineAnalytics,
  deleteAnalyticsCookies,
  loadAnalytics,
  measurementId,
  readChoice,
  saveChoice,
  type Choice,
} from "../analytics";

interface Props {
  // Opened again from the footer, after a choice.
  reopened: boolean;
  onChoose: () => void;
}

const ConsentBanner: React.FC<Props> = ({ reopened, onChoose }) => {
  const id = measurementId();
  const [choice, setChoice] = useState(readChoice);

  useEffect(() => {
    if (choice !== "accepted") deleteAnalyticsCookies();
    else if (id) loadAnalytics(id);
  }, [id, choice]);

  if (!id || (choice && !reopened)) return null;

  const choose = (next: Choice) => {
    if (next === "accepted") saveChoice(next);
    else declineAnalytics(id);
    setChoice(next);
    onChoose();
  };

  return (
    <section className="consent-banner" aria-label="Cookie choice">
      <p>
        Can I use Google Analytics cookies to see which pages people read? It
        only loads if you accept.{" "}
        <Link to="/privacy">Read the privacy page.</Link>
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
