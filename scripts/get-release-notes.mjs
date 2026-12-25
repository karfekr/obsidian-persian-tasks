//? Extracts release notes for a specific version from CHANGELOG.md when present.
//? Falls back to an empty output so GitHub can auto-generate release notes.
//? Usage:
//?   node scripts/get-release-notes.mjs --tag 1.0.0
//?   node scripts/get-release-notes.mjs --tag v1.0.0 --out release-notes.md

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, "..");

const args = process.argv.slice(2);
const tagIdx = args.indexOf("--tag");
const outIdx = args.indexOf("--out");
const rawTag = tagIdx >= 0 ? args[tagIdx + 1] : undefined;
const outFile = outIdx >= 0 ? args[outIdx + 1] : undefined;

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
);
const version = (rawTag || manifest.version).replace(/^v/, "");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractChangelogSection(content, targetVersion) {
  const escaped = escapeRegExp(targetVersion);
  const headingRe = new RegExp(
    `^##\\s+\\[?v?${escaped}\\]?(?:\\s+[-—–].*|\\s+\\(.*\\))?\\s*$`,
    "m",
  );
  const match = headingRe.exec(content);
  if (!match) return "";

  const start = match.index + match[0].length;
  const rest = content.slice(start);
  const nextHeadingMatch = /^##\s+/m.exec(rest);
  const section = nextHeadingMatch
    ? rest.slice(0, nextHeadingMatch.index)
    : rest;
  return section.trim();
}

const changelogPath = path.join(root, "CHANGELOG.md");
const notes = fs.existsSync(changelogPath)
  ? extractChangelogSection(fs.readFileSync(changelogPath, "utf8"), version)
  : "";

if (outFile) {
  const outPath = path.resolve(root, outFile);
  if (notes) {
    fs.writeFileSync(outPath, `${notes}\n`, "utf8");
    console.log(`✔ Extracted release notes for v${version} to ${outFile}`);
  } else {
    if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
    console.log(
      `ℹ No CHANGELOG.md entry found for v${version}; GitHub will auto-generate release notes.`,
    );
  }
} else if (notes) {
  process.stdout.write(`${notes}\n`);
}
