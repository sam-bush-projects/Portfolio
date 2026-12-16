// Integration tier: schema.sql + seed.sql against a real local Postgres.
// Needs TEST_DATABASE_URL (default: compose.test.yml on 127.0.0.1:55432).
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
const createApp = require("../createApp");

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://portfolio:portfolio_test@127.0.0.1:55432/portfolio_test";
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

describe("k8s-deploy", () => {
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

  it("AC-4: schema.sql then seed.sql serve the 11 blog posts", async () => {
    await client.query(sql("schema.sql"));
    await client.query(sql("seed.sql"));
    const { status, body } = await getBlog(client);
    assert.equal(status, 200);
    const posts = Array.isArray(body) ? body : (body.posts ?? body.rows);
    assert.ok(Array.isArray(posts), `unexpected body: ${JSON.stringify(body)}`);
    assert.equal(posts.length, 11);
    assert.equal(posts[0].title, "The Genesis: Why Start a Blog?");
    assert.equal(posts.at(-1).title, "Time to renew my CompTIA certs again");
    for (const post of posts) {
      assert.ok(post.content?.length > 0, `post ${post.title} has no content`);
    }
  });
});
