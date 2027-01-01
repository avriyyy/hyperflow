"""Exercise the updater UI against a simulated native bridge. Never install software on the test host."""
import json, os, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
installed = json.loads((root / 'engine/version.json').read_text())['version']
series, patch = installed.rsplit('.', 1)
upcoming = f'{series}.{int(patch) + 1}'
following = f'{series}.{int(patch) + 2}'
shots = os.environ.get('HF_UI_SCREENSHOTS')
expect.set_options(timeout=10000)
with tempfile.TemporaryDirectory() as home, sync_playwright() as playwright:
    env = dict(os.environ, HOME=home, HYPERFLOW_HOME=home, HYPERFLOW_AGENT_PATH=home,
               HYPERFLOW_AGENT_NEWEST='{}', CODEX_HOME=home + '/.codex')
    engine = subprocess.Popen(['node', 'engine/main.mjs'], cwd=root, env=env,
                              text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    browser = playwright.chromium.launch(channel='chromium')
    errors = []
    try:
        url = json.loads(engine.stdout.readline())['open']
        origin = 'http://' + urlsplit(url).netloc
        page = browser.new_page(viewport={'width': 1366, 'height': 760})
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script("""
            window.actions = []
            const send = action => {
                actions.push(action)
                if (action.startsWith('install/')) change({state:'loading', percent:32})
                if (action === 'enable' || action === 'disable') change({automatic: action === 'enable'})
                if (action === 'check') change({checking:true})
            }
            window.change = patch => {
                window.hyperflowUpdate = { ...window.hyperflowUpdate, ...patch, send }
                dispatchEvent(new Event('hyperflow:update'))
            }
            change({state:'idle', automatic:true})
        """)
        def show(**news):
            page.evaluate('(news) => change(news)', news)
        def shot(name):
            if shots:
                page.screenshot(path=str(Path(shots) / (name + '.png')), animations='disabled')
        def newer(version=upcoming):
            show(state='new', version=version, checking=False, notes='Updates include improvements to circuit simulation and the Agents panel.')
        page.goto(url, wait_until='domcontentloaded')
        page.locator('input[name=name]').fill('Dani')
        page.get_by_role('radio', name='Light').click()
        page.get_by_role('button', name='Continue').click()
        page.get_by_role('button', name='Start', exact=True).click()
        page.locator('.w-me').wait_for()
        notice = page.locator('.w-update')
        for state in ('current', 'offline', 'unsupported'):
            show(state=state)
            expect(notice).to_have_count(0)
        newer()
        details = notice.locator('.w-update-info')
        expect(details).to_contain_text(upcoming)
        button = notice.get_by_role('button', name='Update', exact=True)
        expect(button).to_have_count(1)
        assert page.evaluate('actions') == []
        shot('sidebar')
        page.get_by_role('button', name='Hide sidebar').click()
        expect(details).to_be_visible()
        expect(button).to_be_hidden()
        shot('folded')
        details.click()
        box = page.get_by_role('dialog', name='Hyperflow ' + upcoming)
        expect(box).to_contain_text('version ' + installed)
        expect(box).to_contain_text('circuit simulation')
        expect(box.locator('a,select')).to_have_count(0)
        for text in ('RPM', 'DEB', 'AppImage', '.exe', '.dmg', 'Download'):
            expect(box).not_to_contain_text(text)
        shot('details')
        box.get_by_role('button', name='Update', exact=True).click()
        expect(box.get_by_role('progressbar')).to_have_attribute('value', '32')
        expect(box.get_by_role('button', name='Update', exact=True)).to_have_count(0)
        assert page.evaluate('actions') == ['install/' + upcoming]
        shot('progress')
        show(state='installing')
        expect(box).to_contain_text('Installing')
        show(state='failed', why='download')
        expect(box.get_by_role('alert')).to_contain_text('verify')
        box.get_by_role('button', name='Retry').click()
        assert page.evaluate('actions') == ['install/' + upcoming] * 2
        newer()
        box.get_by_role('button', name='Skip this version').click()
        expect(notice).to_have_count(0)
        page.reload()
        page.locator('.w-me').wait_for()
        newer()
        expect(notice).to_have_count(0)
        newer(following)
        expect(details).to_contain_text(following)
        page.get_by_role('button', name='Show sidebar').click()
        button.click()
        assert page.evaluate('actions') == ['install/' + following]
        page.goto(origin + '/app/settings/workspace')
        page.get_by_role('heading', name='Updates').wait_for()
        page.get_by_role('radio', name='Dark').click()
        expect(page.locator('html')).to_have_attribute('data-studio-theme', 'Dark')
        auto = page.get_by_role('checkbox', name='Check automatically')
        auto.uncheck()
        expect(auto).not_to_be_checked()
        auto.check()
        page.get_by_role('button', name='Check for updates').click()
        assert page.evaluate('actions') == ['disable', 'enable', 'check']
        show(state='offline', checking=False)
        expect(page.get_by_text('Could not check for updates.', exact=False)).to_be_visible()
        show(state='current')
        expect(page.get_by_text('Hyperflow is up to date.')).to_be_visible()
        newer(following)
        shot('settings')
        page.get_by_role('button', name='Update', exact=True).click()
        assert page.evaluate('actions.at(-1)') == 'install/' + following
        page.set_viewport_size({'width': 1024, 'height': 660})
        page.goto(origin + '/app')
        page.locator('.w-me').wait_for()
        newer(following)
        page.get_by_role('button', name='Show sidebar').click()
        expect(button).to_be_visible()
        shot('dark')
        assert not errors, errors
        print('Single Update action passed in sidebar, details and settings. Progress, retry, skip, offline and preferences passed.')
    except Exception:
        if shots:
            page.screenshot(path=str(Path(shots) / 'error.png'))
        raise
    finally:
        browser.close()
        engine.stdin.close()
        engine.wait(timeout=15)
