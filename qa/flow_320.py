import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b,320,700)
    rs=RECORDS[:-1]+[rec(8,"2026-12-19",113.2,17.6)]
    seed(pg,state(rs))
    r=pg.evaluate("()=>{const e=document.querySelector('.standing__when');const r=e.getBoundingClientRect();return {h:Math.round(r.height), sw:e.scrollWidth, cw:e.clientWidth, fs:getComputedStyle(e).fontSize}}")
    print('320 caption', r)
    shot(pg,'home-filled-320.png')
    pg.click('#tab-head'); pg.wait_for_timeout(1700)
    r=pg.evaluate("()=>{const e=document.querySelector('.standing__when');return {text:e.innerText,h:Math.round(e.getBoundingClientRect().height)}}")
    print('320 caption head', r)
    ctx.close()
    # empty at 320 and 390
    for (w,h,n) in [(320,700,'320'),(390,844,'390')]:
        ctx,pg=new_page(b,w,h); seed(pg,None); shot(pg,f'home-empty-{n}.png')
        print(n,'empty card bottom', pg.eval_on_selector('.chart-card','(e)=>Math.round(e.getBoundingClientRect().bottom)'))
        ctx.close()
    b.close()
