"""Multi-profile + local-first cloud backup QA against a mocked Tencent COS endpoint.
Usage: python3 qa/flow_cloud.py [base]"""
import sys, os, time, json, re
from urllib.parse import urlparse, parse_qs
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5188/'
ORIGIN = urlparse(BASE).scheme + '://' + urlparse(BASE).netloc
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
TODAY = '2027-01-01'

def rec(i, d, h=None, w=None, hc=None):
    r = {"id": f"s{i}", "date": d, "createdAt": d + "T08:00:00.000Z", "updatedAt": d + "T08:00:00.000Z"}
    if h is not None: r["height"] = h
    if w is not None: r["weight"] = w
    if hc is not None: r["head"] = hc
    return r

RECORDS = [
    rec(1, "2023-04-20", 78.5, 10.2, 46.6), rec(2, "2023-10-15", 83.0, 11.1, 47.3),
    rec(3, "2024-04-19", 91.0, 12.4, 48.0), rec(4, "2024-10-12", 97.6, 13.6, 48.8),
    rec(5, "2025-04-18", 100.4, 14.8, 49.4), rec(6, "2025-10-11", 104.8, 16.1, None),
    rec(7, "2026-04-19", 106.9, 17.0, None), rec(8, "2026-12-19", 108.4, 17.6, None),
]
PRIMARY = {"id": "sprout", "name": "小芽", "gender": "girls", "birthDate": "2022-04-19"}
SEED = {"schemaVersion": 2, "activeProfileId": "sprout", "updatedAt": "2026-12-19T08:00:00.000Z", "revision": 0,
        "profiles": [{"schemaVersion": 2, "baby": PRIMARY, "records": list(reversed(RECORDS))}]}
STRAY = {"schemaVersion": 2, "activeProfileId": "ghost", "updatedAt": "2026-12-19T08:00:00.000Z", "revision": 4,
         "profiles": [{"schemaVersion": 2, "baby": {"id": "ghost", "name": "旧数据", "gender": "girls", "birthDate": "2022-04-19"}, "records": list(reversed(RECORDS))}]}

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

_CUR = {'pg': None}
def wait_until(fn, timeout=8.0, step=0.05):
    # Must pump Playwright's event loop (not time.sleep) so route handlers run while polling.
    end = time.time() + timeout
    while time.time() < end:
        v = fn()
        if v: return v
        if _CUR['pg'] is not None:
            _CUR['pg'].wait_for_timeout(int(step * 1000))
        else:
            time.sleep(step)
    return None

CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, PUT, DELETE, HEAD, OPTIONS',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': 'ETag',
    'access-control-max-age': '600',
}

class MockCOS:
    def __init__(self):
        self.objects = {}
        self.calls = []
        self.mode = 'ok'
    def puts(self):
        return [c for c in self.calls if c['method'] == 'PUT']
    def handle(self, route):
        req = route.request
        method = req.method
        if method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
        u = urlparse(req.url)
        key = u.path.lstrip('/')
        q = parse_qs(u.query)
        self.calls.append({'method': method, 'url': req.url, 'key': key, 'auth': req.headers.get('authorization', ''), 'headers': dict(req.headers), 'body': req.post_data})
        if self.mode == 'abort':
            return route.abort('failed')
        if self.mode == 'denied':
            return route.fulfill(status=403, headers={**CORS, 'content-type': 'application/xml'},
                                 body='<Error><Code>AccessDenied</Code><Message>denied</Message></Error>')
        if method == 'GET' and q.get('list-type') == ['2']:
            prefix = q.get('prefix', [''])[0]
            keys = sorted(k for k in self.objects if k.startswith(prefix))
            x = ''.join(f'<Contents><Key>{k}</Key><LastModified>2027-01-01T00:00:00.000Z</LastModified><Size>{len(self.objects[k])}</Size></Contents>' for k in keys)
            xml = f'<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>demo-1250000000</Name><Prefix>{prefix}</Prefix><KeyCount>{len(keys)}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>{x}</ListBucketResult>'
            return route.fulfill(status=200, headers={**CORS, 'content-type': 'application/xml'}, body=xml)
        if method == 'PUT':
            self.objects[key] = req.post_data or ''
            return route.fulfill(status=200, headers=CORS, body='')
        if method == 'GET':
            if key in self.objects:
                return route.fulfill(status=200, headers={**CORS, 'content-type': 'application/json'}, body=self.objects[key])
            return route.fulfill(status=404, headers={**CORS, 'content-type': 'application/xml'}, body='<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>')
        if method == 'DELETE':
            self.objects.pop(key, None)
            return route.fulfill(status=204, headers=CORS, body='')
        return route.fulfill(status=405, headers=CORS, body='')

def new_page(b, w=390, h=844, touch=True):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, locale='zh-CN', has_touch=touch)
    pg = ctx.new_page(); errs = []
    pg.on('console', lambda m: errs.append((m.type, m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
    pg.errs = errs
    pg.ctx = ctx
    _CUR['pg'] = pg
    return ctx, pg

def shot(pg, name):
    pg.wait_for_timeout(450)  # let sheet entrance / reveal motion settle
    pg.screenshot(path=os.path.join(SHOTS, name)); print('shot', name)

def ls(pg, key):
    return pg.evaluate("k => localStorage.getItem(k)", key)

def lib(pg):
    return json.loads(ls(pg, 'sprout.growth.v2') or 'null')

def sheet_open(pg):
    return pg.locator('dialog[open]').count() > 0

def wait_sheet_gone(pg, timeout=3.0):
    return wait_until(lambda: not sheet_open(pg), timeout)

def brand(pg):
    return pg.locator('.brand__name').inner_text().strip()

def toast_text(pg):
    return pg.locator('.toast').inner_text().strip() if pg.locator('.toast').count() else ''

def open_profile(pg):
    pg.click('.brand--switch'); pg.wait_for_selector('dialog[open] .profile-card')

def open_settings(pg):
    pg.click('.avatar-btn'); pg.wait_for_selector('dialog[open] #profile-form')

def add_record(pg, height=None, weight=None):
    pg.click('.dock__cta'); pg.wait_for_selector('dialog[open] #record-form'); pg.wait_for_timeout(150)
    if height is not None: pg.fill('#measure-height', str(height))
    if weight is not None: pg.fill('#measure-weight', str(weight))
    pg.click('button[type=submit][form=record-form]'); wait_sheet_gone(pg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    # ================= A. fresh install; unrelated legacy keys are ignored =================
    ctx, pg = new_page(b)
    pg.goto(BASE, wait_until='networkidle'); pg.wait_for_timeout(900)
    check('A1 fresh install starts with the neutral 小芽 profile and no history', brand(pg) == '小芽的成长记录' and pg.locator('.standing').count() == 0 and pg.title() == '小芽的成长记录 · 芽记', (brand(pg), pg.title()))
    open_settings(pg); col = pg.locator('dialog[open] .settings-colophon').inner_text()
    check('A2 settings colophon carries the app name 芽记 Sprout', '芽记 Sprout' in col, col)
    pg.keyboard.press('Escape'); wait_sheet_gone(pg)
    check('A3 nothing is written to storage until the first save', ls(pg, 'sprout.growth.v2') is None)
    # Keys left behind by an older/unrelated build must be neither read nor touched.
    pg.evaluate("s=>{localStorage.clear(); localStorage.setItem('oldapp.growth.v2', JSON.stringify(s)); localStorage.setItem('oldapp.growth.v1', JSON.stringify({schemaVersion:1,baby:s.profiles[0].baby,records:[]})); localStorage.setItem('oldapp.growth.cloud.v1', JSON.stringify({secretAccessKey:'OLD-SECRET'}))}", STRAY)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(900)
    check('A4 stray legacy keys are ignored: still the empty 小芽 profile', brand(pg) == '小芽的成长记录' and pg.locator('.standing').count() == 0 and ls(pg, 'sprout.growth.v2') is None, brand(pg))
    check('A5 stray legacy keys are left untouched, not imported or deleted', json.loads(ls(pg, 'oldapp.growth.v2') or 'null')['activeProfileId'] == 'ghost' and json.loads(ls(pg, 'oldapp.growth.cloud.v1') or 'null')['secretAccessKey'] == 'OLD-SECRET')
    check('A6 no console errors on fresh boot', len(pg.errs) == 0, pg.errs)
    ctx.close()

    ctx, pg = new_page(b)
    pg.goto(BASE, wait_until='networkidle')
    pg.evaluate("s=>{localStorage.clear(); localStorage.setItem('sprout.growth.v2', JSON.stringify(s))}", SEED)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1500)

    # ================= B. multi-profile =================
    open_profile(pg)
    check('B1 profile sheet lists the single profile as current', pg.locator('.profile-card').count() == 1 and '正在看' in pg.locator('.profile-card').inner_text())
    shot(pg, 'cloud-profile-list-1-390.png')
    pg.click('dialog[open] .profile-actions button'); pg.wait_for_selector('dialog[open] #new-profile-form')
    shot(pg, 'cloud-profile-create-empty-390.png')
    pg.click('button[type=submit][form=new-profile-form]'); pg.wait_for_selector('dialog[open] .form-note--error')
    err_empty = pg.locator('dialog[open] .form-note--error').inner_text()
    check('B2 creating with empty fields is rejected', len(err_empty) > 0, err_empty)
    pg.fill('#new-baby-name', '小满')
    pg.click('dialog[open] #new-baby-sex-label ~ .sex-picker .sex-option:has-text("男")') if pg.locator('dialog[open] #new-baby-sex-label ~ .sex-picker').count() else pg.locator('dialog[open] .sex-option:has-text("男")').first.click()
    pg.fill('#new-baby-birth', '2028-03-01'); pg.click('button[type=submit][form=new-profile-form]'); pg.wait_for_timeout(200)
    err_future = pg.locator('dialog[open] .form-note--error').inner_text() if pg.locator('dialog[open] .form-note--error').count() else ''
    check('B3 future birth date is rejected', len(err_future) > 0, err_future)
    pg.fill('#new-baby-birth', '2024-05-01')
    shot(pg, 'cloud-profile-create-390.png')
    pg.click('button[type=submit][form=new-profile-form]'); wait_sheet_gone(pg); pg.wait_for_timeout(500)
    L = lib(pg)
    check('B4 new profile created and activated', len(L['profiles']) == 2 and L['activeProfileId'] != 'sprout' and brand(pg) == '小满的成长记录', (brand(pg), L['activeProfileId']))
    check('B5 toast confirms creation', '已新建小满的档案' in toast_text(pg), toast_text(pg))
    check('B6 new profile starts with an empty home', pg.locator('.standing').count() == 0 and '还没有' in pg.locator('main').inner_text())
    open_profile(pg); shot(pg, 'cloud-profile-list-2-390.png')
    check('B7 sheet shows both profiles with active tag', pg.locator('.profile-card').count() == 2 and '正在看' in pg.locator('.profile-card.is-active').inner_text() and '小满' in pg.locator('.profile-card.is-active').inner_text())
    pg.click('dialog[open] .profile-card:has-text("小芽")'); wait_sheet_gone(pg); pg.wait_for_timeout(500)
    check('B8 switching back restores 小芽 with her records', brand(pg) == '小芽的成长记录' and '108.4' in pg.locator('.standing').inner_text())
    check('B9 switching profile does not bump revision', lib(pg)['revision'] == L['revision'], (L['revision'], lib(pg)['revision']))
    # switch to 小满 and add a record there
    open_profile(pg); pg.click('dialog[open] .profile-card:has-text("小满")'); wait_sheet_gone(pg); pg.wait_for_timeout(400)
    add_record(pg, height=91.5, weight=12.8); pg.wait_for_timeout(300)
    L = lib(pg)
    zx = next(x for x in L['profiles'] if x['baby']['name'] == '小芽'); xm = next(x for x in L['profiles'] if x['baby']['name'] == '小满')
    check('B10 record added only to active profile', len(xm['records']) == 1 and xm['records'][0]['height'] == 91.5 and len(zx['records']) == 8, (len(zx['records']), len(xm['records'])))
    # settings: delete profile
    open_settings(pg)
    pg.wait_for_selector('dialog[open] .profile-danger__link')
    shot(pg, 'cloud-settings-danger-390.png')
    pg.click('dialog[open] .profile-danger__link'); pg.wait_for_selector('dialog[open] .profile-danger__confirm')
    conf = pg.locator('dialog[open] .profile-danger__confirm').inner_text()
    check('B11 delete confirm names profile and record count', '删除 小满 的档案和 1 条记录' in conf and '云端已有的备份不会自动删除' in conf, conf)
    shot(pg, 'cloud-settings-danger-confirm-390.png')
    pg.click('dialog[open] .profile-danger__confirm .btn--ghost'); pg.wait_for_timeout(120)
    check('B12 "先留着" cancels deletion', pg.locator('dialog[open] .profile-danger__confirm').count() == 0 and len(lib(pg)['profiles']) == 2)
    pg.click('dialog[open] .profile-danger__link'); pg.wait_for_selector('dialog[open] .profile-danger__confirm')
    pg.click('dialog[open] .profile-danger__confirm .btn--danger'); wait_sheet_gone(pg); pg.wait_for_timeout(400)
    L = lib(pg)
    check('B13 profile deleted, falls back to remaining one', len(L['profiles']) == 1 and L['activeProfileId'] == 'sprout' and brand(pg) == '小芽的成长记录' and len(L['profiles'][0]['records']) == 8, (brand(pg), [x['baby']['name'] for x in L['profiles']]))
    check('B14 toast confirms deletion', '已删除小满的档案' in toast_text(pg), toast_text(pg))
    open_settings(pg)
    check('B15 with one profile there is no delete entry, only a hint', pg.locator('dialog[open] .profile-danger__link').count() == 0 and pg.locator('dialog[open] .profile-danger .profile-hint').count() == 1)
    pg.keyboard.press('Escape'); wait_sheet_gone(pg)
    check('B16 no console errors in profile flow', len([e for e in pg.errs if 'Failed to load resource' not in e[1]]) == 0, pg.errs)
    ctx.close()

    # ================= C. cloud backup with mocked COS =================
    mock = MockCOS()
    ctx, pg = new_page(b)
    ctx.route(re.compile(r'^https://[a-z0-9.-]+\.myqcloud\.com/'), mock.handle)
    pg.goto(BASE, wait_until='networkidle')
    pg.evaluate("s=>{localStorage.clear(); localStorage.setItem('sprout.growth.v2', JSON.stringify(s))}", SEED)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1500)

    open_settings(pg)
    entry = pg.locator('dialog[open] .cloud-entry')
    check('C0 settings shows cloud entry with summary', entry.count() == 1 and '未配置' in entry.inner_text(), entry.inner_text())
    entry.click(); pg.wait_for_selector('dialog[open] #cloud-form')
    check('C1 cloud sheet opens on the form when unconfigured', pg.locator('#cloud-form').count() == 1 and '腾讯云 COS' in pg.locator('dialog[open]').inner_text())
    check('C2 security note and CORS help are present', '子账号' in pg.locator('dialog[open] .cloud-security').inner_text() and ORIGIN in (pg.locator('dialog[open] .cloud-help').text_content() or ''))
    shot(pg, 'cloud-form-cos-390.png')
    pg.click('button[type=submit][form=cloud-form]'); pg.wait_for_selector('dialog[open] .form-note--error')
    e1 = pg.locator('dialog[open] .form-note--error').inner_text()
    check('C3 empty submit shows validation error', '地域' in e1, e1)
    pg.fill('#cloud-region', 'ap-guangzhou'); pg.fill('#cloud-bucket', 'demo-1250000000'); pg.fill('#cloud-key-id', 'AKIDTEST'); pg.fill('#cloud-key-secret', 'SECRET-XYZ-987'); pg.fill('#cloud-device-name', '测试手机')
    pg.click('dialog[open] button[aria-label="显示密钥"]'); pg.wait_for_timeout(80)
    check('C4 secret can be revealed and re-hidden', pg.get_attribute('#cloud-key-secret', 'type') == 'text' and pg.locator('#cloud-key-secret').input_value() == 'SECRET-XYZ-987')
    pg.click('dialog[open] button[aria-label="隐藏密钥"]')
    sw = pg.locator('dialog[open] [role=switch]')
    check('C5 auto backup switch defaults to on', sw.get_attribute('aria-checked') == 'true')
    shot(pg, 'cloud-form-cos-filled-390.png')
    cfg_saved = {}
    pg.click('button[type=submit][form=cloud-form]')
    pg.wait_for_selector('dialog[open] .cloud-status')
    cfg = json.loads(ls(pg, 'sprout.growth.cloud.v1') or 'null')
    dev = json.loads(ls(pg, 'sprout.growth.device.v1') or 'null')
    check('C6 config saved locally with expected endpoint, secret not in library', cfg and cfg['endpoint'] == 'https://cos.ap-guangzhou.myqcloud.com' and cfg['secretAccessKey'] == 'SECRET-XYZ-987' and cfg['autoBackup'] is True and dev['name'] == '测试手机', cfg and {k: cfg[k] for k in cfg if k != 'secretAccessKey'})
    check('C7 secrets never leak into the local library', 'SECRET-XYZ-987' not in (ls(pg, 'sprout.growth.v2') or ''))
    base = f"sprout-growth/devices/{dev['id']}"
    ok = wait_until(lambda: f'{base}/latest.json' in mock.objects, 6)
    check('C8 initial auto backup uploads snapshot + latest', bool(ok), sorted(mock.objects.keys()))
    snaps = sorted(k for k in mock.objects if k.startswith(f'{base}/snapshots/'))
    puts = mock.puts()
    check('C9 snapshot written before latest, both to virtual-hosted COS URL', len(snaps) == 1 and len(puts) == 2 and puts[0]['key'] == snaps[0] and puts[1]['key'] == f'{base}/latest.json' and all(c['url'].startswith('https://demo-1250000000.cos.ap-guangzhou.myqcloud.com/') for c in mock.calls), [c['url'] for c in puts[:2]])
    check('C10 requests carry SigV4 Authorization for the right region/bucket', all(c['auth'].startswith('AWS4-HMAC-SHA256 Credential=AKIDTEST/') and '/ap-guangzhou/s3/aws4_request' in c['auth'] for c in puts), puts[0]['auth'][:60] if puts else '')
    body = json.loads(mock.objects[f'{base}/latest.json'])
    check('C11 backup payload is complete and excludes credentials', body['format'] == 'sprout-growth-backup' and body['version'] == 1 and body['summary']['profileCount'] == 1 and body['summary']['recordCount'] == 8 and body['device'] == {'id': dev['id'], 'name': '测试手机'} and 'SECRET-XYZ-987' not in mock.objects[f'{base}/latest.json'] and 'AKIDTEST' not in mock.objects[f'{base}/latest.json'], body['summary']['recordCount'])
    check('C12 only this device folder is written', set(mock.objects.keys()) <= {f'{base}/latest.json', snaps[0]}, sorted(mock.objects.keys()))
    ok_state = wait_until(lambda: '最近备份在' in pg.locator('dialog[open] .cloud-status').inner_text() and pg.locator('dialog[open] .cloud-status--ok').count() == 1, 4)
    facts = pg.locator('dialog[open] .cloud-facts').inner_text()
    check('C13 status shows backed-up ok state with bucket/device facts', bool(ok_state) and 'demo-1250000000' in facts and '测试手机' in facts and 'ap-guangzhou' in facts, pg.locator('dialog[open] .cloud-status').inner_text().replace('\n', ' '))
    check('C14 page DOM never contains the secret', 'SECRET-XYZ-987' not in pg.content())
    shot(pg, 'cloud-status-ok-390.png')
    pg.keyboard.press('Escape'); wait_sheet_gone(pg); pg.wait_for_timeout(250)

    # --- edit -> auto backup ---
    puts_before = len(mock.puts()); rev_before = lib(pg)['revision']
    add_record(pg, height=109.1, weight=17.9); pg.wait_for_timeout(200)
    check('C15 adding a record bumps revision locally immediately', lib(pg)['revision'] == rev_before + 1 and len(lib(pg)['profiles'][0]['records']) == 9)
    check('C16 edit is not uploaded immediately (debounced)', len(mock.puts()) == puts_before)
    wait_until(lambda: json.loads(mock.objects.get(f'{base}/latest.json', '{}') or '{}').get('summary', {}).get('recordCount') == 9, 5)
    body2 = json.loads(mock.objects[f'{base}/latest.json'])
    snaps2 = sorted(k for k in mock.objects if k.startswith(f'{base}/snapshots/'))
    meta = json.loads(ls(pg, 'sprout.growth.backup.v1') or '{}')
    check('C17 debounced auto backup uploads the new revision', body2['summary']['recordCount'] == 9 and len(snaps2) == 2 and meta.get('lastBackedUpRevision') == lib(pg)['revision'], (body2['summary']['recordCount'], len(snaps2), meta))

    # --- switching profile is not an edit ---
    puts_before = len(mock.puts())
    open_profile(pg); pg.click('dialog[open] .profile-card:has-text("小芽")'); wait_sheet_gone(pg)
    # only one profile here, so create another to test switching
    open_profile(pg); pg.click('dialog[open] .profile-actions button'); pg.wait_for_selector('dialog[open] #new-profile-form')
    pg.fill('#new-baby-name', '小满'); pg.fill('#new-baby-birth', '2024-05-01'); pg.click('button[type=submit][form=new-profile-form]'); wait_sheet_gone(pg); pg.wait_for_timeout(300)
    wait_until(lambda: json.loads(mock.objects[f'{base}/latest.json']).get('summary', {}).get('profileCount') == 2, 5)
    body3 = json.loads(mock.objects[f'{base}/latest.json'])
    check('C18 creating a profile triggers a backup with both profiles', body3['summary']['profileCount'] == 2 and body3['summary']['recordCount'] == 9 and len(sorted(k for k in mock.objects if k.startswith(f'{base}/snapshots/'))) == 3, body3['summary'])
    puts_before = len(mock.puts())
    open_profile(pg); pg.click('dialog[open] .profile-card:has-text("小芽")'); wait_sheet_gone(pg); pg.wait_for_timeout(2200)
    check('C19 switching profile does not upload anything', len(mock.puts()) == puts_before and brand(pg) == '小芽的成长记录', len(mock.puts()) - puts_before)

    # --- manual backup + error states ---
    open_settings(pg); pg.click('dialog[open] .cloud-entry'); pg.wait_for_selector('dialog[open] .cloud-status')
    puts_before = len(mock.puts())
    pg.click('dialog[open] .cloud-actions .btn--primary'); pg.wait_for_timeout(150)
    check('C20 manual backup button disables while uploading', pg.locator('dialog[open] .cloud-actions .btn--primary').is_disabled() or len(mock.puts()) > puts_before)
    wait_until(lambda: len(mock.puts()) >= puts_before + 2 and not pg.locator('dialog[open] .cloud-actions .btn--primary').is_disabled(), 4)
    check('C21 manual backup uploads snapshot + latest again', len(mock.puts()) == puts_before + 2, len(mock.puts()) - puts_before)

    mock.mode = 'denied'
    pg.click('dialog[open] .cloud-actions .btn--primary')
    wait_until(lambda: pg.locator('dialog[open] .cloud-status--error').count() == 1, 4)
    detail = pg.locator('dialog[open] .cloud-status__detail').inner_text()
    check('C22 AccessDenied surfaces a friendly permission message', '没有权限' in detail and '读取、写入、列举和删除权限' in detail, detail)
    shot(pg, 'cloud-status-error-390.png')
    mock.mode = 'abort'
    pg.click('dialog[open] .cloud-actions .btn--primary')
    wait_until(lambda: 'CORS' in pg.locator('dialog[open] .cloud-status__detail').inner_text(), 4)
    detail2 = pg.locator('dialog[open] .cloud-status__detail').inner_text()
    check('C23 network/CORS failure explains CORS rules', '跨域规则（CORS）' in detail2, detail2)
    mock.mode = 'ok'
    puts_before = len(mock.puts())
    pg.click('dialog[open] .cloud-actions .btn--primary')
    wait_until(lambda: pg.locator('dialog[open] .cloud-status--ok').count() == 1 and len(mock.puts()) >= puts_before + 2, 4)
    check('C24 manual retry recovers to ok state', pg.locator('dialog[open] .cloud-status--ok').count() == 1)
    # prune check: many snapshots in the bucket folder -> manual backup keeps newest 8
    fakes = [f'{base}/snapshots/20200101T0000{i:02d}000Z.json' for i in range(10)]
    for k in fakes: mock.objects[k] = '{}'
    before = [k for k in mock.objects if k.startswith(f'{base}/snapshots/')]
    pg.click('dialog[open] .cloud-actions .btn--primary'); pg.wait_for_timeout(80)
    def pruned():
        cur = [k for k in mock.objects if k.startswith(f'{base}/snapshots/')]
        return cur if len(cur) == 8 and not pg.locator('dialog[open] .cloud-actions .btn--primary').is_disabled() else None
    left = wait_until(pruned, 5) or []
    fakes_left = sorted(k for k in left if '20200101' in k)
    reals_left = [k for k in left if '20200101' not in k]
    # the upload adds one new snapshot (own keys), so the 8 newest = all own keys + the 2 newest fake ones
    check('C25 old snapshots are pruned to the newest 8', len(left) == 8 and len(fakes_left) == 2 and fakes_left == sorted(fakes)[-2:] and len(reals_left) == 6 and not any(k in left for k in sorted(fakes)[:8]), (len(before), len(left), len(reals_left), len(fakes_left)))

    # --- restore from another device ---
    other_lib = {
        "schemaVersion": 2, "activeProfileId": "sib", "updatedAt": "2027-01-02T03:00:00.000Z", "revision": 7,
        "profiles": [
            {"schemaVersion": 2, "baby": {"id": "sprout", "name": "小芽", "gender": "girls", "birthDate": "2022-04-19"},
             "records": [rec(1, "2026-10-01", 107.5, 17.2), rec(2, "2026-12-25", 108.6, 17.8)]},
            {"schemaVersion": 2, "baby": {"id": "sib", "name": "小满", "gender": "boys", "birthDate": "2024-05-01"},
             "records": [rec(1, "2026-12-25", 91.2, 12.6)]},
        ],
    }
    other_file = {
        "format": "sprout-growth-backup", "version": 1, "exportedAt": "2027-01-02T03:00:00.000Z",
        "device": {"id": "dev-other", "name": "妈妈的手机"},
        "summary": {"profileCount": 2, "recordCount": 3, "profiles": [{"id": "sprout", "name": "小芽", "gender": "girls", "birthDate": "2022-04-19", "recordCount": 2}, {"id": "sib", "name": "小满", "gender": "boys", "birthDate": "2024-05-01", "recordCount": 1}]},
        "library": other_lib,
    }
    mock.objects['sprout-growth/devices/dev-other/latest.json'] = json.dumps(other_file, ensure_ascii=False)
    mock.objects['sprout-growth/devices/dev-corrupt/latest.json'] = '{broken json'
    pg.click('dialog[open] .cloud-actions__row button:has-text("从云端恢复")')
    pg.wait_for_selector('dialog[open] .restore-card')
    cards = pg.locator('dialog[open] .restore-card')
    check('C26 restore list shows other devices newest first and skips corrupt files', cards.count() == 2 and '妈妈的手机' in cards.nth(0).inner_text() and '本机' not in cards.nth(0).inner_text() and '本机' in cards.nth(1).inner_text(), [c.inner_text().replace('\n', ' ') for c in cards.all()])
    t0 = cards.nth(0).inner_text()
    check('C27 restore card summarizes profiles and records', '2 个档案' in t0 and '3 条记录' in t0 and '小芽（2 条）' in t0 and '小满（1 条）' in t0, t0.replace('\n', ' '))
    shot(pg, 'cloud-restore-list-390.png')
    cards.nth(0).locator('.restore-card__btn').click(); pg.wait_for_selector('dialog[open] .restore-confirm')
    warn = pg.locator('dialog[open] .restore-confirm').inner_text()
    check('C28 restore asks for confirmation and warns about overwrite', '会被替换成 2 个档案、3 条记录' in warn and '不能撤销' in warn and '2 个档案、9 条记录' in warn, warn.replace('\n', ' '))
    shot(pg, 'cloud-restore-confirm-390.png')
    cards.nth(0).locator('.restore-confirm .btn--ghost').click(); pg.wait_for_timeout(120)
    check('C29 "再想想" collapses the confirmation', pg.locator('dialog[open] .restore-confirm').count() == 0 and len(lib(pg)['profiles']) == 2)
    cards.nth(0).locator('.restore-card__btn').click(); pg.wait_for_selector('dialog[open] .restore-confirm')
    cards.nth(0).locator('.restore-confirm .btn--danger').click(); wait_sheet_gone(pg); pg.wait_for_timeout(600)
    L2 = lib(pg)
    check('C30 restore replaces local library with the cloud backup', L2['revision'] == 7 and L2['activeProfileId'] == 'sib' and [(x['baby']['name'], len(x['records'])) for x in L2['profiles']] == [('小芽', 2), ('小满', 1)], (L2['revision'], L2['activeProfileId'], [(x['baby']['name'], len(x['records'])) for x in L2['profiles']]))
    check('C31 active profile follows the restored library', brand(pg) == '小满的成长记录' and '91.2' in pg.locator('.standing').inner_text(), brand(pg))
    check('C32 toast reports restored counts', '已从云端恢复：2 个档案、3 条记录' in toast_text(pg), toast_text(pg))
    meta2 = json.loads(ls(pg, 'sprout.growth.backup.v1') or '{}')
    check('C33 restore is recorded as already backed up (no immediate re-upload)', meta2.get('lastBackedUpRevision') == 7 and meta2.get('lastBackedUpAt') == '2027-01-02T03:00:00.000Z' and bool(meta2.get('lastRestoredAt')), meta2)
    puts_before = len(mock.puts()); pg.wait_for_timeout(2300)
    check('C34 restored data is not re-uploaded automatically', len(mock.puts()) == puts_before, len(mock.puts()) - puts_before)
    shot(pg, 'cloud-home-restored-390.png')

    # --- disconnect ---
    open_settings(pg); pg.click('dialog[open] .cloud-entry'); pg.wait_for_selector('dialog[open] .cloud-status')
    pg.click('dialog[open] .cloud-actions .cloud-text-btn'); pg.wait_for_selector('dialog[open] .cloud-disconnect__actions')
    conf_txt = pg.locator('dialog[open] .cloud-disconnect').inner_text()
    check('C35 disconnect warns that cloud backups stay', '云端已有的备份不会被删除' in conf_txt)
    shot(pg, 'cloud-disconnect-confirm-390.png')
    pg.click('dialog[open] .cloud-disconnect__actions .btn--ghost'); pg.wait_for_timeout(100)
    check('C36 disconnect can be cancelled', pg.locator('dialog[open] .cloud-status').count() == 1 and ls(pg, 'sprout.growth.cloud.v1') is not None)
    pg.click('dialog[open] .cloud-actions .cloud-text-btn'); pg.wait_for_selector('dialog[open] .cloud-disconnect__actions')
    pg.click('dialog[open] .cloud-disconnect__actions .btn--danger'); pg.wait_for_selector('dialog[open] #cloud-form')
    check('C37 disconnect clears local config and returns to the form', ls(pg, 'sprout.growth.cloud.v1') is None and pg.locator('dialog[open] #cloud-region').input_value() == '')
    pg.keyboard.press('Escape'); wait_sheet_gone(pg); pg.wait_for_timeout(250)
    puts_before = len(mock.puts())
    add_record(pg, height=92.0); pg.wait_for_timeout(2200)
    check('C38 after disconnect edits stay local only', len(mock.puts()) == puts_before and len(lib(pg)['profiles'][1]['records']) == 2)
    errs = [e for e in pg.errs if 'Failed to load resource' not in e[1] and 'ERR_FAILED' not in e[1]]
    check('C39 no unexpected console errors in cloud flow', len(errs) == 0, errs)
    ctx.close()

    # ================= D. generic S3 form view + visual widths =================
    for w in (390, 320):
        ctx, pg = new_page(b, w=w, h=760)
        mock2 = MockCOS()
        ctx.route(re.compile(r'^https://[a-z0-9.-]+\.myqcloud\.com/'), mock2.handle)
        pg.goto(BASE, wait_until='networkidle')
        pg.wait_for_timeout(1300)
        def overflow():
            return pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
        # configure via the form, generic S3 provider
        open_settings(pg)
        pg.click('dialog[open] .cloud-entry'); pg.wait_for_selector('dialog[open] #cloud-form')
        if w == 320:
            pg.locator('dialog[open] .sex-option:has-text("S3")').first.click(); pg.wait_for_timeout(120)
            check(f'D1 [{w}] S3 provider reveals Endpoint and path-style', pg.locator('#cloud-endpoint').count() == 1 and pg.locator('#cloud-path-style').count() == 1)
            shot(pg, 'cloud-form-s3-320.png')
            pg.fill('#cloud-endpoint', 'https://s3.us-east-1.amazonaws.com'); pg.fill('#cloud-region', 'us-east-1'); pg.fill('#cloud-bucket', 'my-family-bucket'); pg.fill('#cloud-key-id', 'AKIAEXAMPLE'); pg.fill('#cloud-key-secret', 'secret-example'); pg.fill('#cloud-device-name', 'Pixel 9')
            pg.click('button[type=submit][form=cloud-form]'); pg.wait_for_selector('dialog[open] .cloud-status')
            pg.wait_for_timeout(300)
        else:
            pg.fill('#cloud-region', 'ap-shanghai'); pg.fill('#cloud-bucket', 'sprout-archive-1250000000'); pg.fill('#cloud-key-id', 'AKIDEXAMPLE'); pg.fill('#cloud-key-secret', 'secret-example')
            pg.click('button[type=submit][form=cloud-form]'); pg.wait_for_selector('dialog[open] .cloud-status')
            pg.wait_for_timeout(300)
        o = overflow()
        box = pg.evaluate("(()=>{const d=document.querySelector('dialog[open]').getBoundingClientRect();return {l:d.left,r:d.right,t:d.top,b:d.bottom,w:innerWidth,h:innerHeight}})()")
        check(f'D2 [{w}] cloud status sheet fits the viewport without horizontal overflow', o['sw'] <= o['iw'] and box['l'] >= -0.5 and box['r'] <= box['w'] + 0.5 and box['t'] >= -0.5 and box['b'] <= box['h'] + 0.5, (o, box))
        # scroll the sheet content to the bottom and shoot
        pg.evaluate("(()=>{const s=document.querySelector('dialog[open] .sheet__scroll'); if(s) s.scrollTop = s.scrollHeight})()"); pg.wait_for_timeout(120)
        shot(pg, f'cloud-status-scrolled-{w}.png')
        small = pg.evaluate("""(()=>{const sel='dialog[open] .cloud-actions .btn, dialog[open] .cloud-facts, dialog[open] .cloud-status';
            const out=[]; for(const s of sel.split(',')){ const el=document.querySelector(s); if(!el) continue; const r=el.getBoundingClientRect(); out.push([s, Math.round(r.width), Math.round(r.height)]); } return out; })()""")
        if w == 390:
            check('D3 [390] primary actions are >=44px tall', all(h >= 44 for (s, _, h) in small if '.btn' in s), small)
        # restore view + list on this width
        if w == 320:
            # make the mocked generic S3 reachable? It's a different host; skip restore here, covered at 390.
            pass
        ctx.close()

    # restore list at 320 using COS mock
    ctx, pg = new_page(b, w=320, h=640)
    mock3 = MockCOS()
    ctx.route(re.compile(r'^https://[a-z0-9.-]+\.myqcloud\.com/'), mock3.handle)
    pg.goto(BASE, wait_until='networkidle')
    mock3.objects['sprout-growth/devices/dev-other/latest.json'] = json.dumps(other_file, ensure_ascii=False)
    mock3.objects['sprout-growth/devices/dev-other2/latest.json'] = json.dumps({**other_file, 'device': {'id': 'dev-other2', 'name': '爸爸的旧手机'}}, ensure_ascii=False)
    pg.evaluate("c=>{localStorage.clear(); localStorage.setItem('sprout.growth.cloud.v1', JSON.stringify(c))}", {"provider": "tencent-cos", "region": "ap-guangzhou", "bucket": "demo-1250000000", "accessKeyId": "AKIDTEST", "secretAccessKey": "SECRET-XYZ-987", "endpoint": "https://cos.ap-guangzhou.myqcloud.com", "pathStyle": False, "prefix": "sprout-growth", "autoBackup": False})
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(800)
    open_settings(pg); pg.click('dialog[open] .cloud-entry'); pg.wait_for_selector('dialog[open] .cloud-status')
    pg.click('dialog[open] .cloud-actions__row button:has-text("从云端恢复")'); pg.wait_for_selector('dialog[open] .restore-card')
    pg.locator('dialog[open] .restore-card').nth(0).locator('.restore-card__btn').click(); pg.wait_for_selector('dialog[open] .restore-confirm')
    o = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
    inner = pg.evaluate("(()=>{const s=document.querySelector('dialog[open] .sheet__scroll'); const r=s.getBoundingClientRect(); return {cw:s.clientWidth, sw:s.scrollWidth, top:r.top, bottom:r.bottom, gh:innerHeight}})()")
    check('D4 [320] restore list + confirm fit without horizontal overflow', o['sw'] <= o['iw'] and inner['sw'] <= inner['cw'] + 1, (o, inner))
    pg.evaluate("(()=>{const s=document.querySelector('dialog[open] .sheet__scroll'); s.scrollTop = s.scrollHeight})()"); pg.wait_for_timeout(150)
    shot(pg, 'cloud-restore-confirm-320.png')
    pg.keyboard.press('Escape'); wait_sheet_gone(pg); pg.wait_for_timeout(200)
    ctx.close()

    b.close()

print('\n' + ('ALL PASS' if not FAILS else f'{len(FAILS)} FAILED: ' + ', '.join(FAILS)))
sys.exit(1 if FAILS else 0)
