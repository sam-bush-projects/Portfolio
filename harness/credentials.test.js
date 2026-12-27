const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot } = require("./helpers");
const { trackedFiles, scanFiles } = require("./credential-scan");

// Sample shapes, built at run time so this file holds no match itself.
const r = (s, n) => s.repeat(n);
const SAMPLES = {
  "GitHub classic token": "gh" + "p_" + r("a1B2", 9),
  "GitHub OAuth token": "gh" + "o_" + r("Z9y8", 9),
  "GitHub fine-grained token": "github" + "_pat_" + r("A1b2C3", 4),
  "Anthropic key": "sk-" + "ant-" + "api03-" + r("x9Y8", 6),
  "AWS access key": "AK" + "IA" + r("ABCD", 4),
  "private key": "-----BEGIN " + "OPENSSH PRIVATE" + " KEY-----",
  "Slack token": "xo" + "xb-" + r("1234", 4),
  "URL password": "postgres://admin:" + "s3cret" + "Pw@db.example.com/app",
};

function withFiles(contents, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cred-scan-"));
  try {
    const files = Object.entries(contents).map(([name, text]) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, text);
      return file;
    });
    return fn(files, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("guardrails", () => {
  describe("credential scan", () => {
    it("AC-7: no tracked file holds a credential shape", () => {
      const files = trackedFiles();
      assert.ok(files.length > 50, "git ls-files returned too few files");
      const findings = scanFiles(files.map((f) => path.join(repoRoot, f)));
      assert.deepEqual(
        findings.map(
          (f) => `${path.relative(repoRoot, f.file)}:${f.line} ${f.kind}`,
        ),
        [],
      );
    });

    for (const [kind, sample] of Object.entries(SAMPLES)) {
      it(`AC-7: finds a ${kind}, by file and line, without printing it`, () => {
        withFiles(
          { "a.txt": `line one\nconst x = "${sample}";\n` },
          ([file]) => {
            const findings = scanFiles([file]);
            assert.equal(findings.length, 1, JSON.stringify(findings));
            assert.equal(findings[0].file, file);
            assert.equal(findings[0].line, 2);
            assert.equal(findings[0].kind, kind);
            assert.ok(
              !JSON.stringify(findings).includes(sample),
              "a finding must not carry the matched text",
            );
          },
        );
      });
    }

    it("AC-7: placeholders and the test database password are not findings", () => {
      const text = [
        "DATABASE_URL=postgres://app:${DB_PASSWORD}@db/app",
        "url: postgres://portfolio:portfolio_test@127.0.0.1:15432/portfolio_test",
        "token: ${{ secrets.GITHUB_TOKEN }}",
        "see https://github.com/sbush92/Portfolio",
      ].join("\n");
      withFiles({ "ok.yml": text }, ([file]) => {
        assert.deepEqual(scanFiles([file]), []);
      });
    });

    it("AC-7: binary files are skipped", () => {
      const bin = Buffer.concat([
        Buffer.from([0, 1, 2, 0]),
        Buffer.from(SAMPLES["Anthropic key"]),
      ]);
      withFiles({ "x.png": bin }, ([file]) => {
        assert.deepEqual(scanFiles([file]), []);
      });
    });
  });
});
