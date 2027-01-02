import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
BASE=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4173/'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='zh-CN')
    pg=ctx.new_page(); errs=[]
    pg.on('console', lambda m: errs.append((m.type,m.text)) if m.type=='error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror',str(e))))
    pg.goto(BASE, wait_until='networkidle')
    pg.wait_for_timeout(700)
    if pg.locator('.welcome').count():
        pg.click('.welcome__skip'); pg.wait_for_timeout(600)
    sw=pg.evaluate("async()=>{const r=await navigator.serviceWorker.ready; return {scope:r.scope, active:!!r.active, state:r.active&&r.active.state}}")
    print('SW ready:', sw)
    link=pg.get_attribute('link[rel=manifest]','href'); print('manifest link:', link)
    man=pg.evaluate("async(u)=>{const r=await fetch(u);return {status:r.status, body:await r.json()}}", link)
    m=man['body']; print('manifest:', man['status'], m['name'], m['short_name'], m['display'], m['theme_color'], m['background_color'])
    for ic in m['icons']:
        r=pg.request.get(BASE.rstrip('/')+'/'+ic['src'].lstrip('/')); print('  icon', ic['src'], ic['sizes'], ic.get('purpose','(default any)'), r.status, r.headers.get('content-type'))
    pg.wait_for_timeout(1200)
    ctrl=pg.evaluate("()=>({controller:!!navigator.serviceWorker.controller, caches:0})")
    print('controller after settle:', ctrl)
    # seed a record through UI first while online
    pg.click('.dock__cta'); pg.wait_for_timeout(450)
    pg.fill('#measure-height','109.2'); pg.fill('#measure-weight','18.1'); pg.click('button[type=submit][form=record-form]'); pg.wait_for_timeout(400)
    print('online save hero:', pg.inner_text('.standing').replace('\n',' | ')[:90])
    # offline
    ctx.set_offline(True)
    pg.reload(wait_until='domcontentloaded'); pg.wait_for_timeout(2000)
    print('offline title:', pg.title(), '| hero:', pg.inner_text('.standing').replace('\n',' | ')[:90] if pg.locator('.standing').count() else '(missing standing)')
    pg.click('.dock__cta'); pg.wait_for_timeout(400)
    pg.fill('#measure-height','109.6'); pg.click('button[type=submit][form=record-form]'); pg.wait_for_timeout(400)
    print('offline save toast:', pg.inner_text('.toast') if pg.locator('.toast').count() else '(none)', '| hero:', pg.inner_text('.standing').replace('\n',' | ')[:80])
    shot(pg,'pwa-offline-save.png')
    ctx.set_offline(False)
    print('errs', errs)
    ctx.close(); b.close()
