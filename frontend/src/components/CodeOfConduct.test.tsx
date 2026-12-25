import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import CodeOfConduct from "./CodeOfConduct";

describe("desktop-look", () => {
  afterEach(() => {
    cleanup();
  });

  it('is headed "Code of Conduct", with "of Conduct" as the accent words', () => {
    render(<CodeOfConduct />);
    const heading = screen.getByRole("heading", { level: 1 });

    expect(heading.textContent).toBe("Code of Conduct");
    expect(heading.querySelector(".text-secondary")?.textContent).toBe(
      "of Conduct",
    );
  });
});
