import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const dashPattern = /[\u2013\u2014]/gu;
const ignoredPrefixes = [".agents/", ".opencode/"];
const isWrite = process.argv.includes("--write");

function listRepositoryFiles() {
  const output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  return output.split("\0").filter((file) => file !== "" && !ignoredPrefixes.some((prefix) => file.startsWith(prefix)));
}

function lineAndColumn(text, index) {
  const before = text.slice(0, index);
  const lines = before.split("\n");

  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

const changedFiles = [];
const diagnostics = [];

for (const file of listRepositoryFiles()) {
  const bytes = readFileSync(file);

  if (bytes.includes(0)) {
    continue;
  }

  const text = bytes.toString("utf8");
  const matches = [...text.matchAll(dashPattern)];

  if (matches.length === 0) {
    continue;
  }

  if (isWrite) {
    writeFileSync(file, text.replace(dashPattern, "-"));
    changedFiles.push(file);
  } else {
    for (const match of matches) {
      const { line, column } = lineAndColumn(text, match.index ?? 0);

      diagnostics.push(`${file}:${line}:${column}: en or em dash`);
    }
  }
}

if (diagnostics.length > 0) {
  for (const diagnostic of diagnostics) {
    console.error(diagnostic);
  }

  process.exitCode = 1;
}

if (changedFiles.length > 0) {
  console.log(`Replaced dashes in ${changedFiles.length} file(s).`);
}
