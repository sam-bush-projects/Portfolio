import React from "react";
import { measurementId } from "../analytics";

interface Props {
  onCookieSettings: () => void;
}

const Footer: React.FC<Props> = ({ onCookieSettings }) => (
  <footer id="main-footer">
    Copyright &copy; 2026
    {measurementId() && (
      <button type="button" onClick={onCookieSettings}>
        Cookie settings
      </button>
    )}
  </footer>
);

export default Footer;
