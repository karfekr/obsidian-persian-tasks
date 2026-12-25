//? Removes generated build and distribution artifacts so builds start clean.
//? Usage:
//?   node scripts/clean.mjs          (removes built files, maps, dist, and zips)
//?   node scripts/clean.mjs --dist   (removes only dist/ and release zip files)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, "..");
const distOnly = process.argv.includes("--dist");

const buildArtifacts = [
  "styles.css",
  "styles.css.map",
  "main.js",
  "main.js.map",
];
const distArtifacts = ["dist"];

function collectReleaseZips() {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /^persian-tasks-.*\.zip$/.test(entry.name),
    )
    .map((entry) => entry.name);
}

const targets = [
  ...(distOnly ? [] : buildArtifacts),
  ...distArtifacts,
  ...collectReleaseZips(),
];

let failed = false;

for (const relativePath of targets) {
  const fullPath = path.resolve(root, relativePath);
  if (!fs.existsSync(fullPath)) continue;
  try {
    fs.rmSync(fullPath, { recursive: true, force: true });
    console.log(`✔ Removed ${relativePath}`);
  } catch (err) {
    failed = true;
    console.error(`✖ Failed to remove ${relativePath}`);
    console.error(err);
  }
}

if (failed) {
  process.exitCode = 1;
}
