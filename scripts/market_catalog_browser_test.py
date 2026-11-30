"""Browser regression for the unified first-party MINION MARKET."""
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

        # All public entry points must serve the same first-party shell.
        for path in ("/", "/?startapp=market", "/markets", "/account?startapp=inventory"):
            with urllib.request.urlopen(base + path, timeout=3) as response:
                html = response.read().decode("utf-8")
                assert 'src="/app.js"' in html, path
                assert 'src="/markets.js"' not in html, path

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
            external_requests = []
            page.on("request", lambda request: external_requests.append(request.url)
                    if "/api/v1/external-markets" in request.url else None)
            page.route("https://telegram.org/**", lambda route: route.abort())
            for path in ("/", "/?startapp=market", "/markets"):
                page.goto(base + path, wait_until="domcontentloaded")
                expect(page.locator("#app")).to_be_attached()
                expect(page.locator("#catalog-title")).to_have_count(0)
            assert not external_requests, external_requests
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
    print("MINION MARKET unified storefront checks passed")


if __name__ == "__main__":
    main()
