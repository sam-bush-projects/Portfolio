import React, { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import "./Blog.css";
import { useBlogPosts } from "./useBlogPosts";

const BlogPost: React.FC = () => {
  const { id } = useParams();
  const { blogPosts, loading, error } = useBlogPosts();
  const post = blogPosts.find(
    (candidate) => candidate.id != null && String(candidate.id) === id,
  );

  // The router keeps the list's scroll position, so start each post at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  return (
    <main id="blog" className="blog-post">
      <Link to="/blog" className="post-back">
        All posts
      </Link>
      <h1>
        {post ? (
          (post.title ?? "Untitled Post")
        ) : (
          <>
            Tech<span className="text-secondary">Blog</span>
          </>
        )}
      </h1>
      {loading ? (
        <p className="blog-status">Loading blog post...</p>
      ) : error ? (
        <p className="blog-status blog-status-error">
          Error loading blog post: {error}
        </p>
      ) : post ? (
        <article className="post-full">{post.content ?? ""}</article>
      ) : (
        <p className="blog-status">This blog post doesn't exist.</p>
      )}
    </main>
  );
};

export default BlogPost;
