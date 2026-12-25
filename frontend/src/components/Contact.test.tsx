import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Contact from "./Contact";

// Any North American style number, with or without separators.
const PHONE_NUMBER = /\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/;

const renderContact = () =>
  render(
    <MemoryRouter>
      <Contact />
    </MemoryRouter>,
  ).container;

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC-6: has a mailto: link and a LinkedIn link, and no phone number or tel: link", () => {
    const page = renderContact();

    const email = screen.getByRole("link", { name: "Email me" });
    expect(email.getAttribute("href")).toBe("mailto:sjbush92@gmail.com");
    expect(page.textContent).toContain("sjbush92@gmail.com");

    const linkedIn = screen.getByRole("link", { name: "LinkedIn" });
    expect(linkedIn.getAttribute("href")).toBe(
      "https://www.linkedin.com/in/samuelbush92/",
    );

    expect(page.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
    expect(page.textContent).not.toMatch(PHONE_NUMBER);
    expect(page.textContent).not.toMatch(/phone/i);
  });

  it('is headed "Contact me", with "me" as the accent word', () => {
    renderContact();
    const heading = screen.getByRole("heading", { level: 1 });

    expect(heading.textContent).toBe("Contact me");
    expect(heading.querySelector(".text-secondary")?.textContent).toBe("me");
  });
});
