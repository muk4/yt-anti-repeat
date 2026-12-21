import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const sourceDir = fileURLToPath(new URL("../extension/", import.meta.url));
const distDir = fileURLToPath(new URL("../extension/dist/", import.meta.url));

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(await readFile(`${sourceDir}manifest.json`, "utf8"));

if (manifest.version !== packageJson.version) {
  throw new Error(`Version mismatch: manifest.json has ${manifest.version}, package.json has ${packageJson.version}`);
}

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

await build({
  entryPoints: ["background.ts", "popup.ts", "contentMain.ts", "contentIsolated.ts"].map((entryFile) => `${sourceDir}src/${entryFile}`),
  outdir: distDir,
  bundle: true,
  format: "iife",
  target: "chrome111",
  logLevel: "info",
});

await cp(`${sourceDir}manifest.json`, `${distDir}manifest.json`);
await cp(`${sourceDir}src/popup.html`, `${distDir}popup.html`);
await cp(`${sourceDir}src/popup.css`, `${distDir}popup.css`);
await cp(`${sourceDir}_locales`, `${distDir}_locales`, { recursive: true });
await cp(`${sourceDir}assets`, `${distDir}assets`, { recursive: true });

console.log(`Built extension into ${distDir}`);
