"""End-to-end family sync QA: two parents + a second device of the owner.

Uses 6-digit pairing codes (no invite links, no key rotation). Needs a running
server with the Worker API and D1, e.g. `npm run worker:dev` after
`npm run db:migrate:local`:

    python3 qa/flow_sync.py http://127.0.0.1:8787/
    QA_PROXY=http://127.0.0.1:7890 python3 qa/flow_sync.py https://sprout.529629354.workers.dev/
"""
import sys, os, json, time, re, traceback
import shots
from shots import state, new_page, RECORDS
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8787/'
shots.BASE = BASE
PROXY = os.environ.get('QA_PROXY') or None
SHOTS = shots.SHOTS
PAGES = {}

def log(*a):
    print('·', *a, flush=True)

def lib(pg):
    return pg.evaluate("JSON.parse(localStorage.getItem('sprout.growth.v2')||'null')")

def rec_by_id(L, rid):
    for p in (L or {}).get('profiles', []):
        for r in p['records']:
            if r['id'] == rid:
                return r
    return None

def profile_by_name(L, name):
    for p in (L or {}).get('profiles', []):
        if p['baby']['name'] == name:
            return p
    return None

def wait(cond, timeout=12, label='', tick=200):
    t = time.time(); last = None
    while time.time() - t < timeout:
        try:
            last = cond()
            if last:
                return last
        except Exception as e:  # noqa
            last = repr(e)
        time.sleep(tick / 1000.0)
    raise AssertionError(f'timeout waiting for {label}; last={last!r}')

def open_sync(pg):
    if pg.locator('dialog[open] #sync-title').count() == 0:
        pg.click('.avatar-btn')
        pg.wait_for_selector('dialog[open] #settings-title')
        pg.locator('dialog[open] .cloud-entry').scroll_into_view_if_needed()
        pg.click('dialog[open] .cloud-entry')
    pg.wait_for_selector('dialog[open] #sync-title')
    pg.wait_for_timeout(400)

def close_sheet(pg):
    pg.click('dialog[open] button.sheet__close')
    pg.wait_for_timeout(550)

def status_text(pg):
    return pg.inner_text('dialog[open] .sync-status') if pg.locator('dialog[open] .sync-status').count() else ''

def sync_now(pg, expect_ok=True):
    open_sync(pg)
    pg.wait_for_timeout(500)
    try:
        wait(lambda: pg.locator('dialog[open] .sync-status__btn:not([disabled])').count() > 0, timeout=12, label='sync button enabled')
        pg.click('dialog[open] .sync-status__btn')
        pg.wait_for_timeout(350)
        wait(lambda: pg.locator('dialog[open] .sync-status__btn:not([disabled])').count() > 0 and '正在同步' not in status_text(pg), timeout=20, label='sync finished')
    except Exception:
        log('status while failing sync:', repr(status_text(pg)))
        raise
    pg.wait_for_timeout(350)
    st = status_text(pg)
    log('status =>', ' / '.join(x.strip() for x in st.split('\n') if x.strip()))
    if expect_ok:
        assert '已同步' in st and '等待同步' not in st, f'unexpected status: {st}'

def open_edit(pg, date):
    pg.click('.dock__tab:has-text("记录")')
    pg.wait_for_selector('.entry')
    pg.locator(f'button.entry[aria-label^="编辑 {date}"]').first.click()
    pg.wait_for_selector('dialog[open] #record-sheet-title')
    pg.wait_for_timeout(350)

def save_edit(pg):
    pg.click('dialog[open] button[type=submit][form=record-form]')
    wait(lambda: pg.locator('dialog[open] #record-sheet-title').count() == 0, timeout=6, label='record sheet closed')
    pg.wait_for_timeout(300)

def add_record(pg, date=None, h=None, w=None, hd=None):
    pg.click('.dock__cta')
    pg.wait_for_selector('dialog[open] #record-sheet-title')
    pg.wait_for_timeout(350)
    if date:
        pg.fill('#record-date', date)
        pg.wait_for_timeout(200)
    if h is not None: pg.fill('#measure-height', str(h))
    if w is not None: pg.fill('#measure-weight', str(w))
    if hd is not None: pg.fill('#measure-head', str(hd))
    save_edit(pg)

def idb_keys(pg):
    return pg.evaluate("""async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('sprout'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      return await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => res(r.result); });
    }""")

def idb_sessions(pg):
    return pg.evaluate("""async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('sprout'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const keys = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => res(r.result); });
      const out = {};
      for (const k of keys) {
        if (typeof k === 'string' && k.startsWith('session:')) {
          out[k] = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); });
        }
      }
      return out;
    }""")

def read_code(pg):
    raw = pg.inner_text('#sync-invite-code').strip()
    code = re.sub(r'\s+', '', raw)
    assert re.match(r'^\d{6}$', code), f'pairing code not 6 digits: {raw!r}'
    return code, raw

def join_fields(pg, code, device_name):
    """A fresh device opens the app, sees the welcome screen and joins with a code."""
    pg.goto(BASE, wait_until='networkidle')
    pg.wait_for_selector('.welcome', timeout=8000)
    pg.click('.wcard__btn:has-text("加入家庭")')
    pg.wait_for_selector('dialog[open] #sync-join-title', timeout=8000)
    assert pg.input_value('#sync-join-code') == '', pg.input_value('#sync-join-code')
    pg.fill('#sync-join-code', code)
    pg.fill('#sync-join-device', device_name)

def submit_join(pg):
    pg.click('button[type=submit][form=sync-join-form]')
    wait(lambda: pg.locator('dialog[open] #sync-join-title').count() == 0, timeout=12, label='join sheet closed')

def leave_welcome(pg):
    pg.wait_for_selector('.welcome__foot', timeout=8000)
    pg.locator('.welcome__foot button').first.click()
    pg.wait_for_selector('.brand__name', timeout=8000)

def cleanup_remote():
    """Best-effort: dissolve any test family left behind by a failed run."""
    A = PAGES.get('A')
    if not A:
        return
    try:
        A.evaluate("""async () => {
          const db = await new Promise((res, rej) => { const r = indexedDB.open('sprout'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
          const keys = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => res(r.result); });
          for (const k of keys) {
            if (typeof k === 'string' && k.startsWith('session:')) {
              const s = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); });
              if (s && s.token) {
                try { await fetch('/api/v1/family', { method: 'DELETE', headers: { authorization: 'Bearer ' + s.token } }); } catch (e) {}
              }
            }
          }
        }""")
    except Exception:
        pass

def run():
    with sync_playwright() as p:
        launch_kwargs = {'executable_path': shots.CHROME, 'headless': True}
        if PROXY:
            launch_kwargs['proxy'] = {'server': PROXY}
        b = p.chromium.launch(**launch_kwargs)
        ctxA, A = new_page(b, 390, 844); PAGES['A'] = A
        # ---------- 1. device A creates family ----------
        seedA = state()
        A.goto(BASE, wait_until='networkidle')
        A.evaluate("s=>localStorage.setItem('sprout.growth.v2', JSON.stringify(s))", seedA)
        A.evaluate("()=>localStorage.setItem('sprout.onboarded.v1','1')")
        A.reload(wait_until='networkidle')
        A.wait_for_timeout(1500)
        open_sync(A)
        A.click('dialog[open] .btn--primary:has-text("创建家庭")')
        A.wait_for_selector('#sync-create-title')
        A.fill('#sync-family-name', '芽芽家')
        A.fill('#sync-create-device', '妈妈的 iPhone')
        A.click('button[type=submit][form=sync-create-form]')
        A.wait_for_selector('#sync-recovery-title', timeout=8000)
        A.wait_for_timeout(400)
        rcode = A.inner_text('.sync-code code').strip()
        assert re.match(r'^([A-Za-z0-9_-]{4} ){10}[A-Za-z0-9_-]{3}$', rcode), rcode
        log('recovery code', rcode)
        A.click('dialog[open] .btn--primary:has-text("我已保存")')
        A.wait_for_timeout(3000)
        sync_now(A)
        st = status_text(A)
        assert '1 台设备' in st and '端到端加密' in st and '密钥第' not in st, st
        # invite parent: a 6-digit pairing code
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-code', timeout=8000)
        label = A.inner_text('dialog[open] .sync-invite .cloud-field__label')
        assert label == '发给另一位家长的配对码', label
        code, raw_code = read_code(A)
        log('parent pairing code', raw_code)
        A.wait_for_timeout(300)
        A.screenshot(path=os.path.join(SHOTS, 'sync-pairing-code-390.png'))
        assert '#' not in A.url and 'invite' not in A.url, A.url
        # a second invite of the same kind should also work; keep one for later
        close_sheet(A)
        L = lib(A)
        assert len(L['profiles'][0]['records']) == 8

        # ---------- 2. device B joins with the pairing code ----------
        ctxB, B = new_page(b, 390, 844); PAGES['B'] = B
        join_fields(B, code, '爸爸的手机')
        B.wait_for_timeout(250)
        B.screenshot(path=os.path.join(SHOTS, 'sync-join-code-390.png'))
        submit_join(B)
        wait(lambda: lib(B) and len(lib(B)['profiles']) == 1, timeout=15, label='B pulled library')
        leave_welcome(B)
        LB = lib(B)
        log('B baby', LB['profiles'][0]['baby']['name'], 'records', len(LB['profiles'][0]['records']), 'active', LB['activeProfileId'])
        assert LB['profiles'][0]['baby']['name'] == '小芽'
        assert len(LB['profiles'][0]['records']) == 8
        assert rec_by_id(LB, 's8')['height'] == 108.4
        assert '芽芽家' in B.inner_text('.brand__sub')
        ks = idb_keys(B)
        assert any(k.startswith('session:') for k in ks) and 'space:local:library' in ks, ks
        sb = list(idb_sessions(B).values())
        assert len(sb) == 1 and sb[0]['keyEpoch'] == 1 and list(sb[0]['keys'].keys()) == ['1'], sb
        B.screenshot(path='/tmp/e2e-b-home.png')

        # ---------- 2b. flat permissions: a parent member manages the family too ----------
        open_sync(B)
        wait(lambda: B.locator('dialog[open] .sync-device').count() == 2, timeout=10, label='B device list')
        B.wait_for_timeout(300)
        assert B.locator('dialog[open] .sync-device:has-text("妈妈的 iPhone") .sync-device__remove').count() == 1, B.inner_text('dialog[open] .sync-devices')
        assert B.locator('dialog[open] .sync-device:has-text("爸爸的手机") .sync-device__remove').count() == 0, 'own device has no remove button'
        assert B.locator('dialog[open] .sync-danger__link--delete:has-text("解散家庭")').count() == 1
        assert B.locator('dialog[open] .sync-device:has-text("创建者")').count() == 0
        shots.shot(B, 'sync-member-panel-390.png')
        B.evaluate("""() => { const el = document.querySelector('dialog[open] .sheet__scroll'); el.scrollTop = el.scrollHeight; }""")
        B.wait_for_timeout(300)
        shots.shot(B, 'sync-member-panel-bottom-390.png')
        B.evaluate("""() => { const el = document.querySelector('dialog[open] .sheet__scroll'); el.scrollTop = 0; }""")
        B.wait_for_timeout(200)
        B.click('dialog[open] button:has-text("邀请另一位家长")')
        B.wait_for_selector('#sync-invite-code', timeout=8000)
        dcode = ''.join(ch for ch in B.inner_text('#sync-invite-code') if ch.isdigit())
        assert len(dcode) == 6, dcode
        B.locator('dialog[open] button:has-text("收起")').click()
        close_sheet(B)
        # new parent D joins with B's invite; B (a parent) revokes D's device through the API
        ctxD, D = new_page(b, 390, 844); PAGES['D'] = D
        join_fields(D, dcode, '测试设备 D')
        submit_join(D)
        wait(lambda: lib(D) and len(lib(D)['profiles']) == 1, timeout=15, label='D pulled library')
        leave_welcome(D)
        D.wait_for_timeout(800)
        sd = list(idb_sessions(D).values())[0]
        tokB = list(idb_sessions(B).values())[0]['token']
        pres = B.evaluate("""async ([tok, devId]) => {
          const r = await fetch('/api/v1/devices/' + encodeURIComponent(devId) + '/revoke', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: '{}' });
          return { status: r.status, body: await r.json().catch(() => null) };
        }""", [tokB, sd['deviceId']])
        log('parent B revokes parent D device:', pres)
        assert pres['status'] == 200 and pres['body']['ok'], pres
        dres = D.evaluate("""async (tok) => {
          const r = await fetch('/api/v1/sync/pull?since=0', { headers: { authorization: 'Bearer ' + tok } });
          return { status: r.status, body: await r.json().catch(() => null) };
        }""", sd['token'])
        assert dres['status'] == 401 and dres['body']['error']['code'] == 'DEVICE_REVOKED', dres
        ctxD.close(); PAGES.pop('D')

        # wrong code and reused code must both fail
        ctxX, X = new_page(b, 390, 844); PAGES['X'] = X
        wrong = code[:-1] + str((int(code[-1]) + 1) % 10)
        join_fields(X, wrong, '陌生设备')
        X.click('button[type=submit][form=sync-join-form]')
        X.wait_for_selector('dialog[open] .form-note--error', timeout=15000)
        err_wrong = X.inner_text('dialog[open] .form-note--error')
        log('wrong code error:', err_wrong)
        assert '配对码不对' in err_wrong, err_wrong
        X.fill('#sync-join-code', code)
        X.click('button[type=submit][form=sync-join-form]')
        wait(lambda: X.locator('dialog[open] .form-note--error').count() > 0 and '配对码不对' not in X.inner_text('dialog[open] .form-note--error'), timeout=15000, label='reused code error')
        err_used = X.inner_text('dialog[open] .form-note--error')
        log('reused code error:', err_used)
        assert '已经用过' in err_used, err_used
        ctxX.close(); PAGES.pop('X')

        # invite sheet on A
        open_sync(A)
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-code', timeout=8000)
        A.wait_for_timeout(400)
        A.screenshot(path='/tmp/e2e-invite.png')
        A.locator('dialog[open] button:has-text("收起")').click()
        close_sheet(A)

        # ---------- 3. B adds a record, A receives ----------
        add_record(B, None, 109.1, 17.9)
        wait(lambda: rec_by_id(lib(B), 's8') and len(lib(B)['profiles'][0]['records']) == 9, timeout=5, label='B local add')
        B.wait_for_timeout(2600)  # debounce + push
        sync_now(A)
        LA = lib(A)
        log('A records after B add:', len(LA['profiles'][0]['records']))
        assert len(LA['profiles'][0]['records']) == 9
        newrec = [r for r in LA['profiles'][0]['records'] if r['id'] not in {f's{i}' for i in range(1, 9)}]
        assert len(newrec) == 1 and newrec[0]['height'] == 109.1, newrec
        new_id = newrec[0]['id']
        log('new record id', new_id)
        close_sheet(A)

        # ---------- 4. A edits s8, B receives ----------
        open_edit(A, '2026-12-19')
        assert A.input_value('#measure-height') == '108.4'
        A.fill('#measure-height', '108.6')
        save_edit(A)
        A.wait_for_timeout(2200)
        sync_now(B)
        assert rec_by_id(lib(B), 's8')['height'] == 108.6, rec_by_id(lib(B), 's8')
        log('s8 after A edit =', rec_by_id(lib(B), 's8')['height'])
        close_sheet(B)

        # ---------- 5. conflict: B offline older edit vs A newer edit ----------
        ctxB.set_offline(True)
        B.wait_for_timeout(500)
        open_edit(B, '2026-12-19')
        B.fill('#measure-height', '108.5')
        save_edit(B)
        B.wait_for_timeout(300)
        LB = lib(B)
        assert rec_by_id(LB, 's8')['height'] == 108.5
        # A edits online while B is offline
        open_edit(A, '2026-12-19')
        A.fill('#measure-height', '108.8')
        save_edit(A)
        A.wait_for_timeout(2400)
        sync_now(A)
        assert rec_by_id(lib(A), 's8')['height'] == 108.8
        close_sheet(A)
        # B comes back online
        ctxB.set_offline(False)
        B.wait_for_timeout(2500)
        sync_now(B)
        LB = lib(B)
        log('B converged s8 height =', rec_by_id(LB, 's8')['height'])
        assert rec_by_id(LB, 's8')['height'] == 108.8, rec_by_id(LB, 's8')
        assert rec_by_id(LB, 's8')['weight'] == 17.6
        close_sheet(B)
        B.screenshot(path='/tmp/e2e-b-after-conflict.png')

        # A looks at history and restores B's stale version
        open_edit(A, '2026-12-19')
        A.click('dialog[open] .record-history-toggle')
        A.wait_for_selector('dialog[open] .record-history__item', timeout=8000)
        A.wait_for_timeout(300)
        A.screenshot(path='/tmp/e2e-history.png')
        items = A.locator('dialog[open] .record-history__item')
        texts = [items.nth(i).inner_text().replace('\n', ' | ') for i in range(items.count())]
        for t in texts: log('history item:', t)
        assert any('同步冲突：较旧的版本' in t and '108.5' in t and '爸爸的手机' in t for t in texts), texts
        assert any('被较新的修改覆盖' in t and '108.6' in t for t in texts), texts
        A.locator('dialog[open] .record-history__item:has-text("同步冲突") .record-history__restore').first.click()
        wait(lambda: A.locator('dialog[open] #record-sheet-title').count() == 0, timeout=6, label='restore closed sheet')
        assert rec_by_id(lib(A), 's8')['height'] == 108.5, rec_by_id(lib(A), 's8')
        A.wait_for_timeout(2400)
        sync_now(A)
        close_sheet(A)
        sync_now(B)
        assert rec_by_id(lib(B), 's8')['height'] == 108.5
        close_sheet(B)
        log('restored 108.5 propagated to B')

        # ---------- 6. multi-baby profile ----------
        A.click('.brand')
        A.wait_for_selector('dialog[open] #profiles-title')
        A.click('dialog[open] button:has-text("新建宝宝档案")')
        A.wait_for_selector('#new-baby-name')
        A.fill('#new-baby-name', '小豆')
        A.locator('dialog[open] button[role=radio]:has-text("男")').first.click()
        A.fill('#new-baby-birth', '2025-06-01')
        A.click('dialog[open] button[type=submit][form=new-profile-form]')
        wait(lambda: A.locator('dialog[open] #profiles-title').count() == 0 and '小豆' in (A.inner_text('.brand__name') if A.locator('.brand__name').count() else ''), timeout=6, label='switched to 小豆')
        A.wait_for_timeout(2200)
        sync_now(A)
        close_sheet(A)
        sync_now(B)
        close_sheet(B)
        LB = lib(B)
        assert profile_by_name(LB, '小豆') is not None, [p['baby']['name'] for p in LB['profiles']]
        assert len(LB['profiles']) == 2
        # B switches to 小豆 locally and sees empty ledger
        B.click('.brand'); B.wait_for_selector('dialog[open] #profiles-title')
        B.locator('dialog[open] .profile-card:has-text("小豆")').click()
        B.wait_for_timeout(600)
        assert '小豆' in B.inner_text('.brand__name')
        close_sheet(B) if B.locator('dialog[open] button.sheet__close').count() else None
        # B adds record for 小豆
        add_record(B, None, 80.5, 10.8)
        B.wait_for_timeout(2400)
        sync_now(B); close_sheet(B)
        sync_now(A)
        close_sheet(A)
        ld = profile_by_name(lib(A), '小豆')
        log('小豆 records on A:', [(r['date'], r.get('height')) for r in ld['records']])
        assert len(ld['records']) == 1 and ld['records'][0]['height'] == 80.5

        # ---------- 7. another device joins with the same pairing-code entry ----------
        open_sync(A)
        assert A.locator('dialog[open] button:has-text("添加我的另一台设备")').count() == 0, 'second device button should be gone'
        assert A.locator('dialog[open] .sync-section:has(#sync-invite-title) button').count() == 1, 'only one invite button should remain'
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-code', timeout=8000)
        label = A.inner_text('dialog[open] .sync-invite .cloud-field__label')
        assert label == '发给另一位家长的配对码', f'a previous invite lingered: {label}'
        dcode, draw = read_code(A)
        log('device pairing code', draw)
        close_sheet(A)
        ctxC, C = new_page(b, 390, 844); PAGES['C'] = C
        join_fields(C, dcode, '妈妈的 iPad')
        submit_join(C)
        wait(lambda: lib(C) and len(lib(C)['profiles']) == 2, timeout=15, label='C pulled library')
        leave_welcome(C)
        log('C profiles', [p['baby']['name'] for p in lib(C)['profiles']])
        sc = list(idb_sessions(C).values())
        assert len(sc) == 1 and sc[0]['keyEpoch'] == 1 and list(sc[0]['keys'].keys()) == ['1'], sc
        # A sees 3 devices
        sync_now(A)
        open_sync(A)
        A.wait_for_timeout(600)
        devs = [A.locator('.sync-device').nth(i).inner_text().replace('\n', ' ') for i in range(A.locator('.sync-device').count())]
        for d in devs: log('A device:', d)
        assert any('妈妈的 iPad' in d for d in devs), devs
        assert any('爸爸的手机' in d for d in devs)
        A.screenshot(path='/tmp/e2e-family-3dev.png')
        close_sheet(A)

        # ---------- 8. revoke B: token revoked, family key stays the same ----------
        open_sync(A)
        A.locator('.sync-device:has-text("爸爸的手机") .sync-device__remove').click()
        A.wait_for_selector('.sync-confirm .btn--danger')
        A.wait_for_timeout(250)
        A.screenshot(path=os.path.join(SHOTS, 'sync-revoke-confirm-390.png'))
        A.click('.sync-confirm .btn--danger')
        wait(
            lambda: '2 台设备' in status_text(A) and '端到端加密' in status_text(A) and '密钥第' not in status_text(A),
            timeout=20,
            label='A refreshed after revoke',
        )
        wait(
            lambda: '已同步' in status_text(A) and A.locator('dialog[open] .sync-status__btn:not([disabled])').count() > 0,
            timeout=25,
            label='A settled after revoke',
        )
        log('after revoke settled:', ' '.join(status_text(A).split()))
        devs = [A.locator('.sync-device').nth(i).inner_text().replace('\n', ' ') for i in range(A.locator('.sync-device').count())]
        for d in devs: log('A device:', d)
        assert len(devs) == 2, devs
        assert not any('爸爸的手机' in d for d in devs), ('removed device must disappear from the list', devs)
        assert A.locator('.sync-device:has-text("已移除")').count() == 0
        # the API itself no longer lists revoked devices
        fam_api = A.evaluate("""async (tok) => {
          const r = await fetch('/api/v1/family', { headers: { authorization: 'Bearer ' + tok } });
          return await r.json();
        }""", list(idb_sessions(A).values())[0]['token'])
        assert [d['status'] for d in fam_api['devices']] == ['active', 'active'], fam_api['devices']
        sa = list(idb_sessions(A).values())
        assert len(sa) == 1 and sa[0]['keyEpoch'] == 1 and list(sa[0]['keys'].keys()) == ['1'], ('key must not rotate on revoke', sa[0].get('keyEpoch'), list(sa[0]['keys'].keys()))
        A.screenshot(path=os.path.join(SHOTS, 'sync-after-revoke-390.png'))
        close_sheet(A)

        # B is revoked
        open_sync(B)
        wait(lambda: '已被移出家庭' in status_text(B), timeout=15, label='B revoked status')
        log('B status:', ' '.join(status_text(B).split()))
        assert B.locator('dialog[open] .sync-status__btn').is_disabled()
        B.screenshot(path='/tmp/e2e-b-revoked.png')
        close_sheet(B)

        # A writes a record with the same key; C can read it, B cannot
        A.click('.dock__tab:has-text("成长")')
        # A is on 小豆 profile now; switch back to 小芽
        A.click('.brand'); A.wait_for_selector('dialog[open] #profiles-title')
        A.locator('dialog[open] .profile-card:has-text("小芽")').click()
        A.wait_for_timeout(600)
        add_record(A, '2026-11-01', 110.2, 18.1)
        A.wait_for_timeout(2400)
        sync_now(A); close_sheet(A)
        assert rec_by_id(lib(A), 's8') is not None
        extra = [r for r in lib(A)['profiles'][0]['records'] if r['date'] == '2026-11-01']
        assert len(extra) == 1
        # C syncs and gets it
        sync_now(C)
        stc = status_text(C)
        log('C status:', ' '.join(stc.split()))
        assert '2 台设备' in stc and '端到端加密' in stc and '密钥第' not in stc, stc
        lextra = [r for r in profile_by_name(lib(C), '小芽')['records'] if r['date'] == '2026-11-01']
        assert len(lextra) == 1 and lextra[0]['height'] == 110.2, lextra
        sc = list(idb_sessions(C).values())
        assert sc[0]['keyEpoch'] == 1 and list(sc[0]['keys'].keys()) == ['1'], sc[0].get('keyEpoch')
        close_sheet(C)
        # B still revoked, does not have the new record
        open_sync(B)
        B.wait_for_timeout(500)
        assert '已被移出家庭' in status_text(B)
        close_sheet(B)
        LBr = lib(B)
        assert not any(r['date'] == '2026-11-01' for r in LBr['profiles'][0]['records'])
        log('B data after revoke:', len(LBr['profiles'][0]['records']), 'records (no new one)')

        # ---------- 9. B leaves the family, keeps a local copy ----------
        open_sync(B)
        B.locator('dialog[open] .sync-danger__link:has-text("离开这个家庭")').click()
        B.wait_for_selector('dialog[open] .sync-confirm .btn--danger')
        B.click('dialog[open] .sync-confirm .btn--danger')
        wait(lambda: B.locator('dialog[open] #sync-title').count() == 0, timeout=8, label='leave closed')
        B.wait_for_timeout(800)
        assert B.locator('.brand__name').count() > 0, 'B should land on local copy'
        LBl = lib(B)
        log('B after leave: space keys', [k for k in idb_keys(B) if k.startswith('session:') or k.startswith('space:')])
        assert not any(k.startswith('session:') for k in idb_keys(B))
        assert LBl['profiles'][0]['baby']['name'] == '小芽' and len(LBl['profiles'][0]['records']) == 9
        open_sync(B)
        B.wait_for_timeout(500)
        assert B.inner_text('#sync-title') == '家庭同步'
        assert B.locator('dialog[open] button:has-text("创建家庭")').count() == 1
        assert B.locator('dialog[open] button:has-text("用配对码加入")').count() == 1
        B.screenshot(path='/tmp/e2e-b-left.png')
        close_sheet(B)

        # ---------- 10. API boundaries of the simplified model ----------
        tok = list(idb_sessions(A).values())[0]['token']
        api = A.evaluate("""async (tok) => {
          const out = {};
          const auth = { authorization: 'Bearer ' + tok, 'content-type': 'application/json' };
          let r = await fetch('/api/v1/keys/envelopes', { headers: auth });
          out.envelopes = { status: r.status, body: await r.json() };
          r = await fetch('/api/v1/invites', { method: 'POST', headers: auth, body: JSON.stringify({ role: 'parent', lookup: 'A'.repeat(43) }) });
          out.inviteNoWrap = { status: r.status, body: await r.json() };
          r = await fetch('/api/v1/invites/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '123456', deviceId: 'dev-x' }) });
          out.redeemRawCode = { status: r.status, body: await r.json() };
          r = await fetch('/api/v1/invites/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lookup: 'B'.repeat(43), deviceId: 'dev-x' }) });
          out.redeemUnknown = { status: r.status, body: await r.json() };
          return out;
        }""", tok)
        assert api['envelopes']['status'] == 404, api['envelopes']
        assert api['inviteNoWrap']['status'] == 400, api['inviteNoWrap']
        assert api['redeemRawCode']['status'] == 400 and api['redeemRawCode']['body']['error']['code'] == 'BAD_INVITE', api['redeemRawCode']
        assert api['redeemUnknown']['status'] == 404 and api['redeemUnknown']['body']['error']['code'] == 'BAD_INVITE', api['redeemUnknown']
        log('api checks ok:', {k: v['status'] for k, v in api.items()})

        # ---------- 11. A dissolves the family ----------
        open_sync(C)
        C.locator('.sync-device:has-text("妈妈的 iPad")').count()
        close_sheet(C)

        open_sync(A)
        A.locator('dialog[open] .sync-danger__link:has-text("解散家庭")').click()
        A.wait_for_selector('dialog[open] .sync-confirm .btn--danger')
        A.click('dialog[open] .sync-confirm .btn--danger')
        wait(lambda: A.locator('dialog[open] #sync-title').count() == 0, timeout=10, label='dissolve closed')
        A.wait_for_timeout(800)
        assert A.locator('.brand__name').count() > 0
        log('A after dissolve:', A.inner_text('.brand__sub'))
        A.screenshot(path='/tmp/e2e-a-after-dissolve.png')
        # C syncs -> 401 family gone
        open_sync(C)
        C.wait_for_timeout(400)
        try:
            C.click('dialog[open] .sync-status__btn')
        except Exception:
            pass
        C.wait_for_timeout(1500)
        log('C status after dissolve:', ' '.join(status_text(C).split()) if status_text(C) else C.inner_text('dialog[open] .sheet__title'))
        C.screenshot(path='/tmp/e2e-c-after-dissolve.png')
        close_sheet(C)

        print('ERRS A', A.errs)
        print('ERRS B', B.errs)
        print('ERRS C', C.errs)
        b.close()

try:
    run()
    print('E2E OK')
except Exception:
    traceback.print_exc()
    for n, pg in PAGES.items():
        print('ERRS', n, getattr(pg, 'errs', [])[-8:])
    cleanup_remote()
    sys.exit(1)
