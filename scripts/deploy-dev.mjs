import { existsSync, statSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const extensionOutputDir = fileURLToPath(new URL("../extension/dist/", import.meta.url));
const deployDir = process.env.EXTENSION_DEPLOY_DIR;

if (!deployDir) {
  throw new Error("Set EXTENSION_DEPLOY_DIR");
}

if (!existsSync(deployDir) || !statSync(deployDir).isDirectory()) {
  throw new Error(`EXTENSION_DEPLOY_DIR is not an existing directory: ${deployDir}`);
}

await rm(deployDir, { recursive: true, force: true });
await mkdir(deployDir, { recursive: true });
await cp(extensionOutputDir, deployDir, { recursive: true });

console.log(`Deployed extension into ${deployDir}`);
