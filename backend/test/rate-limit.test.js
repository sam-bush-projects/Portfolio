const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const createApp = require("../createApp");

// A fresh app per call, so each test has its own counts.
async function start(t) {
  const db = {
    queries: 0,
    async query() {
      this.queries += 1;
      return { rows: [] };
    },
  };
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/blog`;

  const get = async (ip) => {
    const headers = ip === undefined ? {} : { "CF-Connecting-IP": ip };
    const response = await fetch(url, { headers });
    const body = await response.json();

    return { status: response.status, headers: response.headers, body };
  };

  return { db, get };
}

// Sends the 100 allowed requests; ip(i) gives each one's header value.
async function useUpLimit(get, ip) {
  for (let i = 0; i < 100; i += 1) {
    const { status } = await get(ip(i));
    assert.equal(status, 200, `request ${i + 1}`);
  }
}

describe("api-rate-limit", () => {
  it("AC-1: the 101st request in a minute answers 429 without querying the database", async (t) => {
    const { db, get } = await start(t);
    await useUpLimit(get, () => "203.0.113.1");

    const { status, headers, body } = await get("203.0.113.1");

    assert.equal(status, 429);
    assert.deepEqual(body, {
      error: "Too many requests, please try again later.",
    });
    const retryAfter = Number(headers.get("retry-after"));
    assert.ok(
      retryAfter >= 1 && retryAfter <= 60,
      `Retry-After: ${headers.get("retry-after")}`,
    );
    assert.equal(db.queries, 100);
    assert.ok(headers.get("ratelimit"), "RateLimit header");
    assert.ok(headers.get("ratelimit-policy"), "RateLimit-Policy header");
    assert.equal(headers.get("x-ratelimit-limit"), null);
  });

  it("AC-2: a different CF-Connecting-IP is not limited", async (t) => {
    const { get } = await start(t);
    await useUpLimit(get, () => "203.0.113.1");
    assert.equal((await get("203.0.113.1")).status, 429);

    assert.equal((await get("203.0.113.2")).status, 200);
  });

  it("AC-3: a missing or invalid CF-Connecting-IP falls back to the connection address", async (t) => {
    const cases = {
      missing: () => undefined,
      invalid: (i) => `not-an-ip-${i}`,
    };

    for (const [name, ip] of Object.entries(cases)) {
      const { get } = await start(t);
      await useUpLimit(get, ip);

      assert.equal((await get(ip(100))).status, 429, `${name} header`);
    }
  });
});
