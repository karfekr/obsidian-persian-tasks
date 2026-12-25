//? Bundles and minifies styles from src/styles/index.css into styles.css
//? using esbuild (no extra dependencies).
//? Usage:
//?   node scripts/build-styles.mjs            (minified production build)
//?   node scripts/build-styles.mjs --dev      (readable development build)
//?   node scripts/build-styles.mjs --dev --watch

import { existsSync, watch } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

const projectRoot = path.resolve(dirname, "..");
const entryPath = path.join(projectRoot, "src", "styles", "index.css");
const outputPath = path.join(projectRoot, "styles.css");
const stylesDir = path.join(projectRoot, "src", "styles");
const manifestPath = path.join(projectRoot, "manifest.json");

const isDev = process.argv.includes("--dev");
const watchMode = process.argv.includes("--watch");

async function readBanner() {
  const pkg = JSON.parse(
    await fs.readFile(path.join(projectRoot, "package.json"), "utf8"),
  );
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  const version = manifest.version || pkg.version || "0.0.0";
  const license = pkg.license || "GPL-3.0-only";
  return `/*! Persian Tasks v${version} | License: ${license} */`;
}

async function build() {
  const banner = await readBanner();
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: !isDev,
    legalComments: "inline",
    sourcemap: false,
    write: false,
    outfile: outputPath,
    banner: { css: banner },
  });

  const finalCSS = result.outputFiles[0].text;

  let existing = null;
  try {
    existing = await fs.readFile(outputPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  if (existing !== finalCSS) {
    await fs.writeFile(outputPath, finalCSS, "utf8");
  }

  const sizeBytes = Buffer.byteLength(finalCSS, "utf8");
  const modeLabel = isDev ? "dev" : "production";
  console.log(
    `✔ Built "styles.css" (${modeLabel}, ${sizeBytes.toLocaleString("en-US")} bytes)`,
  );
}

async function collectDirectories(rootDir) {
  const dirs = [rootDir];
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      dirs.push(...(await collectDirectories(path.join(rootDir, entry.name))));
    }
  }
  return dirs;
}

async function startWatch() {
  if (!existsSync(stylesDir)) {
    throw new Error(`✖ Missing styles directory: ${stylesDir}`);
  }

  console.log(
    `✔ Watching "${path.relative(projectRoot, stylesDir)}" for CSS changes... (press Ctrl+C to stop)`,
  );

  let timer = null;
  const triggerBuild = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await build();
      } catch (err) {
        console.error("✖ CSS build failed in watch mode:", err);
      }
    }, 150);
  };

  const watchers = [];
  const onEvent = (_event, changedFile) => {
    if (changedFile && !String(changedFile).toLowerCase().endsWith(".css")) {
      return;
    }
    triggerBuild();
  };

  try {
    watchers.push(watch(stylesDir, { recursive: true }, onEvent));
  } catch {
    // Fallback for platforms where fs.watch({ recursive: true }) is unsupported
    const dirs = await collectDirectories(stylesDir);
    for (const dir of dirs) {
      watchers.push(watch(dir, onEvent));
    }
  }

  const closeWatchers = () => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) w.close();
  };
  process.on("SIGINT", () => {
    closeWatchers();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    closeWatchers();
    process.exit(0);
  });
}

await build();
if (watchMode) {
  await startWatch();
}
