import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    for (w,h,name) in [(320,700,'320'),(360,780,'360'),(768,1024,'768'),(1280,900,'1280')]:
        ctx,pg=new_page(b,w,h)
        seed(pg,state())
        m=pg.evaluate("()=>({sw:document.documentElement.scrollWidth, iw:innerWidth, sh:document.documentElement.scrollHeight, frame:Math.round(document.querySelector('.app-frame').getBoundingClientRect().width)})")
        print(name,'home',m)
        shot(pg,f'home-filled-{name}.png')
        if name in ('320','1280'):
            # check wide verdict on 320 via head-up values: seed a record that is 中等偏上
            pg.click('.dock__tab:has-text("记录")'); pg.wait_for_timeout(400)
            m2=pg.evaluate("()=>({sw:document.documentElement.scrollWidth, iw:innerWidth})")
            print(name,'history',m2); shot(pg,f'history-{name}.png')
        ctx.close()
    # 320 with a 4-char level (中等偏上) and 3-digit number
    ctx,pg=new_page(b,320,700)
    rs=RECORDS[:-1]+[rec(8,"2026-12-19",113.2,17.6)]
    seed(pg,state(rs))
    print('320 upper hero:', pg.inner_text('.standing').replace('\n',' | ')[:110])
    box=pg.evaluate("()=>{const v=document.querySelector('.standing__verdict');return {sw:document.querySelector('.chart-card').scrollWidth, vw:Math.round(v.getBoundingClientRect().width), vh:Math.round(v.getBoundingClientRect().height), font:getComputedStyle(v).fontSize, num:Math.round(document.querySelector('.standing__number').getBoundingClientRect().height)}}")
    print('  boxes', box)
    shot(pg,'home-320-upper.png')
    print('errs', pg.errs)
    ctx.close(); b.close()
