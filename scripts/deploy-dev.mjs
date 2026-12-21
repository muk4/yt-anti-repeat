import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const distDir = fileURLToPath(new URL("../extension/dist/", import.meta.url));
const defaultDeployDir = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "yt-anti-repeat-extension") : undefined;
const deployDir = process.env.EXTENSION_DEPLOY_DIR ?? defaultDeployDir;

if (!deployDir) {
  throw new Error("Set EXTENSION_DEPLOY_DIR or define LOCALAPPDATA");
}

await rm(deployDir, { recursive: true, force: true });
await mkdir(deployDir, { recursive: true });
await cp(distDir, deployDir, { recursive: true });

console.log(`Deployed extension into ${deployDir}`);
