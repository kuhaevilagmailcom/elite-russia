"""Browser regression for the MINION MARKET external gift catalog."""
import json
import os
import shutil
import socket
import subprocess
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def get_json(base, path):
    with urllib.request.urlopen(base + path, timeout=3) as response:
        return json.load(response)


def gift(number, market="portals"):
    return {
        "market": market,
        "itemId": str(number),
        "collection": "Mousse Cake",
        "serial": number,
        "nanoAmount": str(number * 1_000_000_000),
        "currency": "GRAM" if market == "portals" else "TON",
        "attributes": {"model": "Angel Cake", "backdrop": "Grey", "symbol": "Nemes"},
        "href": f"https://t.me/portals_market_bot/market?startapp=gift_{number}",
        "slug": f"moussecake-{number}",
        "image": None,
        "listedAt": number,
        "animated": False,
    }


def main():
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    env = {
        key: os.environ[key]
        for key in ("PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LD_LIBRARY_PATH")
        if key in os.environ
    }
    env.update(
        APP_ENV="development",
        APP_URL=base,
        PORT=str(port),
        BIND_HOST="127.0.0.1",
        DB_PATH=":memory:",
        DATABASE_DRIVER="sqlite",
        LIVE_FINANCE_ENABLED="false",
        LIVE_CUSTODY_ENABLED="false",
    )
    server = subprocess.Popen(
        [shutil.which("node") or "node", "--experimental-sqlite", "server-async.mjs"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(80):
            try:
                if get_json(base, "/ready").get("ready"):
                    break
            except OSError:
                pass
            if server.poll() is not None:
                raise RuntimeError("MINION MARKET server exited before becoming ready")
            time.sleep(0.1)
        else:
            raise RuntimeError("MINION MARKET server did not become ready")

        payload = {
            "markets": [
                {"id": "portals", "status": "available", "items": [gift(i) for i in range(1, 32)]},
                {"id": "mrkt", "status": "not_configured", "items": []},
                {"id": "tonnel", "status": "stale", "items": [gift(2, "tonnel")]},
            ]
        }
        offline = False
        errors = []

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.route("https://telegram.org/**", lambda route: route.abort())

            def feed(route):
                if offline:
                    route.fulfill(status=503, body="offline")
                else:
                    route.fulfill(json=payload)

            page.route("**/api/v1/external-markets", feed)
            page.goto(base, wait_until="domcontentloaded")
            expect(page.locator("#catalog-title")).to_have_text("Все лоты")
            expect(page.locator(".gift")).to_have_count(24)
            expect(page.locator("#status")).to_contain_text("из кеша")

            page.get_by_role("button", name="Показать ещё").click()
            expect(page.locator(".gift")).to_have_count(32)
            page.get_by_role("searchbox").fill("mousse #31")
            expect(page.locator(".gift")).to_have_count(1)
            page.get_by_role("button", name="Подробнее: Mousse Cake #31").click()

            detail = page.get_by_role("dialog")
            expect(detail).to_be_visible()
            expect(detail.get_by_text("31 GRAM")).to_be_visible()
            expect(detail.get_by_role("link", name="Открыть лот в Portals")).to_have_attribute(
                "href", "https://t.me/portals_market_bot/market?startapp=gift_31"
            )
            page.keyboard.press("Escape")
            expect(detail).not_to_be_visible()

            page.get_by_role("button", name="Добавить в избранное").click()
            page.get_by_role("button", name="Избранное", exact=True).click()
            expect(page.locator(".gift")).to_have_count(1)
            page.reload()
            page.get_by_role("button", name="Избранное", exact=True).click()
            expect(page.locator(".gift")).to_have_count(1)

            page.get_by_role("link", name="Маркет", exact=True).click()
            page.get_by_role("button", name="Фильтры").click()
            page.get_by_label("Валюта").select_option("TON")
            expect(page.locator(".gift")).to_have_count(1)
            expect(page.locator(".gift .price")).to_have_text("2 TON")
            page.get_by_role("button", name="Сбросить").click()
            page.get_by_role("button", name="MRKT").click()
            expect(page.locator(".gift")).to_have_count(0)
            page.get_by_role("button", name="MRKT").click()

            offline = True
            page.get_by_role("button", name="Обновить лоты").click()
            expect(page.locator("#status")).to_contain_text("Не удалось обновить")
            expect(page.locator(".gift")).to_have_count(24)

            page.get_by_role("link", name="Мои подарки").click()
            expect(page).to_have_url(f"{base}/account?startapp=inventory")
            page.goto(base, wait_until="domcontentloaded")
            expect(page.locator("#catalog-title")).to_have_text("Все лоты")

            for width in (320, 390, 768, 1440):
                page.set_viewport_size({"width": width, "height": 900})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width

            assert not errors, errors
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
    print("MINION MARKET external catalog browser checks passed")


if __name__ == "__main__":
    main()
