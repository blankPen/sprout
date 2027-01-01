import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
def info(pg, tag):
    print(tag, '| subtitle:', pg.inner_text('.chart-subtitle'), '| xticks:', pg.evaluate("[...document.querySelectorAll('.chart-svg text.chart-axis-label')].filter(t=>t.getAttribute('text-anchor')==='middle').map(t=>t.textContent)"), '| note:', pg.evaluate("[...document.querySelectorAll('.chart-boundary-note')].map(t=>t.textContent)"), '| endLabels:', pg.evaluate("[...document.querySelectorAll('.chart-end-label')].map(t=>t.textContent)"))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b)
    seed(pg,None); info(pg,'EMPTY'); shot(pg,'range-empty-390.png')
    rs=[dict(r) for r in RECORDS]; rs[-1]['height']=109.3; rs[-1]['weight']=17.9
    seed(pg,state(rs)); info(pg,'HEIGHT 4y8m'); shot(pg,'range-height-390.png')
    pg.click('#tab-weight'); pg.wait_for_timeout(1700); info(pg,'WEIGHT 4y8m'); shot(pg,'range-weight-390.png')
    pg.click('#tab-head'); pg.wait_for_timeout(1700); info(pg,'HEAD 2y11m'); shot(pg,'range-head-390.png')
    # out-of-range head at 4y8m
    rs2=[dict(r) for r in RECORDS]+[rec(9,'2026-12-28',109.0,17.9,50.6)]
    seed(pg,state(rs2)); pg.click('#tab-head'); pg.wait_for_timeout(1700); info(pg,'HEAD 4y8m out-of-range'); shot(pg,'range-head-ooo-390.png')
    # early baby: records only up to 8 months
    rs3=[rec(1,'2022-08-19',69.0,8.2,42.8), rec(2,'2022-12-19',72.5,9.0,43.8)]
    seed(pg,state(rs3)); info(pg,'HEIGHT up to 8m'); shot(pg,'range-early-390.png')
    print('errs', pg.errs)
    ctx.close()
    # 320 width with 6岁 axis
    ctx,pg=new_page(b,320,700)
    rs=[dict(r) for r in RECORDS]; rs[-1]['height']=109.3; rs[-1]['weight']=17.9
    seed(pg,state(rs)); info(pg,'320 HEIGHT'); print('320 sw/iw', pg.evaluate("[document.documentElement.scrollWidth, innerWidth]"))
    shot(pg,'range-height-320.png')
    ctx.close(); b.close()
