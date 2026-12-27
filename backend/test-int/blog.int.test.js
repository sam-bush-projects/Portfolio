// Integration tier: createApp against a real local Postgres.
// Needs TEST_DATABASE_URL (default: compose.test.yml on 127.0.0.1:15432).
// Start it with `npm run db:test:up` from the repo root.
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
const createApp = require("../createApp");
const posts = require("../../test-support/fixtures/blog-posts.json");

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://portfolio:portfolio_test@127.0.0.1:15432/portfolio_test";
const SCHEMA = `it_${process.pid}_${Date.now()}`;
const schemaSql = fs.readFileSync(
  path.join(__dirname, "..", "db", "schema.sql"),
  "utf8",
);

/** A client whose unqualified table names resolve to this run's schema. */
async function connect() {
  const client = new Client({
    connectionString: DATABASE_URL,
    options: `-c search_path=${SCHEMA}`,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
  } catch (error) {
    const { hostname, port } = new URL(DATABASE_URL);
    throw new Error(
      `cannot reach the test database at ${hostname}:${port} (${error.message}). Run \`npm run db:test:up\`.`,
      { cause: error },
    );
  }
  return client;
}

async function getBlog(client) {
  const app = createApp(client);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/blog`,
    );
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("test-pyramid", () => {
  let client;

  before(async () => {
    client = await connect();
    await client.query(`CREATE SCHEMA ${SCHEMA}`);
  });

  after(async () => {
    if (!client) return;
    await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await client.end();
  });

  it("AC-10: GET /blog without the blog_posts table returns 500 naming it", async () => {
    const { status, body } = await getBlog(client);
    assert.equal(status, 500);
    assert.match(body.error, /blog_posts/);
  });

  it("AC-9: GET /blog returns the seeded fixture posts", async () => {
    await client.query(schemaSql);
    for (const post of posts) {
      await client.query(
        "INSERT INTO blog_posts (id, title, content) VALUES ($1, $2, $3)",
        [post.id, post.title, post.content],
      );
    }
    const { status, body } = await getBlog(client);
    assert.equal(status, 200);
    assert.deepEqual(
      body.map((row) => row.title).sort(),
      posts.map((post) => post.title).sort(),
    );
  });
});
