import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b)
    rs=[dict(r) for r in RECORDS]
    rs[-1]['height']=109.3; rs[-1]['weight']=17.9
    seed(pg,state(rs))
    print('hero:', pg.inner_text('.standing').replace('\n',' | '))
    print('ruler label:', pg.get_attribute('.ruler','aria-label'))
    print('ruler value:', pg.inner_text('.ruler__value'), '| ticks:', pg.locator('.ruler__tick').all_inner_texts())
    print('end labels:', pg.evaluate("[...document.querySelectorAll('.chart-end-label')].map(t=>t.textContent+'@'+t.getAttribute('y'))"))
    shot(pg,'fine-home-height-390.png')
    for sel in ['.standial','.standing','.ruler','.ruler__value','.chart-card','.chart-footnote','.dock']:
        if pg.locator(sel).count():
            print(sel, pg.eval_on_selector(sel,'(e)=>{const r=e.getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom),Math.round(r.height)]}'))
    pg.click('#tab-weight'); pg.wait_for_timeout(1700); shot(pg,'fine-home-weight-390.png')
    print('weight hero:', pg.inner_text('.standing').replace('\n',' | ')[:330])
    # hover a point to see tooltip decimals
    n=pg.locator('.chart-point__dot').count()
    x,y=pg.evaluate("(i)=>{const r=document.querySelectorAll('.chart-point__dot')[i].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}", n-1)
    pg.mouse.move(x,y); pg.wait_for_timeout(350); shot(pg,'fine-tooltip-weight.png')
    print('tip:', pg.inner_text('.chart-tip').replace('\n',' | '))
    # open data table
    pg.mouse.move(5,5); pg.locator('.chart-data summary').click(); pg.wait_for_timeout(250)
    print('table last row:', pg.locator('.chart-data tbody tr').last.inner_text().replace('\t',' / ').replace('\n',' '))
    # head in range & out of range
    pg.click('#tab-head'); pg.wait_for_timeout(1700); shot(pg,'fine-home-head-390.png')
    print('head hero:', pg.inner_text('.standing').replace('\n',' | ')[:330])
    print('head labels:', pg.evaluate("[...document.querySelectorAll('.chart-end-label')].map(t=>t.textContent+'@'+t.getAttribute('y'))"))
    print('errs', pg.errs)
    ctx.close(); b.close()
