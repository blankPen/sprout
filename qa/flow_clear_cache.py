"""QA for 设置 → 数据与备份 → 清除本地缓存 (two-step confirmation).

Always runs the local-space case (works on the production preview or online):

    python3 qa/flow_clear_cache.py http://127.0.0.1:4188/
    QA_PROXY=http://127.0.0.1:7890 python3 qa/flow_clear_cache.py https://sprout.529629354.workers.dev/

With QA_FAMILY=1 (needs the Worker API + D1, e.g. wrangler dev on 8787) it also
joins a second device, wipes the family device, and checks the cloud family is
untouched while the wiped device is revoked.
"""
import sys, os, time, json
import shots
from shots import state, new_page
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188/'
shots.BASE = BASE
PROXY = os.environ.get('QA_PROXY') or None
WITH_FAMILY = os.environ.get('QA_FAMILY') == '1'
SHOTS = shots.SHOTS
FAILS = []
PASSES = []

def check(name, ok, detail=''):
    if ok:
        PASSES.append(name)
        print(f'PASS {name} {detail}'.rstrip(), flush=True)
    else:
        FAILS.append((name, detail))
        print(f'FAIL {name} {detail}', flush=True)

def log(*a):
    print('·', *a, flush=True)

TRACK_CACHES = """() => {
  window.__cacheDeleted = [];
  if (typeof caches !== 'undefined') {
    const orig = caches.delete.bind(caches);
    caches.delete = (key) => {
      window.__cacheDeleted.push(key);
      try { sessionStorage.setItem('qa.cacheDeleted', JSON.stringify(window.__cacheDeleted)); } catch (e) {}
      return orig(key);
    };
  }
}"""

def idb_dump(pg):
    return pg.evaluate("""async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('sprout');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      const out = {};
      await new Promise((res) => {
        const tx = db.transaction('kv', 'readonly');
        const st = tx.objectStore('kv');
        const rq = st.openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { out[c.key] = c.value; c.continue(); } else res(); };
        rq.onerror = () => res();
      });
      db.close();
      return out;
    }""")

def open_settings(pg):
    pg.click('.avatar-btn')
    pg.wait_for_selector('dialog[open] #settings-title')
    pg.wait_for_timeout(350)
    pg.locator('dialog[open] .cache-clear').scroll_into_view_if_needed()
    pg.wait_for_timeout(250)

def wait_for_caches(pg, timeout=6.0):
    t = time.time()
    while time.time() - t < timeout:
        n = pg.evaluate("async () => (typeof caches === 'undefined' ? 0 : (await caches.keys()).length)")
        if n > 0:
            return n
        time.sleep(0.2)
    return 0

def run_local(b):
    print('\n== local space: two-step confirm clears data + offline cache ==', flush=True)
    ctx, pg = new_page(b, 390, 844)
    shots.seed(pg, state())
    cached_before = wait_for_caches(pg)
    log('precache entries before clear:', cached_before)
    open_settings(pg)
    check('local: clear button visible in 数据与备份', pg.locator('dialog[open] .cache-clear__btn').count() == 1 and '清除本地缓存' in pg.inner_text('dialog[open] .cache-clear'))
    shots.shot(pg, 'clear-cache-button-390.png')
    pg.click('dialog[open] .cache-clear__btn')
    pg.wait_for_selector('dialog[open] .cache-clear__confirm')
    pg.wait_for_timeout(250)
    title = pg.inner_text('#cache-clear-title')
    desc = pg.inner_text('#cache-clear-desc')
    log('confirm title:', title)
    log('confirm desc:', desc)
    check('local: confirm asks again with counts', '确认清除' in title and '1 个宝宝档案' in desc and '8 条记录' in desc and '无法恢复' in desc and 'JSON 备份' in desc)
    check('local: local-only copy has no family warning', '云端家庭' not in desc and '唯一在用' not in desc)
    active = pg.evaluate("() => (document.activeElement && document.activeElement.textContent || '').trim()")
    check('local: safe button focused by default', active == '先留着', f'active={active!r}')
    shots.shot(pg, 'clear-cache-confirm-390.png')
    # cancel keeps everything
    pg.click('dialog[open] .cache-clear__confirm .btn--ghost')
    pg.wait_for_timeout(250)
    check('local: 先留着 closes confirm and keeps button', pg.locator('dialog[open] .cache-clear__confirm').count() == 0 and pg.locator('dialog[open] .cache-clear__btn').count() == 1)
    lib = lib_now(pg)
    check('local: data untouched after cancel', len(lib['profiles'][0]['records']) == 8 and pg.evaluate("localStorage.getItem('sprout.onboarded.v1')") == '1', f"records={len(lib['profiles'][0]['records'])}")
    # confirm: wipe
    pg.evaluate(TRACK_CACHES)
    pg.click('dialog[open] .cache-clear__btn')
    pg.wait_for_selector('dialog[open] .cache-clear__confirm')
    pg.click('dialog[open] .cache-clear__confirm .btn--danger')
    pg.wait_for_selector('.welcome', timeout=15000)
    pg.wait_for_timeout(1200)
    check('local: after clear the app reloads to the welcome page', pg.locator('.welcome').count() == 1 and '小芽日记' in pg.inner_text('.welcome'))
    check('local: onboarding flag removed', pg.evaluate("localStorage.getItem('sprout.onboarded.v1')") is None)
    lib = lib_now(pg)
    log('library after clear:', json.dumps(lib, ensure_ascii=False))
    check('local: fresh placeholder library (1 profile, 0 records)', len(lib['profiles']) == 1 and len(lib['profiles'][0]['records']) == 0 and lib['profiles'][0]['baby']['name'] == '小芽')
    dump = idb_dump(pg)
    log('idb keys after clear:', sorted(dump.keys()))
    raw = dump.get('space:local:library')
    check('local: IndexedDB holds only the fresh local space', raw is not None and len(raw['profiles']) == 1 and len(raw['profiles'][0]['records']) == 0 and not any(k.startswith('session:') or k.startswith('sync:') or k.startswith('space:') and k != 'space:local:library' for k in dump))
    remaining = pg.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('sprout.'))")
    check('local: only the fresh mirror remains in localStorage', remaining == ['sprout.growth.v2'], str(remaining))
    deleted = pg.evaluate("() => { try { return JSON.parse(sessionStorage.getItem('qa.cacheDeleted') || '[]'); } catch (e) { return []; } }")
    if cached_before > 0:
        check('local: offline page cache was deleted', len(deleted) >= cached_before, f'deleted={deleted}')
    else:
        log('no precache observed in this environment; skipping cache deletion count')
    errs = [e for e in pg.errs if 'favicon' not in str(e[1])]
    check('local: no page errors', not errs, str(errs[:2]))
    ctx.close()

def lib_now(pg):
    return pg.evaluate("JSON.parse(localStorage.getItem('sprout.growth.v2') || 'null')")

def session_of(pg):
    return pg.evaluate("""async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('sprout');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      const out = await new Promise((res) => {
        const tx = db.transaction('kv', 'readonly');
        const st = tx.objectStore('kv');
        const rq = st.openCursor();
        let found = null;
        rq.onsuccess = () => { const c = rq.result; if (c) { if (String(c.key).startsWith('session:')) found = c.value; c.continue(); } else res(found); };
        rq.onerror = () => res(null);
      });
      db.close();
      return out;
    }""")

def open_sync(pg):
    if pg.locator('dialog[open] #sync-title').count() == 0:
        pg.click('.avatar-btn')
        pg.wait_for_selector('dialog[open] #settings-title')
        pg.locator('dialog[open] .cloud-entry').scroll_into_view_if_needed()
        pg.click('dialog[open] .cloud-entry')
    pg.wait_for_selector('dialog[open] #sync-title')
    pg.wait_for_timeout(400)

def run_family(b):
    print('\n== family space: wipe revokes this device only, cloud family stays ==', flush=True)
    a_ctx, A = new_page(b, 390, 844)
    b_ctx, B = new_page(b, 390, 844)
    try:
        shots.seed(A, state())
        # A creates a family
        open_sync(A)
        A.click('dialog[open] .btn--primary:has-text("创建家庭")')
        A.wait_for_selector('#sync-create-title')
        A.fill('#sync-family-name', '清缓存家')
        A.fill('#sync-create-device', '妈妈的 iPhone')
        A.click('button[type=submit][form=sync-create-form]')
        A.wait_for_selector('#sync-recovery-title', timeout=10000)
        A.wait_for_timeout(400)
        A.click('dialog[open] .btn--primary:has-text("我已保存")')
        A.wait_for_timeout(2500)
        # sole device: the warning says clearing locks this device out of the family
        open_settings(A)
        A.click('dialog[open] .cache-clear__btn')
        A.wait_for_selector('dialog[open] .cache-clear__confirm')
        A.wait_for_timeout(250)
        sole_desc = A.inner_text('#cache-clear-desc')
        log('sole-device confirm desc:', sole_desc)
        check('family: sole-device warning shown when only one device is active', '云端家庭的数据不会被删除' in sole_desc and '唯一在用' in sole_desc and '无法再进入这个家庭' in sole_desc)
        A.click('dialog[open] .cache-clear__confirm .btn--ghost')
        A.wait_for_timeout(200)
        A.click('dialog[open] button.sheet__close')
        A.wait_for_timeout(550)
        # invite B as the second parent
        open_sync(A)
        A.click('dialog[open] button:has-text("邀请另一位家长")')
        A.wait_for_selector('#sync-invite-code', timeout=10000)
        code = ''.join(ch for ch in A.inner_text('#sync-invite-code') if ch.isdigit())
        assert len(code) == 6, code
        B.goto(BASE, wait_until='networkidle')
        B.wait_for_selector('.welcome')
        B.click('.wcard__btn:has-text("加入家庭")')
        B.wait_for_selector('#sync-join-code')
        B.fill('#sync-join-code', code)
        B.fill('#sync-join-device', '爸爸的手机')
        B.click('button[type=submit][form=sync-join-form]')
        B.wait_for_selector('.welcome__foot button', timeout=10000)
        B.locator('.welcome__foot button').first.click()
        B.wait_for_selector('.brand__name', timeout=10000)
        B.wait_for_timeout(2500)
        sa = session_of(A)
        sb = session_of(B)
        check('family: both devices have sessions', bool(sa and sa.get('token')) and bool(sb and sb.get('token')) and sa['familyId'] == sb['familyId'], f"family={sa and sa.get('familyId')}")
        # sole device warning is NOT shown when two devices are active
        A.click('dialog[open] button.sheet__close')
        A.wait_for_timeout(550)
        open_settings(A)
        A.evaluate(TRACK_CACHES)
        cached_before = wait_for_caches(A)
        A.click('dialog[open] .cache-clear__btn')
        A.wait_for_selector('dialog[open] .cache-clear__confirm')
        A.wait_for_timeout(250)
        desc = A.inner_text('#cache-clear-desc')
        log('family confirm desc:', desc)
        check('family: warning explains cloud data stays and rejoin needs a new code', '云端家庭的数据不会被删除' in desc and '退出家庭' in desc and '重新生成配对码' in desc and '未同步' not in desc and '还没同步到云端' in desc)
        check('family: no sole-device warning when 2 devices are active', '唯一在用' not in desc)
        shots.shot(A, 'clear-cache-confirm-family-390.png')
        A.click('dialog[open] .cache-clear__confirm .btn--danger')
        A.wait_for_selector('.welcome', timeout=15000)
        A.wait_for_timeout(1200)
        check('family: wiped device lands on the welcome page', A.locator('.welcome').count() == 1)
        dump = idb_dump(A)
        check('family: wiped device keeps no family session or data', not any(k.startswith('session:') or k.startswith('sync:') for k in dump) and 'space:local:library' in dump)
        deleted = A.evaluate("() => { try { return JSON.parse(sessionStorage.getItem('qa.cacheDeleted') || '[]'); } catch (e) { return []; } }")
        if cached_before > 0:
            check('family: offline page cache was deleted', len(deleted) >= cached_before, f'deleted={deleted}')
        # cloud side: family still exists, A's device revoked, B still active
        info = B.evaluate("""async (token) => {
          const r = await fetch('/api/v1/family', { headers: { Authorization: 'Bearer ' + token } });
          return { status: r.status, body: await r.json().catch(() => null) };
        }""", sb['token'])
        log('family after A wipe:', json.dumps(info, ensure_ascii=False))
        dev_ids = [d['id'] for d in (info.get('body') or {}).get('devices', [])]
        check('family: cloud family still there for B', info['status'] == 200 and (info['body'].get('family') or {}).get('id') == sb['familyId'])
        check('family: wiped device was revoked, B stays active', dev_ids == [sb['deviceId']], f"devices={dev_ids} wiped={sa['deviceId']} B={sb['deviceId']}")
        old = B.evaluate("""async ([base, token]) => {
          const r = await fetch(base + '/api/v1/sync/pull?since=0', { headers: { Authorization: 'Bearer ' + token } });
          return r.status;
        }""", [BASE.rstrip('/'), sa['token']])
        check('family: wiped device token no longer works', old == 401, f'status={old}')
        # cleanup: B dissolves the family
        B.evaluate("""async (token) => {
          await fetch('/api/v1/family', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } }).catch(() => null);
        }""", sb['token'])
    finally:
        a_ctx.close()
        b_ctx.close()

with sync_playwright() as p:
    launch = {'executable_path': shots.CHROME, 'headless': True}
    if PROXY:
        launch['proxy'] = {'server': PROXY}
    b = p.chromium.launch(**launch)
    try:
        run_local(b)
        if WITH_FAMILY:
            run_family(b)
    finally:
        b.close()

print(f'\n{len(PASSES)} PASS, {len(FAILS)} FAIL')
if FAILS:
    for n, d in FAILS:
        print('  FAIL', n, d)
    sys.exit(1)
print('CLEAR CACHE OK')
