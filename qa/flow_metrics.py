"""Selectable measurements. Run with python3 qa/flow_metrics.py <preview URL>."""
from playwright.sync_api import sync_playwright
from shots import CHROME, RECORDS, new_page, seed, shot, state


def toggle(page, label):
    page.get_by_role("group", name="选择记录项目").get_by_role("button", name=label).click()


def close_sheet(page):
    page.keyboard.press("Escape")
    page.locator("dialog[open]").wait_for(state="hidden")


def save(page):
    page.click("button[form=record-form]")
    page.locator("dialog[open]").wait_for(state="hidden")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=CHROME, headless=True)
    context, page = new_page(browser)
    page.set_default_timeout(5000)
    seed(page, state())
    assert page.locator(".metric-tab").count() == 3
    page.click(".dock__cta")
    assert not page.locator("#measure-foot").count()
    page.click(".record-options__toggle")
    toggle(page, "脚长")
    page.fill("#measure-foot", "16.35")
    toggle(page, "头围")
    assert page.input_value("#measure-foot") == "16.35"
    page.wait_for_timeout(500)
    shot(page, "metric-picker.png")
    save(page)
    assert page.locator(".home").get_attribute("data-metric") == "foot"
    assert page.locator(".chart-point").count() == 1
    assert not page.locator(".chart-band").count()

    # Updating the same day with a hidden value must not erase that value.
    page.click(".dock__cta")
    page.click(".record-options__toggle")
    toggle(page, "头围")
    page.fill("#measure-head", "50.2")
    save(page)
    page.click(".dock__cta")
    page.click(".record-options__toggle")
    for label in ("身高", "体重", "头围"):
        toggle(page, label)
    assert page.locator(".measure-row").count() == 1
    assert page.inner_text(".metric-picker__options button:disabled") == "脚长"
    page.fill("#measure-foot", "16.45")
    save(page)
    if page.evaluate("!!navigator.serviceWorker?.controller"):
        context.set_offline(True)
        print("Checking reload and editing offline")
    page.reload(wait_until="networkidle")
    assert page.inner_text(".metric-tab__name").startswith("脚长")
    page.click(".dock__tab:last-child")
    assert page.locator(".entry").count() == 1
    assert "头围" not in page.inner_text(".entry")
    page.click(".entry")
    page.click(".record-options__toggle")
    toggle(page, "头围")
    assert page.input_value("#measure-head") == "50.2"
    assert page.input_value("#measure-foot") == "16.45"
    close_sheet(page)
    context.set_offline(False)
    page.click(".avatar-btn")
    toggle(page, "身高")
    toggle(page, "体重")
    close_sheet(page)
    page.click(".dock__tab:first-child")
    assert page.locator(".metric-tab").count() == 4

    data = state([dict(r, foot=f) for r, f in zip(RECORDS, [11.5, 12.6, 13.4, 14.1, 14.5, 15.4, 15.9, 16.3])])
    data["profiles"][0]["baby"]["metrics"] = ["height", "weight", "head", "foot"]
    seed(page, data)
    page.press("#tab-height", "ArrowLeft")
    page.wait_for_timeout(1200)
    assert page.get_attribute("#tab-foot", "aria-selected") == "true"
    assert "+0.4" in page.inner_text(".standing__verdict")
    assert page.locator(".chart-point").count() == 8
    page.click(".standing__when")
    shot(page, "metric-trend.png")
    page.click(".chart-fs-btn")
    page.wait_for_selector(".chart-card--full")
    page.keyboard.press("Escape")
    page.click(".chart-data summary")
    assert "+0.4" in page.locator("tbody tr").first.inner_text()
    page.click(".chart-data summary")
    for width, height in [(320, 640), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not page.errs, page.errs
    print("PASS measurement visibility, hidden data, reload, foot chart, table, keyboard and widths")
    context.close()
    browser.close()
