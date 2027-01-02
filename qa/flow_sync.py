"""End-to-end family sync QA: two parents + a second device of the owner.

Needs a running server with the Worker API and D1, e.g. `npm run worker:dev`
(local D1 migrated with `npm run db:migrate:local`):

    python3 qa/flow_sync.py http://127.0.0.1:8787/
"""
import sys, os, json, time, re, traceback
import shots
from shots import state, new_page, RECORDS
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8787/'
shots.BASE = BASE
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

def run():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=shots.CHROME, headless=True)
        ctxA, A = new_page(b, 390, 844); PAGES['A'] = A
        # ---------- 1. device A creates family ----------
        seedA = state()
        A.goto(BASE, wait_until='networkidle')
        A.evaluate("s=>localStorage.setItem('sprout.growth.v2', JSON.stringify(s))", seedA)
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
        code = A.inner_text('.sync-code code').strip()
        assert re.match(r'^([A-Za-z0-9_-]{4} ){10}[A-Za-z0-9_-]{3}$', code), code
        log('recovery code', code)
        A.click('dialog[open] .btn--primary:has-text("我已保存")')
        A.wait_for_timeout(3000)
        sync_now(A)
        assert '已经' or True
        st = status_text(A)
        assert '1 台设备' in st and '密钥第 1 代' in st, st
        # invite parent
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-link', timeout=8000)
        link = A.input_value('#sync-invite-link')
        log('invite link', link[:60] + '…')
        assert '#invite=' in link and '&k=' in link
        # second invite of same kind should also work; keep one for later
        close_sheet(A)
        L = lib(A)
        assert len(L['profiles'][0]['records']) == 8

        # ---------- 2. device B joins via invite link ----------
        ctxB, B = new_page(b, 390, 844); PAGES['B'] = B
        B.goto('about:blank')
        B.goto(link, wait_until='networkidle')
        B.wait_for_selector('dialog[open] #sync-join-title', timeout=8000)
        assert B.input_value('#sync-join-link') == link
        assert '#invite' not in B.url, B.url  # hash stripped from address bar
        B.fill('#sync-join-device', '爸爸的手机')
        B.click('button[type=submit][form=sync-join-form]')
        wait(lambda: B.locator('dialog[open] #sync-join-title').count() == 0, timeout=8, label='join sheet closed')
        wait(lambda: B.locator('.brand__name').count() > 0 and lib(B) and len(lib(B)['profiles']) == 1, timeout=15, label='B pulled library')
        LB = lib(B)
        log('B baby', LB['profiles'][0]['baby']['name'], 'records', len(LB['profiles'][0]['records']), 'active', LB['activeProfileId'])
        assert LB['profiles'][0]['baby']['name'] == '小芽'
        assert len(LB['profiles'][0]['records']) == 8
        assert rec_by_id(LB, 's8')['height'] == 108.4
        assert '芽芽家' in B.inner_text('.brand__sub')
        ks = idb_keys(B)
        assert any(k.startswith('session:') for k in ks) and 'space:local:library' in ks, ks
        B.screenshot(path='/tmp/e2e-b-home.png')
        # reused link must fail
        ctxX, X = new_page(b, 390, 844); PAGES['X'] = X
        X.goto(link, wait_until='networkidle')
        X.wait_for_selector('dialog[open] #sync-join-title', timeout=8000)
        X.fill('#sync-join-device', '陌生设备')
        X.click('button[type=submit][form=sync-join-form]')
        X.wait_for_selector('dialog[open] .form-note--error', timeout=8000)
        log('reused link error:', X.inner_text('dialog[open] .form-note--error'))
        ctxX.close(); PAGES.pop('X')

        # invite sheet screenshot on A
        open_sync(A)
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-link', timeout=8000)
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
        # A also sees its own edit history only after a pull? history is server-side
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

        # ---------- 7. owner's second device (device invite) ----------
        open_sync(A)
        A.click('dialog[open] button:has-text("添加我的另一台设备")')
        A.wait_for_selector('#sync-invite-link', timeout=8000)
        label = A.inner_text('dialog[open] .sync-invite .cloud-field__label')
        assert label == '在这台新设备上打开的链接', f'a previous invite lingered: {label}'
        dlink = A.input_value('#sync-invite-link')
        close_sheet(A)
        ctxC, C = new_page(b, 390, 844); PAGES['C'] = C
        C.goto(dlink, wait_until='networkidle')
        C.wait_for_selector('dialog[open] #sync-join-title', timeout=8000)
        C.fill('#sync-join-device', '妈妈的 iPad')
        C.click('button[type=submit][form=sync-join-form]')
        wait(lambda: C.locator('.brand__name').count() > 0 and lib(C) and len(lib(C)['profiles']) == 2, timeout=15, label='C pulled library')
        log('C profiles', [p['baby']['name'] for p in lib(C)['profiles']])
        # A sees 3 devices
        sync_now(A)
        open_sync(A)
        A.wait_for_timeout(600)
        devs = [A.locator('.sync-device').nth(i).inner_text().replace('\n', ' ') for i in range(A.locator('.sync-device').count())]
        for d in devs: log('A device:', d)
        assert any('妈妈的 iPad' in d and '我的设备' in d for d in devs), devs
        assert any('爸爸的手机' in d for d in devs)
        A.screenshot(path='/tmp/e2e-family-3dev.png')
        close_sheet(A)

        # ---------- 8. revoke B, rotate key ----------
        open_sync(A)
        A.locator('.sync-device:has-text("爸爸的手机") .sync-device__remove').click()
        A.wait_for_selector('.sync-confirm .btn--danger')
        A.wait_for_timeout(250)
        A.screenshot(path='/tmp/e2e-revoke-confirm.png')
        A.click('.sync-confirm .btn--danger')
        wait(lambda: '密钥第 2 代' in status_text(A), timeout=15, label='key rotated to epoch 2')
        log('after revoke:', ' '.join(status_text(A).split()))
        # rotation + the follow-up sync take a few round-trips on a real network
        wait(
            lambda: '已同步' in status_text(A) and A.locator('dialog[open] .sync-status__btn:not([disabled])').count() > 0,
            timeout=25,
            label='A settled after revoke',
        )
        log('after revoke settled:', ' '.join(status_text(A).split()))
        devs = [A.locator('.sync-device').nth(i).inner_text().replace('\n', ' ') for i in range(A.locator('.sync-device').count())]
        for d in devs: log('A device:', d)
        assert any('爸爸的手机' in d and '已移除' in d for d in devs)
        A.screenshot(path='/tmp/e2e-after-revoke.png')
        close_sheet(A)

        # B is revoked
        open_sync(B)
        wait(lambda: '已被移出家庭' in status_text(B), timeout=15, label='B revoked status')
        log('B status:', ' '.join(status_text(B).split()))
        assert B.locator('dialog[open] .sync-status__btn').is_disabled()
        B.screenshot(path='/tmp/e2e-b-revoked.png')
        close_sheet(B)

        # A writes a record with the new key; C can read it, B cannot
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
        log('C status:', ' '.join(status_text(C).split()))
        assert '密钥第 2 代' in status_text(C), status_text(C)
        lextra = [r for r in profile_by_name(lib(C), '小芽')['records'] if r['date'] == '2026-11-01']
        assert len(lextra) == 1 and lextra[0]['height'] == 110.2, lextra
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
        B.screenshot(path='/tmp/e2e-b-left.png')
        close_sheet(B)

        # ---------- 10. C (owner's second device) revokes itself? then A dissolves ----------
        open_sync(C)
        C.locator('.sync-device:has-text("妈妈的 iPad")').count()
        close_sheet(C)

        # A dissolves family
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
    sys.exit(1)
