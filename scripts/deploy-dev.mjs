import { existsSync, statSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const extensionOutputDir = fileURLToPath(new URL("../extension/dist/", import.meta.url));
const deployDir = process.env.YTAR_EXTENSION_DEPLOY_DIR;

if (!deployDir) {
  throw new Error("Set YTAR_EXTENSION_DEPLOY_DIR to an existing directory");
}

if (!existsSync(deployDir) || !statSync(deployDir).isDirectory()) {
  throw new Error(`YTAR_EXTENSION_DEPLOY_DIR is not an existing directory: ${deployDir}`);
}

if (!existsSync(extensionOutputDir) || !statSync(extensionOutputDir).isDirectory()) {
  throw new Error(`Build output is missing: ${extensionOutputDir}`);
}

await rm(deployDir, { recursive: true, force: true });
await mkdir(deployDir, { recursive: true });
await cp(extensionOutputDir, deployDir, { recursive: true });

console.log(`Deployed extension into ${deployDir}`);
