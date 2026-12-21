"""Playwright smoke tests and 18 screenshot captures for the standalone CarePulse concepts.

Run from this directory with Python Playwright and Chromium installed:
    python run-playwright.py
The prototype uses mock interactions only; no auth/network requests are made.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json

ROOT = Path(__file__).resolve().parent
HTML = (ROOT / "index.html").read_text(encoding="utf-8")
OUTPUT = ROOT.parent / "screenshots-generated"
OUTPUT.mkdir(parents=True, exist_ok=True)
CONCEPTS = ("calm", "night", "guided")
THEMES = ("light", "dark")
VIEWPORTS = {"375": (375, 812), "768": (768, 1024), "1440": (1440, 960)}

def page_html(concept: str, theme: str) -> str:
    marker = "new URLSearchParams(location.search)"
    replacement = f"new URLSearchParams('?concept={concept}&theme={theme}')"
    if HTML.count(marker) != 1:
        raise RuntimeError("Prototype URL parameter marker changed.")
    return HTML.replace(marker, replacement)

results = {"screenshots": [], "checks": []}
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    for concept in CONCEPTS:
        for theme in THEMES:
            for label, (width, height) in VIEWPORTS.items():
                page = browser.new_page(
                    viewport={"width": width, "height": height},
                    color_scheme=theme,
                    reduced_motion="reduce",
                )
                page.goto("about:blank")
                page.set_content(page_html(concept, theme), wait_until="load")
                assert page.locator("main").count() == 1
                assert page.get_by_label("Email address").is_visible()
                assert page.get_by_role("button", name="Continue").is_visible()
                body_classes = page.locator("body").get_attribute("class") or ""
                assert concept in body_classes.split(), (concept, body_classes)
                assert ("dark" in body_classes.split()) == (theme == "dark")
                filename = f"{concept}-{theme}-{label}.png"
                page.screenshot(path=str(OUTPUT / filename), full_page=True)
                results["screenshots"].append(filename)
                page.close()

        page = browser.new_page(
            viewport={"width": 375, "height": 812},
            reduced_motion="reduce",
        )
        page.goto("about:blank")
        page.set_content(page_html(concept, "light"), wait_until="load")
        page.get_by_label("Email address").fill("demo@example.test")
        page.get_by_role("button", name="Continue").click()
        assert page.locator("#code-step").is_visible()
        page.locator("#otp0").evaluate("""el => {
          const transfer = new DataTransfer();
          transfer.setData('text', '123456');
          el.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: transfer, bubbles: true, cancelable: true
          }));
        }""")
        entered = page.locator("#otp input").evaluate_all(
            "els => els.map(input => input.value).join('')"
        )
        assert entered == "123456", (concept, entered)
        page.get_by_role("button", name="Back to email").click()
        assert page.locator("#email-step").is_visible()
        results["checks"].append({
            "concept": concept,
            "email_to_code": "PASS",
            "six_digit_paste": "PASS",
            "back_navigation": "PASS",
        })
        page.close()

    page = browser.new_page(
        viewport={"width": 768, "height": 1024},
        reduced_motion="reduce",
    )
    page.goto("about:blank")
    page.set_content(page_html("calm", "light"), wait_until="load")
    assert page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
    toggle = page.get_by_role("button", name="Toggle theme")
    toggle.focus()
    page.keyboard.press("Enter")
    assert "dark" in (page.locator("body").get_attribute("class") or "").split()
    results["checks"].append({
        "keyboard_theme_toggle": "PASS",
        "reduced_motion_emulation": "PASS",
    })
    browser.close()

results["lighthouse"] = {
    "measured": False,
    "note": "Static concept prototype, not the integrated Next.js authentication routes.",
}
(ROOT.parent / "playwright-results.json").write_text(
    json.dumps(results, indent=2), encoding="utf-8"
)
print(json.dumps({"screenshot_count": len(results["screenshots"]),
                  "checks": results["checks"]}, indent=2))
