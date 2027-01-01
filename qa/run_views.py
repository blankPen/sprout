import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b)
    seed(pg,None); shot(pg,'home-empty-390.png')
    print('empty chart note:', pg.locator('.chart-boundary-note').count(), 'card bottom', pg.eval_on_selector('.chart-card','(e)=>Math.round(e.getBoundingClientRect().bottom)'))
    seed(pg,state()); shot(pg,'home-filled-390.png')
    pg.screenshot(path=os.path.join(SHOTS,'home-filled-390-full.png'),full_page=True)
    # weight tab
    pg.click('#tab-weight'); pg.wait_for_timeout(1700); shot(pg,'home-weight-390.png')
    print('weight hero:', pg.inner_text('.standing').replace('\n',' | ')[:200])
    # head tab: all head points <=36m => no boundary note, no out-of-range
    pg.click('#tab-head'); pg.wait_for_timeout(1700); shot(pg,'home-head-390.png')
    print('head hero:', pg.inner_text('.standing').replace('\n',' | ')[:200], '| note', pg.locator('.chart-boundary-note').count())
    print('errs', pg.errs)
    b.close()
