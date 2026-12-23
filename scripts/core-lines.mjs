// What counts toward a slice's core lines. No imports: the retro job runs
// without `npm ci`.

/**
 * Whether a changed file counts. Lockfiles and shared fixtures don't.
 * @param {string} path repo-relative, `/`-separated
 */
export function isCoreFile(path) {
  if (path.split("/").at(-1) === "package-lock.json") return false;
  return !path.startsWith("test-support/fixtures/");
}

/**
 * Additions plus deletions in core files. A binary file's `-` counts 0.
 * @param {{ path: string, added: string, deleted: string }[]} records
 */
export function coreLines(records) {
  return records
    .filter(({ path }) => isCoreFile(path))
    .reduce(
      (sum, r) => sum + (Number(r.added) || 0) + (Number(r.deleted) || 0),
      0,
    );
}
