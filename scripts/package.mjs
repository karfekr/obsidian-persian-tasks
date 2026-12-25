//? Packages built production artifacts into dist/persian-tasks/ and a release zip.
//? Reads the version dynamically from manifest.json and removes stale dist/zips first.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, "..");

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
);
const pluginId = manifest.id || "persian-tasks";
const version = manifest.version;
if (!version) {
  throw new Error("✖ manifest.json is missing 'version' field.");
}

const requiredFiles = ["main.js", "manifest.json", "styles.css", "LICENSE"];
const optionalFiles = ["THIRD-PARTY.txt"];

for (const file of requiredFiles) {
  if (!fs.existsSync(path.join(root, file))) {
    throw new Error(`✖ Missing required release artifact: ${file}`);
  }
}

const includedFiles = [
  ...requiredFiles,
  ...optionalFiles.filter((file) => fs.existsSync(path.join(root, file))),
];

// Clean previous dist/ and release zip files via existing clean script logic
execFileSync(process.execPath, [path.join(dirname, "clean.mjs"), "--dist"], {
  stdio: "inherit",
});

const stageDir = path.join(root, "dist", pluginId);
fs.mkdirSync(stageDir, { recursive: true });

for (const file of includedFiles) {
  fs.copyFileSync(path.join(root, file), path.join(stageDir, file));
}

const zipName = `${pluginId}-${version}.zip`;
const zipPath = path.join(root, zipName);
const zipEntries = includedFiles.map((file) => `${pluginId}/${file}`);

execFileSync("zip", ["-q", zipPath, ...zipEntries], {
  cwd: path.join(root, "dist"),
  stdio: "inherit",
});

const zipSize = fs.statSync(zipPath).size;
console.log(
  `✔ Packaged ${zipName} (${zipSize.toLocaleString("en-US")} bytes) with: ${includedFiles.join(", ")}`,
);
