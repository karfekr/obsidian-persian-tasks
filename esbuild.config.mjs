//? Builds Persian Tasks JavaScript bundle (main.js) using esbuild.
//? Mirrors Persian Calendar's esbuild.config.mjs convention:
//?   node esbuild.config.mjs production   (minified production build, no sourcemap)
//?   node esbuild.config.mjs              (readable development build, inline sourcemap)
//?   node esbuild.config.mjs --watch      (dev watch mode for both JS and CSS)

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const manifest = JSON.parse(
  readFileSync(path.join(root, "manifest.json"), "utf8"),
);

const args = process.argv.slice(2);
const prod = args.includes("production");
const watchMode = !prod && args.includes("--watch");

const version = manifest.version || pkg.version || "0.0.0";
const license = pkg.license || "GPL-3.0-only";
const banner = `/*! Persian Tasks v${version} | License: ${license} */`;

const buildOptions = {
  entryPoints: [path.join(root, "src", "main.ts")],
  outfile: path.join(root, "main.js"),
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2020",
  platform: "browser",
  treeShaking: true,
  minify: prod,
  drop: prod ? ["debugger"] : [],
  define: {
    "process.env.NODE_ENV": JSON.stringify(prod ? "production" : "development"),
  },
  legalComments: "inline",
  sourcemap: prod ? false : "inline",
  banner: { js: banner },
  logLevel: "info",
};

if (watchMode) {
  const ctx = await esbuild.context(buildOptions);
  const styleWatcher = spawn(
    process.execPath,
    [path.join(root, "scripts", "build-styles.mjs"), "--dev", "--watch"],
    { stdio: "inherit" },
  );

  const shutdown = async () => {
    styleWatcher.kill();
    await ctx.dispose();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await ctx.watch();
  console.log("✔ Watching JS and CSS in development mode...");
} else {
  await esbuild.build(buildOptions);
}
