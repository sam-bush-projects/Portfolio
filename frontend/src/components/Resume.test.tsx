import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Header from "./Header";
import Home from "./Home";

const RESUME_HREF = "/files/Samuel_Bush_Resume.pdf";

// Resolved from this file, so the test doesn't depend on the cwd.
const RESUME_FILE = path.resolve(
  import.meta.dirname,
  "../../public/files/Samuel_Bush_Resume.pdf",
);

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it('AC-11: Home\'s "Download resume" links to the resume', () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    const resume = screen.getByRole("link", { name: "Download resume" });

    expect(resume.getAttribute("href")).toBe(RESUME_HREF);
    expect(resume.hasAttribute("download")).toBe(true);
  });

  it('AC-11: "Resume" in the top bar and in the phone menu links to the resume', () => {
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    // The bar first: an open menu hides the rest of the page from role queries.
    const bar = screen.getByRole("navigation", { name: "Main" });
    const barLink = within(bar).getByRole("link", { name: "Resume" });
    expect(barLink.getAttribute("href")).toBe(RESUME_HREF);

    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const item = within(screen.getByRole("menu")).getByRole("menuitem", {
      name: "Resume",
    });
    expect(item.getAttribute("href")).toBe(RESUME_HREF);
  });

  it("AC-11: the resume is a PDF in public/files", () => {
    expect(existsSync(RESUME_FILE), `${RESUME_FILE} exists`).toBe(true);
    expect(readFileSync(RESUME_FILE).subarray(0, 5).toString("latin1")).toBe(
      "%PDF-",
    );
  });
});
