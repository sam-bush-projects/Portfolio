// Integration tier: schema.sql + seed.sql against a real local Postgres.
// Needs TEST_DATABASE_URL (default: compose.test.yml on 127.0.0.1:15432).
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
const createApp = require("../createApp");

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://portfolio:portfolio_test@127.0.0.1:15432/portfolio_test";
const SCHEMA = `seed_${process.pid}_${Date.now()}`;
const sql = (name) =>
  fs.readFileSync(path.join(__dirname, "..", "db", name), "utf8");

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

// A fresh schema for one describe block, dropped when the block ends.
function freshSchema() {
  const db = {};

  before(async () => {
    db.client = await connect();
    await db.client.query(`CREATE SCHEMA ${SCHEMA}`);
  });

  after(async () => {
    if (!db.client) return;
    await db.client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await db.client.end();
  });

  return db;
}

async function getSeededBlog(client) {
  await client.query(sql("schema.sql"));
  await client.query(sql("seed.sql"));
  return getBlog(client);
}

describe("k8s-deploy", () => {
  const db = freshSchema();

  it("AC-4: schema.sql then seed.sql serve the 21 blog posts", async () => {
    const { status, body } = await getSeededBlog(db.client);
    assert.equal(status, 200);
    const posts = Array.isArray(body) ? body : (body.posts ?? body.rows);
    assert.ok(Array.isArray(posts), `unexpected body: ${JSON.stringify(body)}`);
    assert.equal(posts.length, 21);
    assert.equal(
      posts[0].title,
      "Testing my AI harness: 3.3 times the cost, no better code yet",
    );
    assert.equal(posts[10].title, "Time to renew my CompTIA certs again");
    assert.equal(posts.at(-1).title, "The Genesis: Why Start a Blog?");
    for (const post of posts) {
      assert.ok(post.content?.length > 0, `post ${post.title} has no content`);
    }
  });
});

describe("blog-editorial-style", () => {
  const db = freshSchema();

  it("AC-5: GET /blog returns the 21 seeded posts by id, highest first", async () => {
    const { status, body } = await getSeededBlog(db.client);
    assert.equal(status, 200);
    assert.deepEqual(
      body.map((post) => post.id),
      [
        21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2,
        1,
      ],
    );
    assert.equal(
      body[0].title,
      "Testing my AI harness: 3.3 times the cost, no better code yet",
    );
    assert.equal(body.at(-1).title, "The Genesis: Why Start a Blog?");
  });
});
