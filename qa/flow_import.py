"""CSV import QA (settings -> 数据与备份 -> 从 CSV 导入).
Usage: python3 qa/flow_import.py [base]"""
import sys, os, json, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

def tmpfile(name, content, encoding='utf-8'):
    d = tempfile.mkdtemp(prefix='sprout-csv-')
    p = os.path.join(d, name)
    with open(p, 'w', encoding=encoding, newline='') as f:
        f.write(content)
    return p

def tmpbytes(name, data):
    d = tempfile.mkdtemp(prefix='sprout-csv-')
    p = os.path.join(d, name)
    with open(p, 'wb') as f:
        f.write(data)
    return p

def cur(pg):
    return pg.evaluate("(()=>{const l=JSON.parse(localStorage.getItem('sprout.growth.v2'));return l.profiles.find(p=>p.baby.id===l.activeProfileId)||l.profiles[0]})()")

def by_date(pg):
    return {r['date']: r for r in cur(pg)['records']}

def toast_text(pg):
    return pg.locator('.toast').inner_text().strip() if pg.locator('.toast').count() else ''

def open_settings(pg):
    pg.click('.avatar-btn')
    pg.wait_for_selector('dialog[open] #profile-form')
    pg.wait_for_timeout(300)

def pick(pg, path):
    pg.set_input_files('dialog[open] input[type=file]', path)
    pg.wait_for_selector('dialog[open] .import-panel', timeout=4000)
    pg.wait_for_timeout(350)

def sheet_metrics(pg):
    return pg.evaluate("""() => {
      const d = document.querySelector('dialog[open]');
      const p = d.querySelector('.import-panel');
      const r = p ? p.getBoundingClientRect() : null;
      return { vw: window.innerWidth, docSW: document.documentElement.scrollWidth, sheetSW: d.scrollWidth, sheetCW: d.clientWidth, panelL: r && r.left, panelR: r && r.right };
    }""")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)
    ctx, pg = new_page(b)
    base_state = state()
    seed(pg, base_state)
    rev0 = json.loads(pg.evaluate("localStorage.getItem('sprout.growth.v2')"))['revision']
    before = by_date(pg)
    check('A1 seeded profile has 8 records', len(before) == 8 and before['2026-12-19']['height'] == 108.4 and 'head' not in before['2026-12-19'])

    open_settings(pg)
    check('A2 settings offers 从 CSV 导入 next to 导出 CSV 备份',
          pg.locator('dialog[open] .file-btn:has-text("从 CSV 导入") input[type=file][accept*="csv"]').count() == 1 and pg.locator('dialog[open] button:has-text("导出 CSV 备份")').count() == 1)
    pg.locator('dialog[open] .export-btn:not(.json-btn)').last.scroll_into_view_if_needed()
    shot(pg, 'import-settings-390.png')

    # Mixed file: one update of an existing day, two new days, three bad rows.
    rows = [
        '日期,年龄,月龄（月）,身高（cm）,体重（kg）,头围（cm）',
        '2026-12-19,3岁,44.0,108.6,,50.4',      # line 2: merges into s8
        '2026/11/20,3岁,43.0,108.0,17.4,',      # line 3: new (slash date)
        '2026年11月21日,3岁,43.0,108.2,,',      # line 4: new (Chinese date)
        '2026-13-40,3岁,43.0,108,,',            # line 5: bad date
        '2026-11-22,3岁,43.0,abc,,',            # line 6: bad height
        '2021-01-01,0岁,0.0,50,,',              # line 7: before birth
    ]
    mixed = tmpfile('import.csv', '\ufeff' + '\r\n'.join(rows) + '\r\n')

    pick(pg, mixed)
    title = pg.locator('dialog[open] .import-panel__title').inner_text()
    desc = pg.locator('dialog[open] .import-panel__desc').inner_text()
    probs = pg.locator('dialog[open] .import-problems li').all_inner_texts()
    check('B1 review names the file and counts 3 valid rows', title == '从《import.csv》导入 3 条记录？', title)
    check('B2 review previews 新增 2 条、更新 1 天已有记录 and 3 skipped rows',
          '新增 2 条' in desc and '更新 1 天已有记录' in desc and '另有 3 行有问题' in desc, desc)
    check('B3 problems list the exact file lines with reasons',
          len(probs) == 3 and probs[0].startswith('第 5 行：') and '看不懂' in probs[0]
          and probs[1].startswith('第 6 行：') and '身高「abc」不是有效的数字' in probs[1]
          and probs[2].startswith('第 7 行：') and '早于出生日期（2022-04-19）' in probs[2], probs)
    check('B4 nothing is written before confirming',
          len(json.loads(pg.evaluate("localStorage.getItem('sprout.growth.v2')"))['profiles'][0]['records']) == 8)
    shot(pg, 'import-review-390.png')

    # Cancel leaves everything as it was.
    pg.click('dialog[open] .import-panel button:has-text("取消")')
    pg.wait_for_timeout(200)
    check('B5 cancel closes the review without touching the library', pg.locator('dialog[open] .import-panel').count() == 0 and len(by_date(pg)) == 8)

    # Pick the same file again (input value must have been reset) and confirm.
    pick(pg, mixed)
    check('B6 the same file can be picked again after cancelling', pg.locator('dialog[open] .import-panel__title').inner_text() == '从《import.csv》导入 3 条记录？')
    pg.click('dialog[open] .import-panel button:has-text("确认导入")')
    pg.wait_for_selector('dialog[open] .import-panel--done')
    pg.wait_for_timeout(350)
    done_title = pg.locator('dialog[open] .import-panel--done .import-panel__title').inner_text()
    done_desc = pg.locator('dialog[open] .import-panel--done .import-panel__desc').inner_text()
    done_probs = pg.locator('dialog[open] .import-panel--done .import-problems li').count()
    check('B7 done panel reports 新增 2 条、更新 1 天已有记录', done_title == '已从《import.csv》导入' and '新增 2 条' in done_desc and '更新 1 天已有记录' in done_desc and '另有 3 行有问题' in done_desc, (done_title, done_desc))
    check('B8 done panel keeps the skipped-row report', done_probs == 3, done_probs)
    check('B9 toast confirms the import', toast_text(pg) == '已导入 CSV：新增 2 条、更新 1 条', toast_text(pg))
    shot(pg, 'import-done-390.png')

    after = by_date(pg)
    lib1 = json.loads(pg.evaluate("localStorage.getItem('sprout.growth.v2')"))
    check('B10 library now holds 10 records and bumped revision', len(after) == 10 and lib1['revision'] == rev0 + 1, (len(after), lib1['revision']))
    m = after['2026-12-19']
    check('C1 existing day kept id/createdAt, took CSV height and head, kept weight not listed',
          m['id'] == 's8' and m['createdAt'] == '2026-12-19T08:00:00.000Z' and m['height'] == 108.6 and m['weight'] == 17.6 and m['head'] == 50.4 and m['updatedAt'] != '2026-12-19T08:00:00.000Z', m)
    n1, n2 = after.get('2026-11-20'), after.get('2026-11-21')
    check('C2 slash and Chinese dates became new records', n1 is not None and n1.get('height') == 108.0 and n1.get('weight') == 17.4 and 'head' not in n1 and n2 is not None and n2.get('height') == 108.2, (n1, n2))
    check('C3 untouched records kept their ids and timestamps', after['2026-04-19'] == before['2026-04-19'] and after['2025-10-11'] == before['2025-10-11'])

    # Dismiss the report and check the app reflects the import.
    pg.click('dialog[open] .import-panel--done button:has-text("知道了")')
    pg.wait_for_timeout(250)
    check('D1 知道了 dismisses the report', pg.locator('dialog[open] .import-panel').count() == 0)
    check('D2 record count hint under export now says 10 条', '10 条记录' in pg.locator('dialog[open] .about-block__small').first.inner_text(), pg.locator('dialog[open] .about-block__small').first.inner_text())
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(500)
    hero = pg.inner_text('.standing')
    check('D3 home hero shows the imported 108.6 cm as the latest height', '108.6' in hero, hero.replace('\n', ' | ')[:120])
    pg.click('.dock__tab:has-text("记录")')
    pg.wait_for_timeout(500)
    check('D4 history lists 10 entries', pg.locator('.entry').count() == 10, pg.locator('.entry').count())

    # GBK file saved by Excel on Windows.
    gbk_rows = '日期,身高（cm）,体重（kg）,头围（cm）\r\n2026-10-01,107.0,17.1,\r\n'
    gbk = tmpbytes('excel-gbk.csv', gbk_rows.encode('gbk'))
    open_settings(pg)
    pick(pg, gbk)
    check('E1 GBK-encoded CSV is decoded and previewed', pg.locator('dialog[open] .import-panel__title').inner_text() == '从《excel-gbk.csv》导入 1 条记录？' and pg.locator('dialog[open] .import-problems').count() == 0,
          pg.locator('dialog[open] .import-panel__title').inner_text())
    pg.click('dialog[open] .import-panel button:has-text("确认导入")')
    pg.wait_for_selector('dialog[open] .import-panel--done')
    pg.wait_for_timeout(300)
    check('E2 GBK row imported', by_date(pg).get('2026-10-01', {}).get('height') == 107.0 and by_date(pg)['2026-10-01'].get('weight') == 17.1 and len(by_date(pg)) == 11)
    pg.click('dialog[open] .import-panel--done button:has-text("知道了")')
    pg.wait_for_timeout(250)

    # Importing the very same file again changes nothing.
    rev_before = json.loads(pg.evaluate("localStorage.getItem('sprout.growth.v2')"))['revision']
    pg.wait_for_timeout(3100)  # let the previous toast clear
    pick(pg, gbk)
    desc = pg.locator('dialog[open] .import-panel__desc').inner_text()
    check('F1 identical rows are previewed as nothing to change', '完全一样' in desc, desc)
    pg.click('dialog[open] .import-panel button:has-text("确认导入")')
    pg.wait_for_selector('dialog[open] .import-panel--done')
    pg.wait_for_timeout(300)
    desc = pg.locator('dialog[open] .import-panel--done .import-panel__desc').inner_text()
    lib2 = json.loads(pg.evaluate("localStorage.getItem('sprout.growth.v2')"))
    check('F2 re-import is a no-op: 1 条不变, revision unchanged, no toast', desc.startswith('1 条不变') and lib2['revision'] == rev_before and toast_text(pg) == '', (desc, lib2['revision'], toast_text(pg)))
    pg.click('dialog[open] .import-panel--done button:has-text("知道了")')
    pg.wait_for_timeout(250)

    # Files that cannot be imported. The settings sheet is still open.
    header_only = tmpfile('header-only.csv', '日期,身高（cm）\r\n')
    pick(pg, header_only)
    check('G1 header-only file shows an empty review with no confirm button',
          pg.locator('dialog[open] .import-panel__title').inner_text() == '《header-only.csv》里没有可以导入的记录'
          and pg.locator('dialog[open] .import-panel button:has-text("确认导入")').count() == 0
          and pg.locator('dialog[open] .import-panel button:has-text("知道了")').count() == 1,
          pg.locator('dialog[open] .import-panel__title').inner_text())
    pg.click('dialog[open] .import-panel button:has-text("知道了")')
    pg.wait_for_timeout(200)

    wrong = tmpfile('wrong-header.csv', '日期,年龄\r\n2026-10-01,2岁\r\n')
    pg.set_input_files('dialog[open] input[type=file]', wrong)
    pg.wait_for_selector('dialog[open] .form-note--error')
    err = pg.locator('dialog[open] .form-note--error').inner_text()
    check('G2 file without measurement columns explains the expected header', '没有认出表头' in err and '身高' in err and pg.locator('dialog[open] .import-panel').count() == 0, err)
    shot(pg, 'import-error-390.png')

    empty = tmpfile('empty.csv', '')
    pg.set_input_files('dialog[open] input[type=file]', empty)
    pg.wait_for_timeout(350)
    err = pg.locator('dialog[open] .form-note--error').inner_text()
    check('G3 zero-byte file is rejected', '空的' in err, err)

    # 320px narrow phone: the review panel and its buttons fit.
    pg.set_viewport_size({'width': 320, 'height': 700})
    pg.wait_for_timeout(300)
    pick(pg, mixed)
    pg.locator('dialog[open] .import-panel').scroll_into_view_if_needed()
    pg.wait_for_timeout(300)
    met = sheet_metrics(pg)
    btns = pg.locator('dialog[open] .import-panel__actions .btn')
    heights = [btns.nth(i).bounding_box()['height'] for i in range(btns.count())]
    check('H1 320px: no horizontal overflow and buttons are tall enough',
          met['docSW'] <= 320 and met['panelL'] >= 0 and met['panelR'] <= 320 and all(h >= 44 for h in heights), (met, heights))
    shot(pg, 'import-review-320.png')
    pg.click('dialog[open] .import-panel button:has-text("取消")')
    pg.wait_for_timeout(250)

    check('Z1 no console errors', pg.errs == [], pg.errs)
    ctx.close(); b.close()

print('\n' + ('ALL PASS' if not FAILS else 'FAILED: ' + ', '.join(FAILS)))
sys.exit(1 if FAILS else 0)
