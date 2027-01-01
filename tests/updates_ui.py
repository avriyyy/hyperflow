"""Exercise the local release checker with a simulated GitHub response, without fetching any installer."""
import json, os, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
installed = json.loads((root / 'engine/version.json').read_text())['version']
shots = os.environ.get('HF_UI_SCREENSHOTS')
expect.set_options(timeout=10000)

with tempfile.TemporaryDirectory() as home, sync_playwright() as playwright:
    fixture = Path(home) / 'release.json'
    requests = Path(home) / 'requests'
    def publish(version, **options):
        names = [f'Hyperflow_{version}_amd64.deb', f'Hyperflow-{version}-1.x86_64.rpm', f'Hyperflow_{version}_amd64.AppImage']
        release = dict(tag_name='v' + version, prerelease=False, draft=False,
                       body='The circuit simulator now remembers your last sensor settings.',
                       assets=[dict(name=name, size=1024, state='uploaded') for name in names])
        fixture.write_text(json.dumps({**release, **options}))
    publish('9.10.0')
    preload = Path(home) / 'github.mjs'
    preload.write_text("""
import { appendFileSync, readFileSync } from 'node:fs'
const normal = globalThis.fetch
globalThis.fetch = async (url, init) => {
  if (url !== 'https://api.github.com/repos/avriyyy/hyperflow/releases/latest') return normal(url, init)
  appendFileSync(new URL('requests', import.meta.url), 'check\\n')
  return Response.json(JSON.parse(readFileSync(new URL('release.json', import.meta.url))))
}
""")
    env = dict(os.environ, HOME=home, HYPERFLOW_HOME=home, HYPERFLOW_AGENT_PATH=home,
               HYPERFLOW_AGENT_NEWEST='{}', CODEX_HOME=home + '/.codex')
    engine = subprocess.Popen(['node', '--import', preload.as_uri(), 'engine/main.mjs'], cwd=root, env=env,
                              text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    browser = playwright.chromium.launch(channel='chromium')
    errors = []
    try:
        url = json.loads(engine.stdout.readline())['open']
        origin = 'http://' + urlsplit(url).netloc
        page = browser.new_page(viewport={'width': 1366, 'height': 760})
        page.on('pageerror', lambda error: errors.append(str(error)))
        def shot(name):
            if shots:
                page.screenshot(path=str(Path(shots) / (name + '.png')), animations='disabled')
        def settings():
            page.goto(origin + '/app/settings/workspace')
            page.get_by_role('heading', name='Updates').wait_for()
        def home_page():
            page.goto(origin + '/app')
            page.locator('.w-me').wait_for()
        def manual():
            with page.expect_response('**/api/desktop-release?manual') as got:
                page.get_by_role('button', name='Check for updates').click()
            assert got.value.ok
        assert page.request.get(origin + '/api/desktop-release?manual').status == 401
        assert not requests.exists()
        page.goto(url, wait_until='domcontentloaded')
        page.locator('input[name=name]').fill('Dani')
        page.get_by_role('radio', name='Light').click()
        page.get_by_role('button', name='Continue').click()
        page.get_by_role('button', name='Start', exact=True).click()
        page.locator('.w-me').wait_for()
        notice = page.locator('.w-update button')
        expect(notice).to_be_visible(timeout=30000)
        expect(notice).to_contain_text('9.10.0')
        assert requests.read_text() == 'check\n'
        shot('sidebar')
        page.get_by_role('button', name='Hide sidebar').click()
        expect(notice).to_be_visible()
        expect(notice.locator('span')).to_be_hidden()
        shot('folded')
        notice.click()
        box = page.get_by_role('dialog', name='Hyperflow 9.10.0 is available')
        expect(box).to_contain_text('version ' + installed)
        expect(box).to_contain_text('circuit simulator')
        if os.sys.platform.startswith('linux'):
            expect(box.locator('a.w-main')).to_have_count(3)
            expect(box.get_by_role('link', name='Download RPM')).to_have_attribute(
                'href', 'https://github.com/avriyyy/hyperflow/releases/download/v9.10.0/Hyperflow-9.10.0-1.x86_64.rpm')
        shot('details')
        page.keyboard.press('Escape')
        expect(box).to_be_hidden()
        notice.click()
        box.get_by_role('button', name='Skip this version').click()
        expect(notice).to_have_count(0)
        page.reload()
        page.locator('.w-me').wait_for()
        expect(notice).to_have_count(0)
        settings()
        manual()
        expect(page.get_by_text('Download 9.10.0 on GitHub')).to_be_visible()
        page.get_by_role('radio', name='Dark').click()
        expect(page.locator('html')).to_have_attribute('data-studio-theme', 'Dark')
        shot('settings')
        auto = page.get_by_role('checkbox', name='Check automatically')
        auto.uncheck()
        publish('9.10.1')
        manual()
        expect(page.get_by_text('Download 9.10.1 on GitHub')).to_be_visible()
        calls = []
        page.on('request', lambda r: calls.append(r.url) if r.url == origin + '/api/desktop-release' else None)
        home_page()
        expect(notice).to_have_count(0)
        assert not calls
        settings()
        expect(auto).not_to_be_checked()
        auto.check()
        home_page()
        expect(notice).to_contain_text('9.10.1')
        assert requests.read_text().count('check') == 3
        page.set_viewport_size({'width': 1024, 'height': 660})
        page.get_by_role('button', name='Show sidebar').click()
        expect(notice.locator('span')).to_be_visible()
        shot('dark')
        settings()
        fixture.unlink()
        manual()
        expect(page.get_by_text('Could not reach GitHub.', exact=False)).to_be_visible()
        for version in (installed, '0.1.0'):
            publish(version)
            manual()
            expect(page.get_by_text('Hyperflow is up to date.')).to_be_visible()
        home_page()
        expect(notice).to_have_count(0)
        assert not errors, errors
        print('Update UI passed: scheduled check, folded sidebar, modal, skip, manual check, offline, preferences, current and older releases')
    except Exception:
        if shots:
            page.screenshot(path=str(Path(shots) / 'error.png'))
        raise
    finally:
        browser.close()
        engine.stdin.close()
        engine.wait(timeout=15)
