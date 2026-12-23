import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core/axe.min.js");
const axeSource = await readFile(axePath, "utf8");
const baseUrl = process.env.CLINICAL_INTELLIGENCE_BASE_URL || "http://127.0.0.1:3000";
const outputDirectory = "artifacts/clinical-intelligence";
await mkdir(outputDirectory, { recursive: true });

const browser = await chromium.launch({ headless: true });
const violations = [];

try {
  for (const width of [375, 768, 1440]) {
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({
        viewport: { width, height: 1000 },
        colorScheme: theme,
      });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      const response = await page.goto(
        baseUrl + "/ci-fixtures/clinical-intelligence?theme=" + theme,
        { waitUntil: "networkidle" },
      );
      assert.equal(response?.status(), 200, "Fixture preview must return HTTP 200.");
      await page.getByRole("heading", { level: 1, name: "Clinical intelligence widgets" }).waitFor();
      await page.getByRole("heading", { level: 2, name: "Doctor workspace" }).waitFor();
      await page.getByRole("heading", { level: 2, name: "Patient workspace" }).waitFor();
      await page.getByRole("link", { name: "Download calendar event" }).waitFor();

      const layout = await page.evaluate(() => ({
        viewportWidth: window.innerWidth,
        documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      }));
      assert.ok(
        layout.documentWidth <= layout.viewportWidth,
        "Horizontal overflow at " + width + "px (" + theme + "): " + JSON.stringify(layout),
      );

      const visibleText = await page.locator("body").innerText();
      assert.ok(!visibleText.includes("NEVER_RETURN_THIS"), "Allow-listed slot projection must not expose fixture patient identifiers.");
      assert.ok(!visibleText.includes("MUST_NOT_LEAK"), "Schedule summary must not expose fixture patient names.");
      assert.deepEqual(pageErrors, [], "No uncaught browser errors at " + width + "px (" + theme + ").");

      await page.screenshot({
        path: outputDirectory + "/" + width + "-" + theme + ".png",
        fullPage: true,
      });

      const nonceLocator = page.locator("script[nonce]").first();
      const nonce = (await nonceLocator.count()) > 0 ? await nonceLocator.getAttribute("nonce") : null;
      await page.evaluate(({ source, nonceValue }) => {
        const script = document.createElement("script");
        if (nonceValue) script.setAttribute("nonce", nonceValue);
        script.textContent = source;
        document.head.appendChild(script);
      }, { source: axeSource, nonceValue: nonce });
      await page.waitForFunction(() => Boolean(window.axe));
      const pageViolations = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
        });
        return result.violations
          .filter((item) => item.impact === "serious" || item.impact === "critical")
          .map((item) => ({
            id: item.id,
            impact: item.impact,
            description: item.description,
            nodes: item.nodes.map((node) => ({
              target: node.target,
              html: node.html,
              failureSummary: node.failureSummary,
            })),
          }));
      });
      violations.push({ width, theme, violations: pageViolations });
      assert.deepEqual(pageViolations, [], "Serious/critical accessibility violations at " + width + "px (" + theme + ").");
      await page.close();
    }
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify({
  viewports: [375, 768, 1440],
  themes: ["light", "dark"],
  screenshots: 6,
  seriousOrCriticalAxeViolations: violations,
  fixtureOnly: true,
}, null, 2));
