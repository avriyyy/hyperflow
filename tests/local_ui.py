"""Offline UI smoke test with a simulated Claude Code process, no provider credentials."""
import json, os, shutil, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
expect.set_options(timeout=30000)
with tempfile.TemporaryDirectory() as home, sync_playwright() as playwright:
    tools = Path(home) / 'bin'
    tools.mkdir()
    # Extensionless test agents use require even when TMPDIR is inside an ESM checkout.
    (tools / 'package.json').write_text('{"type":"commonjs"}')
    shutil.copy(root / 'tests/work/fake/claude', tools / 'claude')
    for command in ['muse', 'agy', 'auggie']:
        shutil.copy(root / 'tests/work/fake/acp', tools / command)
    for command in ['pi-acp', 'qoder', 'kilocode', 'kilo', 'cbc', 'droid', 'amp-acp', 'vtcode']:
        exe = tools / command
        exe.write_text('#!/bin/sh\necho "ACP 1.5.5"\n')
        exe.chmod(0o755)
    slow = tools / 'opencode'
    slow.write_text('#!/bin/sh\nif [ "$1" = models ]; then /bin/sleep 7; echo test/slow-model; else echo "OpenCode 1.0.0"; fi\n')
    slow.chmod(0o755)
    (tools / 'node').symlink_to(shutil.which('node'))
    env = dict(os.environ, HOME=home, HYPERFLOW_HOME=home, HYPERFLOW_AGENT_PATH=str(tools),
               HYPERFLOW_AGENT_NEWEST='{}', CODEX_HOME=home + '/.codex',
               HF_UI_TEST_MCP=str(root / 'engine/mcp.mjs'))
    env.pop('CLAUDE_CONFIG_DIR', None)
    engine = subprocess.Popen(['node', 'engine/main.mjs'], cwd=root, env=env, text=True,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    browser = playwright.chromium.launch(channel='chromium', args=['--renderer-process-limit=2'])
    try:
        url = json.loads(engine.stdout.readline())['open']
        origin = 'http://' + urlsplit(url).netloc
        page = browser.new_page(viewport={'width': 1440, 'height': 860})
        page.set_default_timeout(60000)
        errors, outside, scans = [], [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        def route(r):
            if r.request.url.startswith(origin + '/api/runners') and r.request.method == 'GET':
                scans.append(r.request.url)
                if len(scans) == 1:
                    return r.abort()
            if r.request.url.startswith(origin + '/'):
                return r.continue_()
            outside.append(urlsplit(r.request.url).hostname)
            r.abort()
        page.route('**/*', route)
        page.goto(url, wait_until='domcontentloaded')
        page.locator('input[name=name]').fill('Rani Putri')
        page.get_by_role('radio', name='Dark').click()
        page.get_by_role('button', name='Continue').click()
        page.get_by_role('button', name='Start', exact=True).click()
        page.locator('.w-me').wait_for()
        expect(page.locator('.w-band .w-kinds button')).to_have_count(7)
        expect(page.locator('html')).to_have_attribute('data-studio-theme', 'Dark')
        page.reload()
        page.locator('.w-me').wait_for()
        expect(page.locator('html')).to_have_attribute('data-studio-theme', 'Dark')
        expect(page.locator('.w-me')).to_contain_text('Rani Putri')
        assert page.url.startswith(origin + '/app')
        # Opening a blank tab does not save a file, even when leaving for Home.
        def saved_ids():
            return {p['id'] for p in page.request.get(origin + '/api/account').json()['projects']}
        before = saved_ids()
        page.locator('.w-band .w-kinds button').nth(2).click()
        page.locator('.doc-host .ProseMirror').wait_for()
        assert saved_ids() == before
        page.locator('.w-close').first.click()
        page.locator('.doc-editor').wait_for(state='detached')
        assert saved_ids() == before
        page.goto(origin + '/app', wait_until='domcontentloaded')
        page.locator('.w-band .w-kinds button').nth(2).click()
        page.locator('.doc-host .ProseMirror').focus()
        page.keyboard.insert_text('First saved words')
        for _ in range(100):
            if saved_ids() != before: break
            page.wait_for_timeout(100)
        assert len(saved_ids() - before) == 1
        print('Opening, closing and typing into a new tab passed', flush=True)
        # Template fields should not push paragraph controls beyond the bottom
        # of the window. A field beyond the first 60 should still be editable.
        page.keyboard.insert_text(' '.join('{{Test %d}}' % n for n in range(1, 63)))
        inspector = page.locator('.w-float')
        if inspector.get_attribute('data-open') != 'true':
            inspector.get_by_role('button', name='Properties', exact=True).click()
        expect(inspector.get_by_role('tab', name='Format')).to_have_attribute('aria-selected', 'true')
        expect(inspector.get_by_label('First', exact=True)).to_be_visible()
        inspector.get_by_role('tab', name='Format').press('ArrowRight')
        expect(inspector.get_by_role('tab', name='Page')).to_have_attribute('aria-selected', 'true')
        inspector.get_by_role('tab', name='Fields').click()
        expect(inspector.locator('.doc-fill')).to_have_count(7)
        inspector.get_by_role('button', name='Show Test 1 on the page', exact=True).click()
        expect(inspector.get_by_label('Field name', exact=True)).to_have_count(0)
        expect(inspector.get_by_label('Test 7', exact=True)).to_be_in_viewport()
        inspector.get_by_role('button', name='Next fields').click()
        expect(inspector.get_by_label('Test 8', exact=True)).to_be_visible()
        inspector.get_by_role('searchbox').fill('Test 62')
        inspector.get_by_label('Test 62', exact=True).fill('Found')
        expect(page.locator('.doc-host .ProseMirror')).to_contain_text('Found')
        inspector.get_by_role('tab', name='Format').click()
        assert inspector.bounding_box()['height'] < 440
        print('Compact document properties, keyboard navigation and field search passed', flush=True)
        def create(kind):
            response = page.request.post(origin + '/api/create', headers={'origin':origin},
                                         data=dict(name='Local ' + kind, kind=kind, folder=''))
            assert response.ok, response.text()
            page.goto(origin + '/app/file/' + response.json()['id'])
        create('doc')
        page.locator('.doc-editor').first.wait_for()
        page.keyboard.press('Control+j')
        panel = page.get_by_role('complementary', name='Agents', exact=True)
        expect(panel.get_by_title('Who does it')).to_contain_text('Opus', timeout=60000)
        assert len(scans) >= 2, 'a dropped scan must be retried'
        assert panel.get_by_title('Who does it').evaluate("""button => {
          const picker = button.getBoundingClientRect()
          const next = button.closest('.w-who').nextElementSibling.getBoundingClientRect()
          return next.left - picker.right >= 0 && next.left - picker.right <= 8
        }""")
        panel.get_by_title('Who does it').click()
        rail = page.locator('.w-pick-rail')
        for kind, logo in [('muse','muse'), ('antigravity','antigravity'), ('auggie','auggie'),
                           ('pi','pi'), ('qoder','qoder'), ('kilo','kilocode'), ('codebuddy','codebuddy'),
                           ('droid','droid'), ('amp','amp'), ('vtcode','vtcode')]:
            icon = rail.locator(f'[data-kind="{kind}"] [data-brand="{logo}"] i')
            expect(icon).to_have_count(1, timeout=45000)
            assert icon.evaluate(r'''async i => {
              const style = getComputedStyle(i)
              const url = (style.maskImage === 'none' ? style.backgroundImage : style.maskImage).match(/url\("([^"]+)"\)/)?.[1]
              if (!url) return false
              if (['muse','antigravity'].includes(i.parentElement.dataset.brand) && !url.includes('/color/')) return false
              const img = new Image()
              img.src = url
              await img.decode()
              return img.naturalWidth > 0 && i.getBoundingClientRect().width > 0
            }''')
        rail.get_by_role('button', name='Muse Code').click()
        models = page.locator('.w-pick-list [data-pick]')
        levels = page.locator('.w-pick-levels')
        expect(models).to_have_count(2)
        expect(models.first).to_contain_text('Muse Ember 9.9')
        expect(levels).to_have_count(0)
        assert not (tools / 'agy.log').exists()
        rail.locator('[data-kind="antigravity"]').click()
        expect(models.first).to_contain_text('Air')
        expect(models.last).to_contain_text('Cloud')
        expect(levels.locator('small').first).to_have_text('Air')
        expect(levels.get_by_role('radio')).to_have_count(2)
        rail.locator('[data-kind="auggie"]').click()
        expect(models.first).to_contain_text('Legacy model')
        expect(levels).to_have_count(0)
        rail.locator('[data-kind="pi"]').click()
        expect(page.locator('.w-pick-list')).to_contain_text('Could not load models')
        expect(levels).to_have_count(0)
        rail.get_by_role('button', name='Muse Code').click()
        expect(models.first).to_contain_text('Muse Ember 9.9')
        for command in ['muse', 'agy', 'auggie']:
            assert (tools / (command + '.log')).read_text().splitlines() == ['initialize', 'session/new', 'session/close']
        page.keyboard.press('Escape')
        print('Agent icons, aliases and Muse model list passed', flush=True)
        page.evaluate('''() => {
          window.controls = new Set()
          window.motion = { positions: new Set(), peak: 0, moods: new Set() }
          const observe = () => {
            const icon = document.querySelector('.w-send > svg')
            if (icon) {
              const btn = icon.parentElement, a = btn.getBoundingClientRect(), b = icon.getBoundingClientRect()
              const form = btn.closest('form').getBoundingClientRect()
              const equalInset = Math.abs((form.right - a.right) - (form.bottom - a.bottom)) < 0.5
              if (equalInset && a.width === a.height && b.width === b.height && Math.abs(a.left+a.right-b.left-b.right) < 0.1 && Math.abs(a.top+a.bottom-b.top-b.bottom) < 0.1)
                controls.add(btn.getAttribute('aria-label'))
            }
            const cursors = document.querySelectorAll('.crew-one')
            motion.peak = Math.max(motion.peak, cursors.length)
            for (const c of cursors) {
              if (!c.style.transform || getComputedStyle(c).visibility === 'hidden') continue
              motion.positions.add(c.style.transform)
              motion.moods.add(c.dataset.mood)
            }
            requestAnimationFrame(observe)
          }
          observe()
        }''')
        panel.locator('textarea').fill('Write the opening in Bandung')
        page.keyboard.press('Enter')
        expect(page.locator('.doc-editor').get_by_text('We open in Bandung.').first).to_be_visible(timeout=30000)
        final_responses = panel.locator('.w-theirs').filter(has_text='The page now opens').locator('.w-answer')
        expect(final_responses).to_have_count(1, timeout=45000)
        expect(final_responses.first).to_contain_text('Opus')
        expect(panel.locator('.w-answer')).to_have_count(1)
        expect(page.locator('.w-tab[data-tint], .w-to-agents [data-agent]')).to_have_count(0)
        page.context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=origin)
        final_responses.first.get_by_role('button', name='Copy response').click()
        copied = page.evaluate('navigator.clipboard.readText()')
        assert 'I will write a **short opening**' in copied and 'The page now opens' in copied
        assert '|---|:---:|---:|' in copied
        expect(panel.locator('.w-reply-grid th')).to_have_count(3)
        expect(panel.locator('.w-reply-grid td code')).to_have_text('A|B')
        expect(panel.locator('.w-theirs p b').filter(has_text='Example')).to_have_count(1)
        panel.get_by_role('button', name='Expand table').click()
        dialog = page.get_by_role('dialog', name='Table')
        dialog.get_by_role('button', name='Copy table').click()
        expect(dialog.get_by_role('button', name='Copied', exact=True)).to_be_visible()
        assert page.evaluate('navigator.clipboard.readText()').replace('\r\n', '\n') == 'Test\tOutput\tStatus\nFan\tA|B\tOK'
        page.keyboard.press('Escape')
        expect(dialog).to_have_count(0)
        def paste_into_document(last_cell):
            page.locator('.doc-host .ProseMirror').focus()
            page.keyboard.press('Control+v')
            cell = page.get_by_role('button', name=last_cell, exact=True)
            expect(cell).to_have_count(1)
            page.locator('.doc-host .ProseMirror').focus()
            page.keyboard.press('Control+z')
            expect(cell).to_have_count(0)
        paste_into_document('Edit row 2 column 3')
        panel.get_by_role('button', name='Copy code').click()
        expect(panel.locator('.w-reply-code').get_by_role('button', name='Copied')).to_be_visible()
        assert page.evaluate('navigator.clipboard.readText()').replace('\r\n', '\n') == 'if (n < 2) {\n  n++\n}'
        paste_into_document('Edit row 2 column 2')
        talk = panel.locator('.w-talk')
        jump = panel.get_by_role('button', name='Jump to latest')
        def at_latest():
            page.wait_for_function('''() => {
              const talk = document.querySelector('.w-talk')
              return talk && talk.scrollHeight > talk.clientHeight && talk.scrollHeight - talk.scrollTop - talk.clientHeight < 3
            }''')
            expect(jump).to_have_count(0)
        talk.evaluate("el => el.style.maxHeight = '160px'")
        at_latest()
        talk.evaluate('el => el.scrollTop -= 12')
        expect(jump).to_be_visible()
        jump.click()
        at_latest()
        talk.evaluate('el => el.scrollTop = 0')
        expect(jump).to_be_visible()
        motion = page.evaluate('() => [motion.peak, motion.positions.size, [...motion.moods]]')
        print('Cursor count, distinct positions and moods', motion, flush=True)
        assert sorted(page.evaluate('() => [...controls]')) == ['Send', 'Stop']
        assert motion[0] == 1 and motion[1] > 2, motion
        def latest_prompt():
            events = map(json.loads, (tools / 'claude.log').read_text().splitlines())
            return [event['prompt'] for event in events if 'prompt' in event][-1]
        assert '"Rani Putri"' in latest_prompt()
        assert page.request.post(origin + '/api/profile', headers={'origin':origin},
                                 data=dict(name='Rani', photo='')).ok
        def include_legacy_reply(route):
            if route.request.method != 'GET' or urlsplit(route.request.url).path.count('/') != 3:
                return route.fallback()
            response = route.fetch()
            task = response.json()
            first = next((m for m in task.get('said', []) if m['who'] == 'agent' and m['text'].startswith('The page now opens')), None)
            if first:
                first.pop('response', None)
            route.fulfill(response=response, json=task)
        page.route(origin + '/api/tasks/*', include_legacy_reply)
        panel.locator('textarea').fill('Write another opening in Bandung slowly')
        panel.locator('textarea').press('Enter')
        expect(panel.locator('.w-theirs').filter(has_text='I will write a short opening').last).to_be_visible(timeout=20000)
        expect(panel.get_by_role('button', name='Stop', exact=True)).to_be_visible()
        expect(page.locator('.w-to-agents [data-agent]')).to_have_count(1)
        assert page.locator('.w-tab[data-on]').first.evaluate("e=>getComputedStyle(e,'::before').animationName") == 'none'
        expect(panel.locator('.w-answer')).to_have_count(1)
        expect(panel.locator('.w-sign[data-live] .flowy')).to_have_count(0)
        at_latest()
        talk.evaluate('el => { el.scrollTop = 0 }')
        expect(jump).to_be_visible()
        expect(final_responses).to_have_count(2, timeout=60000)
        assert talk.evaluate('el => el.scrollTop') < 3
        jump.press('Enter')
        at_latest()
        # The button must resume following, including later changes in height.
        talk.evaluate("el => el.style.maxHeight = '115px'")
        at_latest()
        talk.evaluate('el => el.scrollTop = 0')
        expect(jump).to_be_visible()
        talk.evaluate('el => el.scrollTop = el.scrollHeight')
        at_latest()
        talk.evaluate("el => el.style.maxHeight = '160px'")
        for _ in range(100):
            if '"Rani"' in latest_prompt():
                break
            page.wait_for_timeout(100)
        assert '"Rani"' in latest_prompt() and '"Rani Putri"' not in latest_prompt()
        expect(panel.locator('textarea')).to_be_enabled(timeout=20000)
        expect(page.locator('.doc-editor').get_by_text('We open in Bandung.', exact=True)).to_have_count(2, timeout=20000)
        expect(final_responses).to_have_count(2)
        at_latest()
        expect(panel.locator('.w-answer').filter(has_text='Opus')).to_have_count(2)
        for answer in panel.locator('.w-answer').filter(has_text='Opus').all():
            expect(answer.get_by_role('img', name='Claude Code')).to_be_visible()
        expect(panel.get_by_title('Model from conversation settings')).to_contain_text('Opus')
        page.unroute(origin + '/api/tasks/*', include_legacy_reply)
        print('Response footers, legacy model labels, clipboard, scrolling and display names passed', flush=True)
        editor = page.locator('.doc-host .ProseMirror')
        editor.focus()
        page.keyboard.press('Control+a')
        page.keyboard.insert_text('k' * 130)
        indent = page.get_by_role('button', name='Right paragraph indent', exact=True)
        margin = page.get_by_role('button', name='Right margin', exact=True)
        def check_edge():
            page.wait_for_function("""() => {
              const paragraph = document.querySelector('.doc-paragraph')
              if (!paragraph?.querySelector('.doc-wrap')) return false
              const range = document.createRange()
              range.selectNodeContents(paragraph)
              const marker = document.querySelector('[aria-label="Right paragraph indent"]').getBoundingClientRect()
              const right = Math.max(...Array.from(range.getClientRects(), r => r.height ? r.right : 0))
              const gap = marker.left + marker.width / 2 - right
              return gap >= -1 && gap < 12
            }""")
        expect(indent).to_have_attribute('title', 'Right paragraph indent · 0 mm')
        check_edge()
        assert abs(indent.bounding_box()['x'] - margin.bounding_box()['x']) < 1
        indent.press('ArrowLeft')
        expect(indent).to_have_attribute('title', 'Right paragraph indent · 1 mm')
        check_edge()
        assert indent.bounding_box()['x'] < margin.bounding_box()['x']
        print('Right indent and wrapped text align', flush=True)
        create('doc')
        page.locator('.doc-editor').first.wait_for()
        if not panel.is_visible():
            page.keyboard.press('Control+j')
        panel.get_by_title('Who does it').click()
        rail.locator('[data-kind="antigravity"]').click()
        models.filter(has_text='Cloud').click()
        levels.get_by_role('radio', name='High', exact=True).click()
        page.keyboard.press('Escape')
        panel.locator('textarea').fill('Check the selected model')
        panel.locator('textarea').press('Enter')
        expect(panel).to_contain_text('Sample reply from ACP', timeout=20000)
        expect(panel.locator('.w-answer').last).to_contain_text('Cloud · High')
        expect(page.locator('.w-tab[data-tint], .w-to-agents [data-agent]')).to_have_count(0)
        assert (tools / 'agy.log').read_text().splitlines()[-3:] == [
            'session/set_config_option engine=cloud', 'session/set_config_option depth=high', 'session/prompt']
        print('Selected model and reasoning reached the simulated agent', flush=True)
        composer = panel.locator('textarea')
        question = panel.get_by_role('region', name='Question from agent')
        composer.fill('Question regression with choices')
        composer.press('Enter')
        expect(question).to_contain_text('Which mode should I use?')
        if os.environ.get('HF_UI_SCREENSHOTS'):
            panel.screenshot(path=str(Path(os.environ['HF_UI_SCREENSHOTS']) / 'agent-question.png'))
        question.get_by_role('button', name='Practice mode').click()
        expect(panel.locator('.w-mine').last).to_have_text('Practice mode')
        expect(question).to_have_count(0)
        # Finish the reply first. A message sent mid-tool is delivered in the tool
        # result, whereas the simulated ACP agent reads only the next prompt.
        expect(panel.locator('.w-theirs').filter(has_text='Sample reply from ACP').locator('.w-answer')).to_have_count(2)
        expect(panel.get_by_role('button', name='Send', exact=True)).to_be_visible()
        composer.fill('Question regression with free text')
        composer.press('Enter')
        expect(question).to_contain_text('Which mode should I use?')
        question.get_by_role('button', name='Write your own answer').click()
        expect(composer).to_be_focused()
        composer.fill('Use a two-stage trial')
        composer.press('Enter')
        expect(panel.locator('.w-mine').last).to_have_text('Use a two-stage trial')
        expect(question).to_have_count(0)
        print('Question cards, quick answers and custom answers passed', flush=True)
        create('diagram')
        page.get_by_role('button', name='More shapes', exact=True).first.click()
        page.locator('.diagram-shelf').first.wait_for()
        create('circuit')
        page.locator('.circuit-canvas').wait_for()
        page.wait_for_function("document.querySelector('.circuit-world')?.style.transform.includes('scale')")
        # Standalone SVG images need their own namespace bindings, even when inline SVG works.
        expect(page.locator('.circuit-start img')).to_have_count(3)
        page.locator('.circuit-shelf img').first.wait_for()
        page.wait_for_function('''() => [...document.querySelectorAll('.circuit-start img, .circuit-shelf img')]
          .every(img => img.hasAttribute('src'))''')
        broken = page.locator('.circuit-start img, .circuit-shelf img').evaluate_all('''async images =>
          (await Promise.all(images.map(async img => {
            img.loading = 'eager'
            try { await img.decode() } catch { return img.parentElement.textContent }
          }))).filter(name => name != null)''')
        assert not broken, broken
        print('Circuit starter and shelf previews decoded', flush=True)
        scales = page.locator('.circuit-world').evaluate('''async world => {
          const scale = () => new DOMMatrix(getComputedStyle(world).transform).a
          const canvas = world.closest('.circuit-canvas')
          const {left,top,width,height} = canvas.getBoundingClientRect()
          const y = top + height * 0.5
          const x = [0.5, 0.6, 0.7, 0.4, 0.3, 0.8, 0.2].map(n => left + width*n)
            .find(px => canvas.contains(document.elementFromPoint(px, y)))
          if (!x) throw Error('No exposed canvas')
          const before = scale(), windowScale = visualViewport.scale
          if (!canvas.contains(document.elementFromPoint(x, y))) throw Error('Pinch point outside canvas')
          window.hyperflowPinch(0.8, x, y)
          await new Promise(requestAnimationFrame)
          const smaller = scale()
          if (!canvas.contains(document.elementFromPoint(x, y))) throw Error('Pinch point outside canvas')
          window.hyperflowPinch(1.25, x, y)
          await new Promise(requestAnimationFrame)
          return [before, smaller, scale(), windowScale, visualViewport.scale]
        }''')
        assert scales[1] < scales[0] and abs(scales[2]-scales[0]) < 0.001 and scales[3] == scales[4], scales
        if panel.is_visible():
            page.keyboard.press('Control+j')
            expect(panel).to_be_hidden()
        parts = page.get_by_role('button', name='Parts', exact=True)
        for width in [1440, 1060, 610, 420]:
            page.set_viewport_size({'width': width, 'height': 860})
            page.get_by_role('button', name='Hide parts', exact=True).click()
            expect(parts).to_be_visible()
            geometry = parts.evaluate('''button => {
              const parts = button.getBoundingClientRect()
              const tab = button.closest('.circuit-top').querySelector('.circuit-views button').getBoundingClientRect()
              const tabs = button.closest('.circuit-top').querySelector('.circuit-views').getBoundingClientRect()
              const clipped = button.scrollWidth > button.clientWidth
              const overlaps = parts.left < tabs.right && parts.right > tabs.left
              const offscreen = parts.left < 0 || parts.right > innerWidth || tabs.left < 0 || tabs.right > innerWidth
              return { top: Math.abs(parts.top - tab.top), clipped, overlaps, offscreen }
            }''')
            assert geometry == dict(top=0, clipped=False, overlaps=False, offscreen=False), (width, geometry)
            if os.environ.get('HF_UI_SCREENSHOTS'):
                page.screenshot(path=str(Path(os.environ['HF_UI_SCREENSHOTS']) / f'circuit-parts-{width}.png'))
            parts.click()
            expect(page.get_by_role('complementary', name='Parts', exact=True)).to_be_visible()
        print('Parts aligns with circuit tabs and reopens at four widths', flush=True)
        page.set_viewport_size({'width': 1440, 'height': 860})
        page.locator('.circuit-start').get_by_role('button', name='Arduino Uno', exact=True).click()
        nav = page.locator('.circuit-zoom')
        properties = page.get_by_role('complementary', name='Panel', exact=True)
        for width, height in [(1440, 520), (860, 650), (610, 800), (420, 640)]:
            page.set_viewport_size({'width': width, 'height': height})
            if properties.get_attribute('data-open') != 'true':
                properties.get_by_role('button', name='Properties', exact=True).click()
            expect(properties).to_have_attribute('data-open', 'true')
            page.get_by_role('button', name='Hide parts', exact=True).click()
            nav.evaluate('''el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))''')
            geometry = nav.evaluate('''el => {
              const main = el.closest('.w-main-area')
              const panel = main.querySelector('.w-float').getBoundingClientRect()
              const tools = main.querySelector('.w-tools').getBoundingClientRect()
              const bar = el.getBoundingClientRect()
              const box = main.getBoundingClientRect()
              const overlaps = bar.left < tools.right && bar.right > tools.left && bar.top < tools.bottom && bar.bottom > tools.top
              return {
                equalWidth: Math.abs(bar.width - panel.width) < 1,
                equalRight: Math.abs(bar.right - panel.right) < 1,
                bottom: box.bottom - bar.bottom < 20,
                panelGap: bar.top - panel.bottom,
                panelAboveTools: innerWidth > 620 || panel.bottom <= tools.top,
                overlaps,
              }
            }''')
            assert geometry['equalWidth'] and geometry['equalRight'] and geometry['bottom'] and geometry['panelGap'] >= 4 and geometry['panelAboveTools'] and not geometry['overlaps'], (width, geometry)
            scale = page.locator('.circuit-world').evaluate('el => new DOMMatrix(getComputedStyle(el).transform).a')
            nav.get_by_role('button', name='Zoom in', exact=True).click()
            page.wait_for_function('(scale) => new DOMMatrix(getComputedStyle(document.querySelector(".circuit-world")).transform).a > scale', arg=scale)
            nav.get_by_role('button', name='Actual size', exact=True).click()
            if os.environ.get('HF_UI_SCREENSHOTS'):
                page.screenshot(path=str(Path(os.environ['HF_UI_SCREENSHOTS']) / f'circuit-navigation-{width}.png'))
            parts.click()
        print('Circuit navigation alignment, panel clearance and zoom passed at four sizes', flush=True)
        page.set_viewport_size({'width': 1440, 'height': 860})
        def post(path, data):
            response = page.request.post(origin + '/api/' + path, headers={'origin': origin}, data=data)
            assert response.ok, response.text()
            return response.json()
        post('folder', dict(name='Diagram project', org=''))
        diagram = post('create', dict(kind='diagram', name='Diagram retarget', folder='Diagram project'))
        circuit = post('create', dict(kind='circuit', name='Circuit retarget', temporary=True))
        run = dict(app='antigravity', model='cloud', effort='high')
        task = post('tasks', dict(text='Retarget regression: read the diagram', file=diagram['id'], run=run))
        def done():
            for _ in range(100):
                current = page.request.get(origin + '/api/tasks/' + task['id']).json()
                if current['state'] not in ('working', 'waiting'):
                    assert current['state'] == 'done', current
                    return
                page.wait_for_timeout(200)
            raise AssertionError('Agent never finished')
        done()
        before_diagram = page.request.get(origin + '/api/work/' + diagram['id']).json()['rev']
        post('tasks/' + task['id'], dict(text='Retarget regression: put a board in this circuit', file=circuit['id'], run=run))
        done()
        assert 'testUno' in page.request.get(origin + '/api/work/' + circuit['id']).text()
        assert page.request.get(origin + '/api/work/' + diagram['id']).json()['rev'] == before_diagram
        assert sum(p['name'] == 'Circuit retarget' for p in page.request.get(origin + '/api/account').json()['projects']) == 1
        assert 'session/resume' in (tools / 'agy.log').read_text().splitlines()
        print('Resumed Diagram → Circuit task edited the original temporary circuit and refused a duplicate', flush=True)
        page.goto(origin + '/app/files')
        page.get_by_role('button', name='Trash', exact=False).first.wait_for()
        page.goto(origin + '/app/settings/agents')
        page.get_by_text('Manual MCP setup').first.wait_for()
        expect(page.locator('.key-row').filter(has_text='Claude Code').first).to_be_visible()
        page.get_by_role('button', name='Connect MCP to Claude Code').wait_for()
        assert not errors, errors
        assert not outside, outside
        print('Offline UI, detected agent, edit, circuit pinch, files and connections PASS')
    except Exception:
        print(errors[:3], outside[:8], flush=True)
        print('Page errors:', errors, flush=True)
        print('Agent panel:', page.get_by_role('complementary', name='Agents', exact=True).all_inner_texts(), flush=True)
        if os.environ.get('HF_UI_SCREENSHOTS'):
            page.screenshot(path=str(Path(os.environ['HF_UI_SCREENSHOTS']) / 'failure.png'))
        raise
    finally:
        browser.close()
        engine.stdin.close()
        engine.wait(timeout=15)
