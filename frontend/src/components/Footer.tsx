import React from "react";
import { Link } from "react-router-dom";
import { measurementId } from "../analytics";

interface Props {
  onCookieSettings: () => void;
}

const Footer: React.FC<Props> = ({ onCookieSettings }) => (
  <footer id="main-footer">
    Copyright &copy; 2026
    <Link to="/privacy">Privacy</Link>
    {measurementId() && (
      <button type="button" onClick={onCookieSettings}>
        Cookie settings
      </button>
    )}
  </footer>
);

export default Footer;
