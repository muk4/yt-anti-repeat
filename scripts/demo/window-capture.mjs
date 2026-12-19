import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const captureScriptPath = fileURLToPath(new URL("./capture-window.ps1", import.meta.url));
const captureStartTimeoutMs = 10000;

async function waitForFirstFrame(outputDir) {
  const deadline = Date.now() + captureStartTimeoutMs;

  while (Date.now() < deadline) {
    const entries = await readdir(outputDir).catch(() => []);

    if (entries.some((entry) => entry.endsWith(".jpg"))) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error("Window capture did not start");
}

function readTimestampLine(line) {
  const [index, at] = line.trim().split(/\s+/);

  return { at: Number(at), index };
}

function buildTimeline(frames) {
  const output = ["ffconcat version 1.0"];

  for (const [position, frame] of frames.entries()) {
    const nextAt = frames[position + 1]?.at ?? frame.at + 33;
    const duration = Math.max(0.02, (nextAt - frame.at) / 1000);
    const framePath = `frame-${frame.index}.jpg`;

    output.push(`file '${framePath}'`, `duration ${duration.toFixed(3)}`);
  }

  return output;
}

export async function startWindowCapture({ outputDir, framesPerSecond = 30, processName = "brave" }) {
  if (process.platform !== "win32") {
    throw new Error("Window capture needs Windows and PrintWindow");
  }

  await mkdir(outputDir, { recursive: true });

  const intervalMs = Math.round(1000 / framesPerSecond);
  const captureProcess = spawn(
    "powershell",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      captureScriptPath,
      "-OutDir",
      outputDir,
      "-IntervalMs",
      String(intervalMs),
      "-ProcessName",
      processName,
    ],
    { stdio: "inherit" },
  );

  await waitForFirstFrame(outputDir);
  const startedAt = Number(await readFile(join(outputDir, "started.txt"), "utf8"));

  return { captureProcess, startedAt };
}

export async function stopWindowCapture({ captureProcess }, outputDir) {
  await writeFile(join(outputDir, "stop"), "", "utf8");
  await new Promise((resolve) => captureProcess.once("exit", resolve));
}

export async function writeFrameTimeline(outputDir) {
  const timestamps = await readFile(join(outputDir, "timestamps.txt"), "utf8");
  const frames = timestamps
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map(readTimestampLine);
  const timelinePath = join(outputDir, "frames.txt");

  await writeFile(timelinePath, `${buildTimeline(frames).join("\n")}\n`, "utf8");

  return timelinePath;
}
