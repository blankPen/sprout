"""Manual JSON backup QA: export, validation, restore into a fresh device.

    python3 qa/flow_backup.py http://127.0.0.1:4188/
"""
import sys, os, json, time, re, traceback
import shots
from shots import state, new_page
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188/'
shots.BASE = BASE

def lib(pg):
    return pg.evaluate("JSON.parse(localStorage.getItem('sprout.growth.v2')||'null')")

def open_settings(pg):
    pg.click('.avatar-btn')
    pg.wait_for_selector('dialog[open] #settings-title')
    pg.locator('dialog[open] .backup-json').scroll_into_view_if_needed()
    pg.wait_for_timeout(300)

def run():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=shots.CHROME, headless=True)
        ctx, pg = new_page(b, 390, 844)
        shots.seed(pg, state())
        L0 = lib(pg)
        assert len(L0['profiles']) == 1 and len(L0['profiles'][0]['records']) == 8, L0
        open_settings(pg)
        pg.screenshot(path='/tmp/json-settings.png')
        # CSV backup UI is gone: JSON is the only backup format in settings
        sheet_text = pg.inner_text('dialog[open] .sheet__scroll')
        assert 'CSV' not in sheet_text and 'csv' not in sheet_text, sheet_text
        assert 'JSON' in sheet_text, sheet_text
        assert pg.locator('dialog[open] .file-btn').count() == 1, pg.locator('dialog[open] .file-btn').count()
        # JSON export
        with pg.expect_download() as d2:
            pg.locator('dialog[open] .json-btn:has-text("导出 JSON 备份")').click()
        dl2 = d2.value
        path = '/tmp/sprout-backup-test.json'
        dl2.save_as(path)
        print('json export:', dl2.suggested_filename)
        assert re.match(r'^sprout-backup-\d{8}-\d{4}\.json$', dl2.suggested_filename), dl2.suggested_filename
        data = json.load(open(path, encoding='utf-8'))
        assert data['format'] == 'sprout-growth-backup' and data['version'] == 1, data.keys()
        assert data['summary']['profileCount'] == 1 and data['summary']['recordCount'] == 8, data['summary']
        assert len(data['library']['profiles'][0]['records']) == 8
        txt = open(path, encoding='utf-8').read()
        print('backup keys:', list(data.keys()), 'device:', data.get('device'))
        assert 'token' not in txt.lower() and 'privateKey' not in txt
        pg.wait_for_timeout(300)
        pg.screenshot(path='/tmp/json-settings-bottom.png')

        # invalid file
        bad = '/tmp/sprout-bad.json'
        open(bad, 'w', encoding='utf-8').write('{"hello": 1}')
        pg.set_input_files('dialog[open] input[type=file][accept*="json"]', bad)
        pg.wait_for_selector('dialog[open] .backup-json .form-note--error', timeout=5000)
        print('bad file error:', pg.inner_text('dialog[open] .backup-json .form-note--error'))

        # restore into a fresh context (local space, placeholder profile)
        ctx2, pg2 = new_page(b, 390, 844)
        shots.seed(pg2, None)
        print('fresh before:', pg2.inner_text('.brand__name'), len(lib(pg2)['profiles'][0]['records']))
        open_settings(pg2)
        pg2.set_input_files('dialog[open] input[type=file][accept*="json"]', path)
        pg2.wait_for_selector('dialog[open] .backup-json .import-panel', timeout=5000)
        print('preview:', pg2.inner_text('dialog[open] .backup-json .import-panel').replace('\n', ' | '))
        pg2.screenshot(path='/tmp/json-restore-preview.png')
        pg2.click('dialog[open] .backup-json .import-panel .btn--primary')
        pg2.wait_for_timeout(900)
        assert pg2.locator('dialog[open] #settings-title').count() == 0
        L2 = lib(pg2)
        print('restored:', pg2.inner_text('.brand__name'), len(L2['profiles']), len(L2['profiles'][0]['records']))
        assert L2['profiles'][0]['baby']['name'] == '小芽' and len(L2['profiles'][0]['records']) == 8
        assert any(r['id'] == 's8' and r['height'] == 108.4 for r in L2['profiles'][0]['records'])
        pg2.screenshot(path='/tmp/json-restored-home.png')
        # survives reload (IndexedDB)
        pg2.reload(wait_until='networkidle'); pg2.wait_for_timeout(1200)
        assert pg2.locator('.brand__name').count() and len(lib(pg2)['profiles'][0]['records']) == 8
        print('ERRS', pg.errs, pg2.errs)
        b.close()

try:
    run()
    print('JSON OK')
except Exception:
    traceback.print_exc(); sys.exit(1)
