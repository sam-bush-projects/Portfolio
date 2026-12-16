-- Schema for the blog_posts table read by GET /blog.
-- Used by the integration tests (backend/test-int) and, with seed.sql, by the
-- Postgres in the Kubernetes cluster, which loads both on every start.
-- Specs: docs/specs/test-pyramid.md, docs/specs/k8s-deploy.md
CREATE TABLE IF NOT EXISTS blog_posts (
  id serial PRIMARY KEY,
  title text NOT NULL,
  content text NOT NULL
);
