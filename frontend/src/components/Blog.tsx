import React, { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./Blog.css";
import { useBlogPosts } from "./useBlogPosts";

const POSTS_PER_PAGE = 6;

const Blog: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { blogPosts, loading, error } = useBlogPosts();

  const parsedPage = Number(searchParams.get("page") ?? "1");
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const totalPages = Math.max(1, Math.ceil(blogPosts.length / POSTS_PER_PAGE));
  const currentPage = Math.min(requestedPage, totalPages);
  const startIndex = (currentPage - 1) * POSTS_PER_PAGE;
  const visiblePosts = blogPosts.slice(startIndex, startIndex + POSTS_PER_PAGE);

  useEffect(() => {
    // Clamp ?page= only once posts have loaded: before that totalPages is 1,
    // and clamping would turn every deep link (e.g. ?page=3) into page 1.
    if (loading || requestedPage === currentPage) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);

    if (currentPage <= 1) {
      nextParams.delete("page");
    } else {
      nextParams.set("page", String(currentPage));
    }

    setSearchParams(nextParams, { replace: true });
  }, [loading, currentPage, requestedPage, searchParams, setSearchParams]);

  function handlePageChange(pageNumber: number) {
    const nextParams = new URLSearchParams(searchParams);

    if (pageNumber <= 1) {
      nextParams.delete("page");
    } else {
      nextParams.set("page", String(pageNumber));
    }

    setSearchParams(nextParams);
  }

  return (
    <main id="blog">
      <h1>
        Tech<span className="text-secondary">Blog</span>
      </h1>
      <h2>Greetings tech enthusiasts, learners, and fellow explorers!</h2>

      {loading ? (
        <p className="blog-status">Loading blog posts...</p>
      ) : error ? (
        <p className="blog-status blog-status-error">
          Error loading blog posts: {error}
        </p>
      ) : visiblePosts.length === 0 ? (
        <p className="blog-status">No blog posts are available yet.</p>
      ) : (
        <>
          <section id="blog-posts" className="blog-posts">
            {visiblePosts.map((post, index) => {
              const postKey = post.id ?? `${currentPage}-${index}`;

              return (
                <article key={postKey} className="post">
                  <h5>
                    {post.id != null ? (
                      <Link to={`/blog/${post.id}`}>
                        {post.title ?? "Untitled Post"}
                      </Link>
                    ) : (
                      (post.title ?? "Untitled Post")
                    )}
                  </h5>
                  <p>{post.content ?? ""}</p>
                  {post.id != null && (
                    <span className="post-more" aria-hidden="true">
                      Read more
                    </span>
                  )}
                </article>
              );
            })}
          </section>

          <nav className="pagination" aria-label="Blog pages">
            {Array.from({ length: totalPages }, (_, index) => {
              const pageNumber = index + 1;

              return (
                <button
                  key={pageNumber}
                  type="button"
                  className={
                    pageNumber === currentPage ? "is-active" : undefined
                  }
                  aria-current={pageNumber === currentPage ? "page" : undefined}
                  onClick={() => handlePageChange(pageNumber)}
                >
                  {pageNumber}
                </button>
              );
            })}
          </nav>
        </>
      )}
    </main>
  );
};

export default Blog;
