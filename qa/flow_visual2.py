import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
import math
def pt_xy(pg, idx):
    # screen position of a measured point via the svg's viewBox math mirrored from DOM circle
    return pg.evaluate("""(i)=>{const c=document.querySelectorAll('.chart-point__dot')[i];const r=c.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}""", idx)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b)
    rs=RECORDS+[rec(9,"2026-12-28",109.0,17.9,50.6)]
    seed(pg,state(rs))
    shot(pg,'home-filled-390.png')
    pg.screenshot(path=os.path.join(SHOTS,'home-filled-390-full.png'),full_page=True)
    # tooltip on height: last point
    n=pg.locator('.chart-point__dot').count(); x,y=pt_xy(pg,n-1)
    pg.mouse.move(x,y); pg.wait_for_timeout(350)
    print('T1 tip:', pg.inner_text('.chart-tip').replace('\n',' | '))
    shot(pg,'chart-tooltip-height.png')
    # keyboard navigation
    pg.mouse.move(5,5); pg.wait_for_timeout(150)
    pg.locator('.chart-svg').focus(); pg.wait_for_timeout(250)
    print('T2 focus tip:', pg.inner_text('.chart-tip').replace('\n',' | ') if pg.locator('.chart-tip').count() else '(none)')
    pg.keyboard.press('Home'); pg.wait_for_timeout(200)
    print('  Home tip:', pg.inner_text('.chart-tip').replace('\n',' | '))
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(200)
    print('  ArrowRight tip:', pg.inner_text('.chart-tip').replace('\n',' | '))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    print('  after Esc tip count:', pg.locator('.chart-tip').count())
    # data table
    pg.locator('.chart-data summary').click(); pg.wait_for_timeout(250)
    print('T3 table rows:', pg.locator('.chart-data tbody tr').count(), '| last:', pg.locator('.chart-data tbody tr').last.inner_text().replace('\t',' / ').replace('\n',' '))
    # head out of range
    pg.click('#tab-head'); pg.wait_for_timeout(1800)
    print('H1 hero:', pg.inner_text('.standing').replace('\n',' | '))
    print('  chart note:', pg.locator('.chart-boundary-note').all_inner_texts(), '| footnote:', pg.inner_text('.chart-footnote'))
    shot(pg,'home-head-out-of-range.png')
    x,y=pt_xy(pg,pg.locator('.chart-point__dot').count()-1); pg.mouse.move(x,y); pg.wait_for_timeout(350)
    print('  tip:', pg.inner_text('.chart-tip').replace('\n',' | '))
    shot(pg,'chart-head-out-of-range-tip.png')
    print('  aria ruler:', pg.get_attribute('.ruler','aria-label'))
    print('errs', pg.errs)
    ctx.close(); b.close()
