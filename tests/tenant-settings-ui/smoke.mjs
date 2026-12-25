import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
const baseUrl = process.env.TENANT_SETTINGS_BASE_URL || "http://127.0.0.1:3000";
const outputDirectory = "artifacts/tenant-settings";
await mkdir(outputDirectory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const evidence = [];

try {
  for (const width of [375, 768, 1440]) {
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const response = await page.goto(baseUrl + "/ci-fixtures/tenant-settings?theme=" + theme, { waitUntil: "networkidle" });
      assert.equal(response?.status(), 200);
      await page.getByRole("heading", { level: 1, name: "Tenant settings" }).waitFor();
      await page.getByTestId("preview-name").waitFor();

      const nameInput = page.getByTestId("tenant-display-name");
      await nameInput.fill("Northstar Preview Updated");
      await page.getByTestId("preview-draft").click();
      assert.equal(await page.getByTestId("preview-name").innerText(), "Northstar Preview Updated");
      await page.getByTestId("publish-draft").click();
      await page.getByText("Version published.", { exact: false }).waitFor();
      assert.match(await page.getByTestId("tenant-audit-list").innerText(), /publish/i);

      await nameInput.fill("Unpublished Draft");
      await page.getByTestId("rollback-version").click();
      await page.getByText("Previous snapshot restored", { exact: false }).waitFor();
      assert.equal(await page.getByTestId("preview-name").innerText(), "Northstar Fixture Clinic");
      assert.match(await page.getByTestId("tenant-audit-list").innerText(), /rollback/i);

      const layout = await page.evaluate(() => ({
        viewportWidth: window.innerWidth,
        documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      }));
      assert.ok(layout.documentWidth <= layout.viewportWidth, "Horizontal overflow: " + JSON.stringify(layout));
      assert.deepEqual(errors, [], "Uncaught browser errors: " + errors.join("; "));
      await page.screenshot({ path: outputDirectory + "/" + width + "-" + theme + ".png", fullPage: true });

      const nonceLocator = page.locator("script[nonce]").first();
      const nonce = (await nonceLocator.count()) > 0 ? await nonceLocator.getAttribute("nonce") : null;
      await page.evaluate(({ source, nonceValue }) => {
        const script = document.createElement("script");
        if (nonceValue) script.setAttribute("nonce", nonceValue);
        script.textContent = source;
        document.head.appendChild(script);
      }, { source: axeSource, nonceValue: nonce });
      await page.waitForFunction(() => Boolean(window.axe));
      const violations = await page.evaluate(async () => {
        const result = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
        return result.violations.filter((item) => item.impact === "serious" || item.impact === "critical").map((item) => ({ id: item.id, impact: item.impact, targets: item.nodes.map((node) => node.target) }));
      });
      evidence.push({ width, theme, seriousOrCriticalViolations: violations });
      assert.deepEqual(violations, [], "Serious/critical accessibility violations: " + JSON.stringify(violations));
      await page.close();
    }
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify({ viewports: [375, 768, 1440], themes: ["light", "dark"], fixtureOnly: true, screenshots: 6, evidence }, null, 2));
