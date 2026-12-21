import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const { chromium } = await import("playwright");
const baseURL = process.env.AUTH_UI_BASE_URL || "http://127.0.0.1:3000";
const outputDir = process.env.AUTH_UI_ARTIFACTS || "artifacts/auth-ui-v2";
await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
const externalRequests = new Set();

function record(name) {
  results.push({ name, result: "PASS" });
  process.stdout.write("PASS: " + name + "\n");
}
async function open(route, width = 1440, theme = "dark") {
  const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
  page.on("request", (request) => {
    try { const origin = new URL(request.url()).origin; if (origin !== baseURL) externalRequests.add(origin); } catch {}
  });
  const response = await page.goto(baseURL + route, { waitUntil: "networkidle" });
  assert.equal(response?.status(), 200);
  await page.locator(".auth-v2").waitFor({ state: "visible" });
  return page;
}
try {
  const surfaces = [
    ["/", "patient"],
    ["/doctor/login", "doctor"],
    ["/admin/staff-login", "staff"],
    ["/?admin=true", "admin"],
  ];
  for (const [route, label] of surfaces) {
    for (const theme of ["dark", "light"]) {
      for (const width of [375, 768, 1440]) {
        const page = await open(route, width, theme);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, label + " horizontal overflow at " + width);
        await page.screenshot({ path: path.join(outputDir, label + "-" + theme + "-" + width + ".png"), fullPage: true });
        await page.close();
      }
    }
  }
  record("Four sign-in surfaces render at 375px, 768px and 1440px in light and dark themes");

  const patient = await open("/");
  assert.equal(await patient.locator("header").count(), 1);
  assert.equal(await patient.locator("main").count(), 1);
  assert.equal(await patient.locator("footer").count(), 1);
  assert.ok(await patient.getByLabel("Full name").isVisible());
  assert.ok(await patient.getByLabel("Email address").isVisible());
  await patient.keyboard.press("Tab");
  assert.notEqual(await patient.evaluate(() => document.activeElement?.tagName), "BODY");
  const focusOutline = await patient.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.notEqual(focusOutline, "none");
  const pulseName = await patient.locator(".authv2-pulse-signal").evaluate((element) => getComputedStyle(element).animationName);
  assert.equal(pulseName, "authv2-pulse-run");
  await patient.getByRole("button", { name: "Use light mode" }).click();
  assert.equal(await patient.locator(".auth-v2").getAttribute("data-theme"), "light");
  await patient.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await patient.locator(".authv2-pulse-signal").evaluate((element) => getComputedStyle(element).animationName), "none");
  await patient.close();
  record("Landmarks, keyboard focus, pulse animation, theme toggle and reduced motion");

  const doctor = await open("/doctor/login");
  const doctorPassword = doctor.locator("#doctor-auth-password");
  assert.equal(await doctorPassword.getAttribute("type"), "password");
  await doctor.getByRole("button", { name: "Show password" }).click();
  await doctor.waitForFunction(() => document.querySelector("#doctor-auth-password")?.getAttribute("type") === "text");
  assert.equal(await doctorPassword.getAttribute("type"), "text");
  await doctor.getByRole("button", { name: "Hide password" }).click();
  await doctor.waitForFunction(() => document.querySelector("#doctor-auth-password")?.getAttribute("type") === "password");
  await doctor.close();
  record("Doctor password show/hide control");

  const staff = await open("/admin/staff-login");
  const staffPassword = staff.locator("#staff-auth-password");
  assert.equal(await staffPassword.getAttribute("type"), "password");
  await staff.getByRole("button", { name: "Show password" }).click();
  await staff.waitForFunction(() => document.querySelector("#staff-auth-password")?.getAttribute("type") === "text");
  assert.equal(await staffPassword.getAttribute("type"), "text");
  await staff.getByRole("button", { name: "Hide password" }).click();
  await staff.waitForFunction(() => document.querySelector("#staff-auth-password")?.getAttribute("type") === "password");
  await staff.close();
  record("Staff password show/hide control");

  const admin = await open("/?admin=true");
  assert.ok(await admin.getByRole("heading", { name: "Administrator sign in" }).isVisible());
  const adminPassword = admin.locator("#admin-auth-password");
  assert.equal(await adminPassword.getAttribute("type"), "password");
  await admin.getByRole("button", { name: "Show password" }).click();
  await admin.waitForFunction(() => document.querySelector("#admin-auth-password")?.getAttribute("type") === "text");
  assert.equal(await adminPassword.getAttribute("type"), "text");
  await admin.getByRole("button", { name: "Hide password" }).click();
  await admin.waitForFunction(() => document.querySelector("#admin-auth-password")?.getAttribute("type") === "password");
  await admin.close();
  record("Administrator password show/hide control");

  assert.deepEqual([...externalRequests].sort(), [], "Unexpected external request origins from auth pages: " + [...externalRequests].sort().join(", "));
  record("No external network origins from auth pages");

  const output = {
    status: "PASS",
    results,
    screenshotCount: 24,
    externalRequests: [...externalRequests],
    knownLimitations: [
      "OTP segmented/paste logic and lockout behavior need an authenticated synthetic staging session for complete browser acceptance.",
      "The current OTP server action provides no retryAfter value; the UI does not invent a resend cooldown.",
      "The registration wizard requires a synthetic patient session and staging directory to exercise its live form validation and upload flow."
    ]
  };
  await writeFile(path.join(outputDir, "playwright-results.json"), JSON.stringify(output, null, 2));
  assert.equal(output.status, "PASS");
} finally {
  await browser.close();
}
