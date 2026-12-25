import * as React from "react";
import Button from "@mui/material/Button";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { Link, NavLink } from "react-router-dom";

const LINKS = [
  { label: "Home", to: "/" },
  { label: "About", to: "/about" },
  { label: "Work", to: "/work" },
  { label: "Blog", to: "/blog" },
  { label: "Contact", to: "/contact" },
];

// A file in public/, not a route, so it gets a plain anchor.
const RESUME_HREF = "/files/Samuel_Bush_Resume.pdf";

export default function Header() {
  const [anchorEl, setAnchorEl] = React.useState<null | HTMLElement>(null);
  const open = Boolean(anchorEl);
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget);
  };
  const handleClose = () => {
    setAnchorEl(null);
  };

  return (
    <header>
      <div className="site-bar">
        <Link to="/" className="site-brand">
          Samuel Bush
        </Link>
        <nav aria-label="Main" className="site-links">
          {LINKS.map(({ label, to }) => (
            <NavLink key={to} to={to} end={to === "/"}>
              {label}
            </NavLink>
          ))}
          <a href={RESUME_HREF}>Resume</a>
        </nav>
        <Button
          id="nav-menu-button"
          aria-controls={open ? "nav-menu" : undefined}
          aria-haspopup="true"
          aria-expanded={open ? "true" : undefined}
          onClick={handleClick}
          variant="contained"
        >
          Menu
        </Button>
      </div>
      <Menu
        id="nav-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        slotProps={{
          list: {
            "aria-labelledby": "nav-menu-button",
          },
        }}
      >
        {LINKS.map(({ label, to }) => (
          <MenuItem
            key={to}
            onClick={handleClose}
            component={NavLink}
            to={to}
            end={to === "/"}
          >
            {label}
          </MenuItem>
        ))}
        <MenuItem component="a" href={RESUME_HREF} onClick={handleClose}>
          Resume
        </MenuItem>
      </Menu>
    </header>
  );
}
