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
const browserDiagnosticsByPage = new WeakMap();

function record(name) {
  results.push({ name, result: "PASS" });
  process.stdout.write("PASS: " + name + "\n");
}
async function open(route, width = 1440, theme = "dark") {
  const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
  const browserDiagnostics = [];
  browserDiagnosticsByPage.set(page, browserDiagnostics);
  page.on("pageerror", (error) => browserDiagnostics.push("pageerror: " + error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserDiagnostics.push("console: " + message.text());
  });
  page.on("requestfailed", (request) => {
    browserDiagnostics.push("requestfailed: " + request.url() + " (" + (request.failure()?.errorText || "unknown") + ")");
  });
  page.on("request", (request) => {
    try { const origin = new URL(request.url()).origin; if (origin !== baseURL) externalRequests.add(origin); } catch {}
  });
  const response = await page.goto(baseURL + route, { waitUntil: "networkidle" });
  assert.equal(response?.status(), 200);
  const csp = response?.headers()["content-security-policy"] || "";
  assert.match(csp, /script-src[^;]*'nonce-[^']+'[^;]*'strict-dynamic'/, "Strict nonce-based script CSP must be present on " + route);
  const scriptsWithoutNonce = await page.locator("script:not([src])").evaluateAll((scripts) =>
    scripts
      .filter((script) => !["application/json", "application/ld+json"].includes((script.getAttribute("type") || "").toLowerCase()))
      .filter((script) => !script.nonce)
      .map((script) => script.outerHTML.slice(0, 240)),
  );
  assert.deepEqual(scriptsWithoutNonce, [], "Executable inline scripts must carry the response CSP nonce on " + route);
  await page.locator(".auth-v2").waitFor({ state: "visible" });
  const finishingBadge = page.locator(".authv2-finishing-badge");
  await finishingBadge.waitFor({ state: "visible" });
  assert.equal((await finishingBadge.innerText()).trim(), "Care, connected", "The finishing badge must use the English default copy on " + route);
  assertNoCriticalBrowserDiagnostics(page, route);
  return page;
}

function assertNoCriticalBrowserDiagnostics(page, surface) {
  const diagnostics = browserDiagnosticsByPage.get(page) || [];
  const critical = diagnostics.filter((entry) =>
    /Executing inline script violates|Refused to execute inline script|Content Security Policy directive|Minified React error #441|Server Components render|Hydration failed/i.test(entry),
  );
  assert.deepEqual(critical, [], "CSP or React server-render diagnostics on " + surface + ": " + critical.join(" | "));
}

async function toggleThemeAndWait(page, targetTheme) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const currentTheme = await page.locator(".auth-v2").getAttribute("data-theme");
    if (currentTheme === targetTheme) return;

    const buttonName = currentTheme === "dark" ? "Use light mode" : "Use dark mode";
    await page.getByRole("button", { name: buttonName }).click();
    try {
      await page.waitForFunction(
        (expectedTheme) => document.querySelector(".auth-v2")?.getAttribute("data-theme") === expectedTheme,
        targetTheme,
        { timeout: 300 },
      );
      return;
    } catch {
      // The server-rendered control can be visible before React attaches its
      // event handlers. Retry until the hydrated control changes its state.
    }
  }

  const diagnostics = await page.evaluate(() => {
    const root = document.querySelector(".auth-v2");
    const button = document.querySelector(".authv2-header-actions button");
    const reactKeys = (element) => element
      ? Object.keys(element).filter((key) => key.startsWith("__reactProps$") || key.startsWith("__reactFiber$"))
      : [];
    return {
      readyState: document.readyState,
      theme: root?.getAttribute("data-theme") || null,
      mode: root?.getAttribute("data-mode") || null,
      themeButtonText: button?.textContent?.trim() || null,
      themeButtonReactKeys: reactKeys(button),
      authRootReactKeys: reactKeys(root),
      nextScripts: [...document.scripts].map((script) => script.src).filter((src) => src.includes("/_next/")).slice(-20),
      nextChunkResources: performance.getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => name.includes("/_next/static/chunks/"))
        .slice(-30),
    };
  });
  const browserDiagnostics = browserDiagnosticsByPage.get(page) || [];
  throw new Error(
    "Auth theme toggle did not respond after client hydration. Diagnostics: " +
    JSON.stringify({ ...diagnostics, browserDiagnostics: browserDiagnostics.slice(-20) }),
  );
}

async function ensureClientHydrated(page) {
  await toggleThemeAndWait(page, "light");
  await toggleThemeAndWait(page, "dark");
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
  assert.equal(await patient.locator(".PhoneInputCountrySelect").inputValue(), "KE", "The Kenyan patient portal must default phone entry to Kenya");
  await patient.keyboard.press("Tab");
  assert.notEqual(await patient.evaluate(() => document.activeElement?.tagName), "BODY");
  const focusOutline = await patient.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.notEqual(focusOutline, "none");
  const finishingBadge = patient.locator(".authv2-finishing-badge");
  await patient.getByRole("button", { name: "Kiswahili" }).click();
  assert.equal((await finishingBadge.innerText()).trim(), "Huduma zilizounganishwa", "The finishing badge must switch to Swahili with the auth shell language");
  await patient.getByRole("button", { name: "English" }).click();
  assert.equal((await finishingBadge.innerText()).trim(), "Care, connected", "The finishing badge must return to English");
  const pulseName = await patient.locator(".authv2-pulse-signal").evaluate((element) => getComputedStyle(element).animationName);
  assert.equal(pulseName, "authv2-pulse-run");
  await patient.getByRole("button", { name: "Use light mode" }).click();
  assert.equal(await patient.locator(".auth-v2").getAttribute("data-theme"), "light");
  await patient.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await patient.locator(".authv2-pulse-signal").evaluate((element) => getComputedStyle(element).animationName), "none");
  await patient.close();
  record("Landmarks, keyboard focus, pulse animation, theme toggle and reduced motion");

  const doctor = await open("/doctor/login");
  await ensureClientHydrated(doctor);
  const doctorPassword = doctor.locator("#doctor-auth-password");
  assert.equal(await doctorPassword.getAttribute("type"), "password");
  await doctor.locator(".authv2-password-toggle").click();
  await doctor.waitForFunction(() => document.querySelector(".authv2-password-toggle")?.getAttribute("aria-label") === "Hide password");
  await doctor.waitForFunction(() => document.querySelector("#doctor-auth-password")?.type === "text");
  assert.equal(await doctorPassword.getAttribute("type"), "text");
  await doctor.locator(".authv2-password-toggle").click();
  await doctor.waitForFunction(() => document.querySelector("#doctor-auth-password")?.type === "password");
  await doctor.close();
  record("Doctor password show/hide control");

  const staff = await open("/admin/staff-login");
  await ensureClientHydrated(staff);
  const staffPassword = staff.locator("#staff-auth-password");
  assert.equal(await staffPassword.getAttribute("type"), "password");
  await staff.locator(".authv2-password-toggle").click();
  await staff.waitForFunction(() => document.querySelector(".authv2-password-toggle")?.getAttribute("aria-label") === "Hide password");
  await staff.waitForFunction(() => document.querySelector("#staff-auth-password")?.type === "text");
  assert.equal(await staffPassword.getAttribute("type"), "text");
  await staff.locator(".authv2-password-toggle").click();
  await staff.waitForFunction(() => document.querySelector("#staff-auth-password")?.type === "password");
  await staff.close();
  record("Staff password show/hide control");

  const admin = await open("/?admin=true");
  await ensureClientHydrated(admin);
  assert.ok(await admin.getByRole("heading", { name: "Administrator sign in" }).isVisible());
  const adminPassword = admin.locator("#admin-auth-password");
  assert.equal(await adminPassword.getAttribute("type"), "password");
  await admin.locator(".authv2-password-toggle").click();
  await admin.waitForFunction(() => document.querySelector(".authv2-password-toggle")?.getAttribute("aria-label") === "Hide password");
  await admin.waitForFunction(() => document.querySelector("#admin-auth-password")?.type === "text");
  assert.equal(await adminPassword.getAttribute("type"), "text");
  await admin.locator(".authv2-password-toggle").click();
  await admin.waitForFunction(() => document.querySelector("#admin-auth-password")?.type === "password");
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
