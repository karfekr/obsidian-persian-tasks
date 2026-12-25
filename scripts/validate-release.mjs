//? Validates manifest metadata, version consistency, and built release artifacts.
//? Usage:
//?   node scripts/validate-release.mjs                        (metadata & versions)
//?   node scripts/validate-release.mjs --tag 1.0.0            (also check Git tag)
//?   node scripts/validate-release.mjs --artifacts            (also check built files)
//?   node scripts/validate-release.mjs --tag 1.0.0 --artifacts

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, "..");

const args = process.argv.slice(2);
const tagIdx = args.indexOf("--tag");
const rawTag = tagIdx >= 0 ? args[tagIdx + 1] : undefined;
const checkArtifacts = args.includes("--artifacts");

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const REQUIRED_MANIFEST_FIELDS = [
  "id",
  "name",
  "version",
  "minAppVersion",
  "description",
  "author",
];

function readJson(fileName) {
  const filePath = path.join(root, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`✖ Missing required file: ${fileName}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`✖ ${message}`);
  }
}

const manifest = readJson("manifest.json");
const pkg = readJson("package.json");
const versions = readJson("versions.json");

for (const field of REQUIRED_MANIFEST_FIELDS) {
  assert(
    typeof manifest[field] === "string" && manifest[field].trim().length > 0,
    `manifest.json is missing or has empty '${field}' field.`,
  );
}
assert(
  typeof manifest.isDesktopOnly === "boolean",
  "manifest.json field 'isDesktopOnly' must be a boolean.",
);
assert(
  SEMVER_RE.test(manifest.version),
  `manifest.json version '${manifest.version}' is not valid semver.`,
);
assert(
  pkg.version === manifest.version,
  `Version mismatch: package.json (${pkg.version}) !== manifest.json (${manifest.version}).`,
);
assert(
  versions[manifest.version] === manifest.minAppVersion,
  `Version mismatch: versions.json[${manifest.version}] (${versions[manifest.version]}) !== manifest.minAppVersion (${manifest.minAppVersion}).`,
);

if (rawTag !== undefined) {
  assert(rawTag.trim().length > 0, "Provided --tag value is empty.");
  const normalizedTag = rawTag.startsWith("v") ? rawTag.slice(1) : rawTag;
  assert(
    normalizedTag === manifest.version,
    `Tag mismatch: Git tag '${rawTag}' (normalized '${normalizedTag}') !== manifest.json (${manifest.version}).`,
  );
}

console.log(
  `✔ Metadata valid: ${manifest.id} v${manifest.version} (minAppVersion ${manifest.minAppVersion})`,
);

if (checkArtifacts) {
  const requiredArtifacts = ["main.js", "styles.css", "manifest.json"];
  for (const file of requiredArtifacts) {
    const filePath = path.join(root, file);
    assert(fs.existsSync(filePath), `Missing release artifact: ${file}`);
    const stat = fs.statSync(filePath);
    assert(stat.size > 0, `Release artifact is empty: ${file}`);
  }

  for (const mapFile of ["main.js.map", "styles.css.map"]) {
    assert(
      !fs.existsSync(path.join(root, mapFile)),
      `Unexpected source map found in release output: ${mapFile}`,
    );
  }

  const js = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");

  assert(
    !js.includes("sourceMappingURL"),
    "main.js contains a sourceMappingURL reference.",
  );
  assert(
    !css.includes("sourceMappingURL"),
    "styles.css contains a sourceMappingURL reference.",
  );
  assert(
    js.split("\n").length <= 50,
    "main.js does not appear to be minified (too many lines).",
  );
  assert(
    css.split("\n").length <= 20,
    "styles.css does not appear to be minified (too many lines).",
  );
  assert(
    js.startsWith("/*! Persian Tasks v"),
    "main.js is missing the expected license banner.",
  );
  assert(
    css.startsWith("/*! Persian Tasks v"),
    "styles.css is missing the expected license banner.",
  );

  console.log(
    `✔ Release artifacts verified: main.js (${Buffer.byteLength(js, "utf8").toLocaleString("en-US")} bytes), styles.css (${Buffer.byteLength(css, "utf8").toLocaleString("en-US")} bytes), manifest.json`,
  );
}
