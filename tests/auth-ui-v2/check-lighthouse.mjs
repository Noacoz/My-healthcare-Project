import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const dir = process.argv[2] || "artifacts/lighthouse";
const jsonFiles = (await readdir(dir)).filter((file) => file.endsWith(".json"));
assert.ok(jsonFiles.length >= 4, "Expected mobile Lighthouse reports for all sign-in surfaces.");
const summary = [];
for (const file of jsonFiles) {
  const report = JSON.parse(await readFile(path.join(dir, file), "utf8"));
  summary.push({
    page: file.replace(".json", ""),
    performance: Math.round((report.categories?.performance?.score ?? 0) * 100),
    accessibility: Math.round((report.categories?.accessibility?.score ?? 0) * 100)
  });
}
console.table(summary);
const belowTarget = summary.filter((item) => item.performance < 90 || item.accessibility < 100);
if (belowTarget.length) {
  process.stderr.write("Mobile Lighthouse target not met: performance >=90, accessibility 100.\n");
  process.exitCode = 1;
}
