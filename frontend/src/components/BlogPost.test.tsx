import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import posts from "../../../test-support/fixtures/blog-posts.json";
import Blog from "./Blog";
import BlogPost from "./BlogPost";

const respond = (data: unknown) =>
  vi.fn().mockResolvedValue({ ok: true, json: async () => data });

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/:id" element={<BlogPost />} />
      </Routes>
    </MemoryRouter>,
  );
}

const allPostsHref = () =>
  screen.getByRole("link", { name: "All posts" }).getAttribute("href");

describe("blog-post-pages", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", respond(posts));
    vi.stubGlobal("scrollTo", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('AC-2: a post without an id has no link or "Read more", and /blog/undefined doesn\'t open it', async () => {
    const noId = { title: "No id", content: "Text of the post with no id." };
    vi.stubGlobal("fetch", respond([posts[0], noId]));
    renderAt("/blog");
    await screen.findByText("No id");
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/blog/1"]);
    expect(screen.getAllByText("Read more")).toHaveLength(1);
    cleanup();

    renderAt("/blog/undefined");
    await screen.findByText("This blog post doesn't exist.");
    expect(screen.queryByText(noId.content)).toBeNull();
  });

  it('AC-3: /blog/2 shows Post 2 in full, no other post, and the "All posts" link', async () => {
    renderAt("/blog/2");
    await screen.findByText(posts[1].content);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Post 2",
    );
    for (const other of posts.filter((post) => post.id !== 2)) {
      expect(screen.queryByText(other.title)).toBeNull();
      expect(screen.queryByText(other.content)).toBeNull();
    }
    expect(allPostsHref()).toBe("/blog");
  });

  it("AC-4: /blog/999 says the post doesn't exist and links to all posts", async () => {
    renderAt("/blog/999");
    await screen.findByText("This blog post doesn't exist.");
    expect(allPostsHref()).toBe("/blog");
  });

  it("AC-5: a failed request shows the error and links to all posts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    renderAt("/blog/2");
    await screen.findByText("Error loading blog post: boom");
    expect(allPostsHref()).toBe("/blog");
  });

  it("AC-5: a 500 response shows its status and links to all posts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );
    renderAt("/blog/2");
    await screen.findByText(
      "Error loading blog post: Request failed with status 500",
    );
    expect(allPostsHref()).toBe("/blog");
  });
});
