import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "./Home";

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it('AC-5: "See my work" links to /work and "Contact me" to /contact', () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    const work = screen.getByRole("link", { name: "See my work" });
    const contact = screen.getByRole("link", { name: "Contact me" });

    expect(work.getAttribute("href")).toBe("/work");
    expect(contact.getAttribute("href")).toBe("/contact");
  });
});
