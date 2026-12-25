import { useEffect, useState } from "react";

export type BlogPost = {
  id?: number | string;
  title?: string | null;
  content?: string | null;
};

const BLOG_API_ENDPOINT = import.meta.env.VITE_BLOG_API_ENDPOINT ?? "/api/blog";

/** Loads every blog post once, newest first. */
export function useBlogPosts() {
  const [blogPosts, setBlogPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    async function loadPosts() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(BLOG_API_ENDPOINT);

        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`);
        }

        const data = (await response.json()) as BlogPost[];

        if (isActive) {
          setBlogPosts(Array.isArray(data) ? data : []);
        }
      } catch (fetchError) {
        if (isActive) {
          setError(
            fetchError instanceof Error
              ? fetchError.message
              : "Unable to load blog posts.",
          );
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    }

    void loadPosts();

    return () => {
      isActive = false;
    };
  }, []);

  return { blogPosts, loading, error };
}
