import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    # 390 main geometry
    ctx,pg=new_page(b)
    rs=[dict(r) for r in RECORDS]; rs[-1]['height']=109.3; rs[-1]['weight']=17.9
    seed(pg,state(rs)); shot(pg,'fine-home-height-390.png')
    for sel in ['.standing','.ruler','.ruler__value','.chart-svg','.chart-legend','.chart-footnote','.dock']:
        print(sel, pg.eval_on_selector(sel,'(e)=>{const r=e.getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom)]}'))
    # extremes styling: very short / very tall via seeded single record
    for name,h in [('low',72.0),('high',136.0)]:
        seed(pg,state([rec(1,'2026-12-19',h,None)]))
        print(name, pg.inner_text('.standing').replace('\n',' | '))
        r=pg.evaluate("()=>{const s=document.querySelector('.stamp__number').getBoundingClientRect();const c=document.querySelector('.stamp').getBoundingClientRect();const v=document.querySelector('.ruler__value').getBoundingClientRect();const rr=document.querySelector('.ruler').getBoundingClientRect();return {numW:Math.round(s.width),stampW:Math.round(c.width),pill:[Math.round(v.left),Math.round(v.right)],ruler:[Math.round(rr.left),Math.round(rr.right)],pillText:document.querySelector('.ruler__value').textContent}}")
        print('  ', r)
        shot(pg,f'fine-extreme-{name}-390.png')
    ctx.close()
    # 320 check
    ctx,pg=new_page(b,320,700)
    rs=[dict(r) for r in RECORDS]; rs[-1]['height']=113.2
    seed(pg,state(rs))
    print('320 sw/iw', pg.evaluate("[document.documentElement.scrollWidth, innerWidth]"))
    print('320 boxes', pg.evaluate("()=>{const v=document.querySelector('.ruler__value').getBoundingClientRect();const rr=document.querySelector('.ruler').getBoundingClientRect();const c=document.querySelector('.ruler__ticks').getBoundingClientRect();const ticks=[...document.querySelectorAll('.ruler__tick')];const f=ticks[0].getBoundingClientRect(), l=ticks[ticks.length-1].getBoundingClientRect();return {pill:[Math.round(v.left),Math.round(v.right)],ruler:[Math.round(rr.left),Math.round(rr.right)],ticks:[Math.round(f.left),Math.round(l.right)],tickBoxW:Math.round(c.width),stampNum:document.querySelector('.stamp__number').textContent,stampW:Math.round(document.querySelector('.stamp__number').getBoundingClientRect().width)}}"))
    shot(pg,'fine-home-320.png')
    ctx.close(); b.close()
