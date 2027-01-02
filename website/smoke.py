"""Run with python3 website/smoke.py http://127.0.0.1:PORT [output-directory].
Exercises built pages using Playwright Chromium. Never downloads installers or sends agent requests.
"""
import json, sys, re
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

base = sys.argv[1].rstrip('/')
folder = Path(sys.argv[2]) if len(sys.argv)>2 else None
if folder: folder.mkdir(exist_ok=True,parents=True)
site = Path(__file__).resolve().parent
release = json.loads((site / 'release.json').read_text())
pages = ['/', '/circuits', '/download', '/docs/circuits', '/library?kind=circuits', '/agents',
         '/documents', '/slides', '/sheets', '/diagrams', '/designs', '/motion', '/docs',
         '/pricing', '/support', '/about', '/legal/privacy', '/status']
pages += ['/docs/' + slug for slug in [
    'quickstart', 'canvas-basics', 'slides-layout', 'document-templates', 'document-citations',
    'sheet-formulas', 'diagram-import', 'motion-export', 'circuit-simulation', 'storage',
]]
errors=[]
expect.set_options(timeout=45000)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chromium', args=['--renderer-process-limit=2', '--mute-audio'])
    for width,height in [(1366,768),(390,844)]:
        p = browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce', **({'is_mobile': True, 'has_touch': True, 'user_agent': 'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0 Mobile Safari/537.36'} if width < 600 else {}))
        p.set_default_timeout(60000)
        p.on('pageerror',lambda e:errors.append((p.url,str(e)[:200])))
        p.on('console',lambda m:errors.append((p.url,m.text[:160])) if m.type=='error' else None)
        p.on('response',lambda r:errors.append((r.url,r.status)) if r.status>=400 else None)
        def capture(name):
            if folder: p.screenshot(path=folder/f'{width}-{name}.png',timeout=60000)
        for path in pages:
            r=p.goto(base+path,wait_until='domcontentloaded',timeout=120000)
            assert r.ok,(path,r.status)
            p.locator('h1').first.wait_for(state='attached')
            p.evaluate("document.fonts.ready")
            p.wait_for_function("()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/assets/client-'))")
            p.wait_for_timeout(250)
            overflow=p.evaluate("""() => {
              const w=document.documentElement.clientWidth;
              if (document.documentElement.scrollWidth<=w+2) return [];
              return [...document.querySelectorAll('body *')].filter(n=>n.getBoundingClientRect().right>w+2)
                .slice(0,4).map(n=>n.tagName+'.'+n.className+' '+Math.round(n.getBoundingClientRect().right))
            }""")
            if overflow: errors.append((width,path,overflow))
            name=path.split('?')[0].strip('/').replace('/','-') or 'home'
            if name in ['home','circuits','download','docs-circuits','agents','library','docs','pricing']: capture(name)
            if path=='/docs':
                for kind in ['Design', 'Slides', 'Document', 'Sheet', 'Diagram', 'Motion', 'Circuit']:
                    expect(p.locator('.d-all').get_by_role('heading', name=kind, exact=True)).to_have_count(1)
            if path in ['/docs/document-templates', '/docs/storage', '/docs/sheet-formulas']:
                expect(p.locator('.d-table table').first).to_be_visible()
                capture(name)
            if path=='/docs/storage':
                code=p.locator('.d-code pre')
                expect(code).to_have_count(3)
                expect(code.first).to_have_text('~/.local/share/hyperflow')
                expect(code.nth(1)).to_have_text(r'%LOCALAPPDATA%\hyperflow\Data')
                expect(code.nth(2)).to_have_text('~/Library/Application Support/hyperflow')
                p.locator('button.d-search').click()
                p.locator('input[aria-label="Search the docs"]').fill('keyframes')
                expect(p.locator('dialog')).to_contain_text('keyframes', ignore_case=True)
                p.keyboard.press('Escape')
            if path=='/':
                expect(p.locator('.hero-text .beta-tag')).to_have_text('Beta')
                expect(p.locator('.hero-text .beta-note')).to_contain_text('bugs')
                expect(p.locator('.hero-text .beta-note a')).to_have_attribute('href','/support')
                if width < 860:
                    for w,h in [(320,568),(375,667),(width,height)]:
                        p.set_viewport_size({'width':w,'height':h})
                        p.wait_for_function("""() => {
                          const note=document.querySelector('.hero-text .beta-note').getBoundingClientRect()
                          const film=document.querySelector('.hero-window .studio-film').getBoundingClientRect()
                          return note.bottom <= film.top && note.bottom <= innerHeight
                        }""")
                github=p.locator('.bar a[href="https://github.com/avriyyy/hyperflow"]')
                expect(github).to_have_count(1)
                expect(github).to_be_visible()
                expect(github.locator('.bar-stars')).to_be_visible()
                expect(p.locator('footer a[href="/pricing"]')).to_have_text('Pricing')
                trigger=p.locator('.bar-all' if width<860 else '.bar-make')
                trigger.click()
                expect(trigger).to_have_attribute('aria-expanded','true')
                expect(p.locator('#bar-more a[href="/circuits"]').first).to_be_visible()
                expect(p.locator('.bar a[href="/pricing"]:visible')).to_have_text('Pricing')
                capture('menu')
                p.keyboard.press('Escape')
                expect(trigger).to_have_attribute('aria-expanded','false')
                question=p.locator('.faq button').nth(2)
                question.click()
                expect(question).to_have_attribute('aria-expanded','true')
            if path=='/pricing':
                expect(p.locator('h1')).to_have_text('Free and open source')
                expect(p.locator('.bar > nav [aria-current="page"]')).to_have_text('Pricing')
            if path=='/circuits':
                slider=p.locator('#distance')
                slider.fill('50')
                expect(p.locator('.try-circuit p')).to_have_text('Buzzer off')
                slider.fill('15')
                expect(p.locator('.try-circuit p')).to_contain_text('210 ms')
                slider.scroll_into_view_if_needed()
                capture('alarm')
                assert p.locator('.kind-next a').count()==6
                assert p.locator('video').first.evaluate("v=>v.paused")
            if path=='/docs/circuits':
                video=p.locator('video').first
                video.evaluate('v=>v.play()')
                p.wait_for_function("()=>document.querySelector('video').currentTime>0.1")
                assert video.evaluate("v=>v.videoWidth")>=960
                video.evaluate("v=>v.pause()")
                p.locator('button.d-search').click()
                field=p.locator('input[aria-label="Search the docs"]')
                field.fill('parking alarm')
                expect(p.locator('dialog')).to_contain_text('parking alarm',ignore_case=True)
                p.keyboard.press('Escape')
            if path=='/download':
                for f in release['files']:
                    i=['linux','windows','mac'].index(f['os'])
                    p.locator('.get-card [name="os"]').nth(i).locator('..').click()
                    choices=[item for item in release['files'] if item['os']==f['os']]
                    if len(choices)>1:
                        p.locator('.get-file [name="kind"]').nth(choices.index(f)).locator('..').click()
                    expect(p.locator('.get-file a[download]')).to_have_attribute('href',f['url'])
                    expect(p.locator('#release-details')).to_contain_text(f"Version {release['version']} Beta")
                    expect(p.locator('#beta-warning')).to_contain_text('may contain bugs')
                    expect(p.locator('#beta-warning a')).to_have_attribute('href','/support')
                capture('mac')
            if path.startswith('/library'):
                expect(p.locator('.shelf-wall li')).to_have_count(8)
                p.get_by_label('Search templates').fill('jarak')
                expect(p.locator('.shelf-wall li')).to_have_count(1)
                p.locator('.shelf-wall button').first.click()
                expect(p.locator('dialog[open]')).to_contain_text('Distance alarm')
                capture('template')
                p.keyboard.press('Escape')
                expect(p.locator('dialog[open]')).to_have_count(0)
            if path=='/status': expect(p.get_by_role('status')).to_contain_text('reachable')
            print(width,path,'ok', flush=True)
        p.close()
    p = browser.new_page(viewport={'width':1366,'height':768}, reduced_motion='no-preference')
    p.on('pageerror',lambda e:errors.append((p.url,str(e)[:160])))
    p.on('console',lambda m:errors.append((p.url,m.text[:160])) if m.type=='error' else None)
    for path in ['/circuits','/']:
        p.goto(base+path,wait_until='domcontentloaded',timeout=120000)
        p.wait_for_function("()=>Array.from(document.querySelectorAll('video')).some(v=>!v.paused&&v.currentTime>0.1)",timeout=90000)
        if folder: p.screenshot(path=folder/('moving-'+(path[1:] or 'home')+'.png'))
    browser.close()
print('Errors',errors[:10], flush=True)
assert not errors,errors[:10]
print('Public pages passed at desktop and phone sizes, with and without reduced motion.')
