"""History QA: each measurement shows its signed change since the previous stage. Usage: python3 qa/flow_history.py [base]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

def blank(i, d, h=None, w=None, hc=None):
    r = {"id": f"d{i}", "date": d, "createdAt": d + "T08:00:00.000Z", "updatedAt": d + "T08:00:00.000Z"}
    if h is not None: r["height"] = h
    if w is not None: r["weight"] = w
    if hc is not None: r["head"] = hc
    return r

# oldest -> newest. Covers increase, decrease, unchanged, a skipped metric and first records.
RS = [
    blank(1, "2024-01-10", 80, 10, 46),
    blank(2, "2024-06-10", 88, 10, None),
    blank(3, "2024-12-10", 87.5, 10.6, 47.2),
    blank(4, "2025-06-10", 92.5, 11.2, 47.8),
]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    ctx, pg = new_page(b, 390, 844)
    seed(pg, state(RS))
    pg.click('.dock__tab:has-text("记录")'); pg.wait_for_timeout(500)
    check('history shows 4 entries', pg.locator('.entry').count() == 4, pg.locator('.entry').count())
    rows = pg.evaluate("""[...document.querySelectorAll('.entry')].map(e => ({
        aria: e.getAttribute('aria-label'),
        metrics: [...e.querySelectorAll('.entry__metric')].map(m => ({
            label: m.querySelector('.entry__metric-label')?.textContent,
            value: m.querySelector('.entry__metric-value')?.textContent,
            delta: m.querySelector('.entry__delta')?.textContent ?? null,
            deltaCls: m.querySelector('.entry__delta')?.className ?? null,
            missing: m.classList.contains('is-missing'),
        }))
    }))""")
    exp = [
        # newest: 2025-06-10
        [("身高", "92.5cm", "较上次 +5", "is-up"), ("体重", "11.2kg", "较上次 +0.6", "is-up"), ("头围", "47.8cm", "较上次 +0.6", "is-up")],
        # 2024-12-10: height went down, head compares with Jan (Jun had no head)
        [("身高", "87.5cm", "较上次 −0.5", "is-down"), ("体重", "10.6kg", "较上次 +0.6", "is-up"), ("头围", "47.2cm", "较上次 +1.2", "is-up")],
        # 2024-06-10: weight unchanged, head missing
        [("身高", "88cm", "较上次 +8", "is-up"), ("体重", "10kg", "较上次 ±0", "is-flat"), ("头围", "—", None, None)],
        # oldest: first records
        [("身高", "80cm", "首次记录", "is-first"), ("体重", "10kg", "首次记录", "is-first"), ("头围", "46cm", "首次记录", "is-first")],
    ]
    for i, row in enumerate(exp):
        got = rows[i]['metrics']
        ok = len(got) == 3
        for j, (label, value, delta, tone) in enumerate(row):
            g = got[j] if j < len(got) else {}
            ok = ok and g.get('label') == label and g.get('value') == value and g.get('delta') == delta
            ok = ok and (tone is None or (tone in (g.get('deltaCls') or '')))
        check(f'entry {i + 1} deltas match previous stage', ok, got)
    check('missing metric shows dash and no delta', rows[2]['metrics'][2]['missing'] and rows[2]['metrics'][2]['delta'] is None, rows[2]['metrics'][2])
    check('first row explains first measurements', all(m['delta'] == '首次记录' for m in rows[3]['metrics']), [m['delta'] for m in rows[3]['metrics']])
    check('aria-label speaks increase', '身高 92.5 cm，比上次增加 5 cm' in rows[0]['aria'] and '体重 11.2 kg，比上次增加 0.6 kg' in rows[0]['aria'], rows[0]['aria'])
    check('aria-label speaks decrease', '身高 87.5 cm，比上次减少 0.5 cm' in rows[1]['aria'], rows[1]['aria'])
    check('aria-label speaks unchanged', '体重 10 kg，与上次持平' in rows[2]['aria'], rows[2]['aria'])
    check('aria-label speaks first record', '首次记录' in rows[3]['aria'], rows[3]['aria'])
    shot(pg, 'history-delta-390.png')
    check('no console errors (390)', not pg.errs, pg.errs)
    ctx.close()

    # 320: every delta stays inside its column, nothing overflows sideways
    ctx, pg = new_page(b, 320, 688)
    seed(pg, state(RS))
    pg.click('.dock__tab:has-text("记录")'); pg.wait_for_timeout(500)
    fit = pg.evaluate("""(() => {
        const cols = [...document.querySelectorAll('.entry__metric')];
        return cols.map(c => {
            const cr = c.getBoundingClientRect();
            const d = c.querySelector('.entry__delta');
            const dr = d ? d.getBoundingClientRect() : null;
            return { right: cr.right, deltaRight: dr ? dr.right : null, overflow: dr ? dr.right - cr.right : 0 };
        });
    })()""")
    check('320: deltas fit inside their metric columns', all(x['overflow'] <= 0.6 for x in fit), [round(x['overflow'], 1) for x in fit])
    check('320: no horizontal overflow', pg.evaluate("document.documentElement.scrollWidth <= 321"), pg.evaluate("document.documentElement.scrollWidth"))
    shot(pg, 'history-delta-320.png')
    check('no console errors (320)', not pg.errs, pg.errs)
    ctx.close()

    b.close()

print('\nFAILS:', FAILS if FAILS else 'none')
