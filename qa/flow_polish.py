"""Polish pass QA: settings sheet cleanup, undo delete, metric dates, record hints,
compact data table, head axis cap, full-width secondary button, desktop two-column home.
Usage: python3 qa/flow_polish.py [base]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    ctx, pg = new_page(b, 390, 844)
    seed(pg, state())
    tabs = pg.inner_text('.metric-tabs')
    check('metric tabs show each metric\'s last measurement date', '12月19日' in pg.inner_text('#tab-height') and '12月19日' in pg.inner_text('#tab-weight') and '4月18日' in pg.inner_text('#tab-head'), tabs.replace('\n', ' | '))

    pg.click('#tab-head'); pg.wait_for_timeout(600)
    check('head chart axis ends at 3 years', '出生至 3 岁' in pg.inner_text('.chart-subtitle'), pg.inner_text('.chart-subtitle'))
    shot(pg, 'polish-head-3y-390.png')

    pg.click('#tab-height'); pg.wait_for_timeout(500)
    pg.locator('.chart-data summary').click(); pg.wait_for_timeout(300)
    sw = pg.evaluate("(() => { const el = document.querySelector('.chart-data__scroll'); return { sw: el.scrollWidth, cw: el.clientWidth }; })()")
    check('data table fits 390 without sideways scroll', sw['sw'] <= sw['cw'] + 1, sw)
    rows = pg.evaluate("[...document.querySelectorAll('.chart-data tbody tr')].slice(0, 2).map(tr => tr.innerText.replace(/\\n/g, ' '))")
    check('data table row keeps date, age, value and position', '2026-12-19' in rows[0] and '4岁8个月' in rows[0] and '108.4' in rows[0] and '中等 · 49.9%' in rows[0], rows)
    check('position text is the short percentile form', all('约第' not in r and '百分位' not in r for r in rows), rows)
    shot(pg, 'polish-table-390.png')
    pg.locator('.chart-data summary').click(); pg.wait_for_timeout(200)

    pg.locator('.dock__cta').click(); pg.wait_for_timeout(700)
    check('empty record placeholders read 未填', pg.get_attribute('#measure-height', 'placeholder') == '未填' and pg.get_attribute('#measure-weight', 'placeholder') == '未填', pg.get_attribute('#measure-height', 'placeholder'))
    fields = pg.inner_text('dialog[open] .measure-fields')
    check('record sheet shows the last measurement per metric', '上次 108.4 cm' in fields and '2026年12月19日' in fields and '上次 17.6 kg' in fields and '上次 49.4 cm' in fields, fields.replace('\n', ' | '))
    check('date chip shows a change hint', '更改' in pg.inner_text('.date-field__control'), pg.inner_text('.date-field__control'))
    shot(pg, 'polish-record-sheet-390.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)

    # delete -> undo
    pg.locator('.dock__tab').nth(1).click(); pg.wait_for_timeout(500)
    pg.locator('.entry').first.click(); pg.wait_for_timeout(500)
    pg.locator('.btn-text-danger').click(); pg.wait_for_timeout(250)
    pg.locator('.delete-confirm .btn--danger').click(); pg.wait_for_timeout(400)
    count = lambda: len(pg.evaluate("JSON.parse(localStorage.getItem('sprout.growth.v2')).profiles[0].records"))
    check('delete removes the record and offers an undo action', count() == 7 and pg.locator('.toast__action:has-text("撤销")').count() == 1, count())
    shot(pg, 'polish-undo-toast-390.png')
    pg.locator('.toast__action').click(); pg.wait_for_timeout(500)
    recs = pg.evaluate("JSON.parse(localStorage.getItem('sprout.growth.v2')).profiles[0].records")
    check('undo restores the deleted record', len(recs) == 8 and any(r['id'] == 's8' and r.get('height') == 108.4 and r['date'] == '2026-12-19' for r in recs), [(r['id'], r['date']) for r in recs])
    check('undo toast tells the user the record is back', pg.locator('.toast:has-text("已恢复")').count() == 1, pg.inner_text('.toast') if pg.locator('.toast').count() else '')

    # settings sheet
    pg.wait_for_timeout(400)
    pg.locator('.avatar-btn').click(); pg.wait_for_timeout(600)
    check('settings sheet is titled 档案与设置', pg.inner_text('#settings-title').strip() == '档案与设置', pg.inner_text('#settings-title'))
    check('save bar is hidden until something changes', pg.locator('dialog[open] .sheet__foot').count() == 0)
    bg = pg.evaluate("getComputedStyle(document.querySelector('dialog[open] .sheet__close')).backgroundColor")
    check('settings close button has an opaque disc', bg not in ('rgba(0, 0, 0, 0)', 'transparent'), bg)
    bk = pg.evaluate("""(() => { const kids = [...document.querySelectorAll('dialog[open] .backup-json__actions > *')]; const rs = kids.map(el => el.getBoundingClientRect()); return { n: rs.length, a: { x: rs[0].left, y: rs[0].top, w: rs[0].width, h: rs[0].height, right: rs[0].right }, b: { x: rs[1].left, y: rs[1].top, w: rs[1].width, h: rs[1].height, right: rs[1].right }, scrollW: kids.map(el => el.scrollWidth), clientW: kids.map(el => el.clientWidth), text: kids.map(el => el.innerText.trim()), sheet: document.querySelector('dialog[open] .backup-json').getBoundingClientRect().width }; })()""")
    check('JSON backup buttons share one row at equal width', bk['n'] == 2 and abs(bk['a']['y'] - bk['b']['y']) < 1 and bk['b']['x'] >= bk['a']['right'] and abs(bk['a']['w'] - bk['b']['w']) <= 1 and abs(bk['a']['h'] - bk['b']['h']) <= 1 and all(sw <= cw + 1 for sw, cw in zip(bk['scrollW'], bk['clientW'])), bk)
    check('export button label drops the old suffix', bk['text'][0] == '导出 JSON 备份' and '全部档案' not in ','.join(bk['text']), bk['text'])
    is_open = pg.evaluate("document.querySelector('dialog[open] details.about-block--fold')?.open")
    check('about-standard notes are collapsed by default', is_open is False, is_open)
    pg.evaluate("() => { const el = document.querySelector('dialog[open] .sheet__scroll'); el.scrollTop = el.scrollHeight; }"); pg.wait_for_timeout(300)
    shot(pg, 'polish-settings-bottom-390.png')
    pg.locator('dialog[open] summary.about-block__summary').click(); pg.wait_for_timeout(300)
    check('about-standard notes expand on tap', pg.evaluate("document.querySelector('dialog[open] details.about-block--fold')?.open") is True and 'WS/T 423—2022' in pg.inner_text('dialog[open] details.about-block--fold'))
    pg.locator('.sex-option:has-text("男宝宝")').click(); pg.wait_for_timeout(300)
    check('save bar appears once the profile is edited', pg.locator('dialog[open] .sheet__foot button:has-text("保存档案")').count() == 1)
    shot(pg, 'polish-settings-dirty-390.png')
    pg.locator('.sheet__close').click(); pg.wait_for_timeout(300)

    pg.locator('.brand').click(); pg.wait_for_timeout(500)
    pd = pg.evaluate("""(() => { const kids = [...document.querySelectorAll('.profile-actions > *')]; const rs = kids.map(el => el.getBoundingClientRect()); return { n: rs.length, a: { x: rs[0].left, y: rs[0].top, w: rs[0].width, h: rs[0].height }, b: { x: rs[1].left, y: rs[1].top, w: rs[1].width, h: rs[1].height }, text: kids.map(el => el.innerText.trim()) }; })()""")
    check('profile actions share one row at equal size', pd['n'] == 2 and abs(pd['a']['y'] - pd['b']['y']) < 1 and pd['b']['x'] >= pd['a']['x'] + pd['a']['w'] and abs(pd['a']['w'] - pd['b']['w']) <= 1 and abs(pd['a']['h'] - pd['b']['h']) <= 1 and pd['a']['h'] >= 44, pd)
    shot(pg, 'polish-profiles-390.png')
    ctx.close()

    # desktop layout
    ctx, pg = new_page(b, 1280, 860)
    seed(pg, state())
    geo = pg.evaluate("""(() => {
        const s = document.querySelector('.standing').getBoundingClientRect();
        const c = document.querySelector('.chart-card').getBoundingClientRect();
        const d = document.querySelector('.dock').getBoundingClientRect();
        const f = document.querySelector('.app-frame').getBoundingClientRect();
        const ind = document.querySelector('.metric-tabs__indicator').getBoundingClientRect();
        return { fw: f.width, sr: s.right, cl: c.left, cb: c.bottom, dt: d.top, iw: ind.width, sw: document.documentElement.scrollWidth, vw: innerWidth };
    })()""")
    check('desktop home uses two columns', geo['fw'] >= 900 and geo['cl'] > geo['sr'] + 20, geo)
    check('desktop chart clears the dock', geo['cb'] <= geo['dt'] + 1, geo)
    check('desktop active-tab indicator stays short', geo['iw'] <= 80, geo['iw'])
    check('desktop has no horizontal overflow', geo['sw'] <= geo['vw'] + 1, geo)
    shot(pg, 'polish-desktop-home.png')
    ctx.close()

    # welcome skip is quiet
    ctx, pg = new_page(b, 390, 844)
    pg.goto(BASE, wait_until='networkidle'); pg.wait_for_timeout(1000)
    ws = pg.evaluate("(() => { const el = document.querySelector('.welcome__skip'); const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { bg: cs.backgroundColor, h: r.height }; })()")
    check('welcome skip is a quiet text button with a 44px target', ws['h'] >= 44 and ws['bg'] in ('rgba(0, 0, 0, 0)', 'transparent'), ws)
    shot(pg, 'polish-welcome-390.png')
    check('no console errors on welcome', not pg.errs, pg.errs)
    ctx.close()

    b.close()

print('\nFAILS:', FAILS if FAILS else 'none')
print('POLISH OK' if not FAILS else 'POLISH FAILED')
