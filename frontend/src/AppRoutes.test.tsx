import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AppRoutes from "./AppRoutes";

const PATHS = [
  "/",
  "/about",
  "/work",
  "/blog",
  "/blog/2",
  "/contact",
  "/code-of-conduct",
  "/privacy",
];

describe("test-pyramid", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [] }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  for (const path of PATHS) {
    it(`AC-4: ${path} renders a page with a heading`, () => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>,
      );
      const heading = screen.getByRole("heading", { level: 1 });
      expect(heading.textContent?.trim()).not.toBe("");
    });
  }
});
