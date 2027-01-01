import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
AUDIT_JS="""()=>{
  const vis=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
  const name=e=>(e.getAttribute('aria-label')||e.innerText||e.getAttribute('title')||'').trim().replace(/\\s+/g,' ').slice(0,30);
  const els=[...document.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex]')].filter(vis);
  const small=[];const unnamed=[];
  for(const e of els){
    const r=e.getBoundingClientRect();
    if(e.matches('input[type=date]')) continue; // overlaid native control, visual target is the 44px pill
    if(r.height<44-0.5||r.width<44-0.5) small.push(`${e.tagName.toLowerCase()}.${(e.className||'').toString().split(' ')[0]} "${name(e)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    if(!name(e)&&!e.getAttribute('aria-labelledby')) unnamed.push(e.tagName+'.'+e.className);
    if(e.matches('input')&&!e.labels?.length&&!e.getAttribute('aria-label')) unnamed.push('input no label: '+e.id);
  }
  const hs=[...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map(h=>h.tagName+':'+h.innerText.trim().slice(0,16));
  return {small,unnamed,hs, lang:document.documentElement.lang, title:document.title};
}"""
def show(tag,pg):
    r=pg.evaluate(AUDIT_JS)
    print(f'[{tag}] lang={r["lang"]} title={r["title"]}')
    print('   headings:', r['hs'])
    print('   unnamed:', r['unnamed'] or 'none')
    print('   small targets:', r['small'] or 'none')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,headless=True)
    ctx,pg=new_page(b); seed(pg,state()); show('home',pg)
    pg.click('.dock__cta'); pg.wait_for_timeout(500); show('record sheet',pg)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    print('dialog closed:', pg.locator('dialog').count()==0)
    pg.click('.avatar-btn'); pg.wait_for_timeout(500); show('settings sheet',pg)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    pg.click('.dock__tab:has-text("记录")'); pg.wait_for_timeout(500); show('history',pg)
    # keyboard tabs on metric tablist
    pg.click('.dock__tab:has-text("成长")'); pg.wait_for_timeout(400)
    pg.locator('#tab-height').focus(); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(250)
    print('tab keyboard -> active:', pg.evaluate("document.activeElement.id"), pg.get_attribute('#tab-height','aria-selected'), pg.get_attribute('#tab-weight','aria-selected'))
    # skip link
    pg.reload(wait_until='networkidle'); pg.keyboard.press('Tab'); pg.wait_for_timeout(200)
    print('first tab focus:', pg.evaluate("document.activeElement.className+' | '+document.activeElement.innerText"))
    ctx.close(); b.close()
