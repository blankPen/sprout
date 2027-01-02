"""Interaction QA: swipe between metrics, sheet gestures, Enter flow, motion. Usage: python3 qa/flow_interact.py [base]"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5188/'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
TODAY = '2027-01-01'

def rec(i, d, h=None, w=None, hc=None):
    r = {"id": f"s{i}", "date": d, "createdAt": d + "T08:00:00.000Z", "updatedAt": d + "T08:00:00.000Z"}
    if h is not None: r["height"] = h
    if w is not None: r["weight"] = w
    if hc is not None: r["head"] = hc
    return r

RECORDS = [
    rec(1, "2023-04-20", 78.5, 10.2, 46.6), rec(2, "2023-10-15", 83.0, 11.1, 47.3),
    rec(3, "2024-04-19", 91.0, 12.4, 48.0), rec(4, "2024-10-12", 97.6, 13.6, 48.8),
    rec(5, "2025-04-18", 100.4, 14.8, 49.4), rec(6, "2025-10-11", 104.8, 16.1, None),
    rec(7, "2026-04-19", 106.9, 17.0, None), rec(8, "2026-12-19", 108.4, 17.6, None),
]
STATE = {"schemaVersion": 2, "activeProfileId": "sprout", "updatedAt": "2026-12-19T08:00:00.000Z", "revision": 0,
         "profiles": [{"schemaVersion": 2, "baby": {"id": "sprout", "name": "小芽", "gender": "girls", "birthDate": "2022-04-19"},
                       "records": list(reversed(RECORDS))}]}

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

def new_page(b, w=390, h=844, touch=True, reduced=False):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=2, locale='zh-CN', has_touch=touch)
    if reduced: kw['reduced_motion'] = 'reduce'
    ctx = b.new_context(**kw)
    pg = ctx.new_page(); errs = []
    pg.on('console', lambda m: errs.append((m.type, m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
    pg.errs = errs
    return ctx, pg

def seed(pg, st=STATE):
    pg.goto(BASE, wait_until='networkidle')
    pg.evaluate("s=>localStorage.setItem('sprout.growth.v2', JSON.stringify(s))", st)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1700)

def active_metric(pg):
    return pg.evaluate("document.querySelector('.metric-tab.is-active')?.id")

def standing_pt(pg, fx=0.5, fy=0.55):
    """A point inside the standing hero, clear of the chart and the dock."""
    box = pg.evaluate("(()=>{const r=document.querySelector('.standing').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    return box['x'] + box['w'] * fx, box['y'] + box['h'] * fy

def swipe(cdp, x0, y0, x1, y1, steps=8, step_ms=16, hold=False):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0, 'id': 1}]})
    for i in range(1, steps + 1):
        t = i / steps
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * t, 'y': y0 + (y1 - y0) * t, 'id': 1}]})
        time.sleep(step_ms / 1000)
    if hold: return
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

def shot(pg, name):
    pg.screenshot(path=os.path.join(SHOTS, name)); print('shot', name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    # ---------- A. swipe between metrics ----------
    ctx, pg = new_page(b)
    seed(pg)
    cdp = ctx.new_cdp_session(pg)
    check('initial metric is height', active_metric(pg) == 'tab-height')
    ind = pg.evaluate("(()=>{const r=document.querySelector('.metric-tabs__indicator').getBoundingClientRect();const t=document.querySelector('#tab-height').getBoundingClientRect();return {il:r.left,iw:r.width,tl:t.left,tw:t.width}})()")
    check('indicator sits under active tab', abs(ind['il'] - (ind['tl'] + 4)) < 1.5 and ind['iw'] < ind['tw'], ind)
    shot(pg, 'ix-home-390.png')

    # drag left and pause mid-gesture to inspect follow-the-finger transform
    box = pg.evaluate("(()=>{const r=document.querySelector('.standing').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    sx, sy = box['x'] + box['w'] * 0.72, box['y'] + box['h'] * 0.55
    swipe(cdp, sx, sy, sx - 55, sy + 2, steps=5, hold=True)
    mid = pg.evaluate("(()=>{const p=document.querySelector('.metric-pane');return {tf:p.style.transform, op:p.style.opacity, cls:p.className}})()")
    check('pane follows finger while dragging', 'translate3d(-' in mid['tf'] and 'is-swiping' in mid['cls'], mid)
    shot(pg, 'ix-swipe-drag-390.png')
    # finish the gesture
    for i in range(1, 5):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': sx - 55 - i * 22, 'y': sy + 2, 'id': 1}]}); time.sleep(0.016)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.wait_for_timeout(120)
    anim = pg.evaluate("getComputedStyle(document.querySelector('.metric-pane')).animationName")
    check('left swipe switches to weight', active_metric(pg) == 'tab-weight', active_metric(pg))
    check('incoming pane slides in from the right', anim == 'paneInNext', anim)
    pg.wait_for_timeout(450)
    ind2 = pg.evaluate("(()=>{const r=document.querySelector('.metric-tabs__indicator').getBoundingClientRect();const t=document.querySelector('#tab-weight').getBoundingClientRect();return {il:r.left,tl:t.left}})()")
    check('indicator slid to weight', abs(ind2['il'] - (ind2['tl'] + 4)) < 1.5, ind2)
    shot(pg, 'ix-weight-after-swipe-390.png')

    # right swipe returns to height
    rx, ry = standing_pt(pg, 0.3, 0.55)
    swipe(cdp, rx, ry, rx + 190, ry + 3, steps=7, step_ms=16)
    pg.wait_for_timeout(120)
    anim_r = pg.evaluate("getComputedStyle(document.querySelector('.metric-pane')).animationName")
    check('right swipe returns to height', active_metric(pg) == 'tab-height', active_metric(pg))
    check('incoming pane slides in from the left', anim_r == 'paneInPrev', anim_r)
    pg.wait_for_timeout(450)

    # quick short flick (distance < 44 but fast)
    qx, qy = standing_pt(pg, 0.62, 0.55)
    swipe(cdp, qx, qy, qx - 40, qy + 1, steps=4, step_ms=8)
    pg.wait_for_timeout(500)
    check('quick flick switches metric', active_metric(pg) == 'tab-weight', active_metric(pg))

    # slow short drag springs back
    dx0, dy0 = standing_pt(pg, 0.58, 0.55)
    swipe(cdp, dx0, dy0, dx0 - 32, dy0, steps=8, step_ms=45)
    pg.wait_for_timeout(500)
    check('short slow drag springs back', active_metric(pg) == 'tab-weight', active_metric(pg))
    rebound = pg.evaluate("(()=>{const p=document.querySelector('.metric-pane');return {tf:p.style.transform,cls:p.className}})()")
    check('spring-back clears inline transform', rebound['tf'] == '' and 'is-swiping' not in rebound['cls'], rebound)

    # go to last (head) and keep swiping left -> damped, stays on head
    pg.click('#tab-head'); pg.wait_for_timeout(500)
    check('tab click selects head', active_metric(pg) == 'tab-head')
    ex0, ey0 = standing_pt(pg, 0.8, 0.55)
    swipe(cdp, ex0, ey0, ex0 - 170, ey0 + 2, steps=5, hold=True)
    edge = pg.evaluate("document.querySelector('.metric-pane').style.transform")
    pg.wait_for_timeout(60)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.wait_for_timeout(500)
    check('edge swipe is damped and does not wrap', active_metric(pg) == 'tab-head' and edge.startswith('translate3d(-') , edge)

    # vertical scroll gesture does not switch metric (open the data table so the
    # one-screen home becomes scrollable for the length of this check)
    pg.evaluate("document.querySelector('.chart-data').open = true"); pg.wait_for_timeout(120)
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(100)
    vx, vy = standing_pt(pg, 0.5, 0.75)
    swipe(cdp, vx, vy, vx + 12, vy - 150, steps=6, step_ms=16)
    pg.wait_for_timeout(450)
    check('vertical gesture keeps metric', active_metric(pg) == 'tab-head')
    check('vertical gesture scrolled the page', pg.evaluate("window.scrollY") > 20, pg.evaluate("window.scrollY"))
    pg.evaluate("document.querySelector('.chart-data').open = false")
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(150)

    # chart: tap or slide along the plot to pick a point; a vertical guide marks
    # the selection, no border appears, and gestures on the chart stay on the chart
    pg.click('#tab-height'); pg.wait_for_timeout(550)
    cb = pg.evaluate("(()=>{const r=document.querySelector('.chart-svg').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    pts = pg.evaluate("(()=>[...document.querySelectorAll('.chart-point__dot')].map(c=>{const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}))()")
    check('height chart shows all 8 points', len(pts) == 8, len(pts))

    def chart_state(pg):
        return pg.evaluate("""(()=>{
          const g = document.querySelector('.chart-guide');
          const a = document.querySelector('.chart-point__dot--active');
          const svg = document.querySelector('.chart-svg');
          const cs = getComputedStyle(svg);
          const dots = [...document.querySelectorAll('.chart-point__dot')];
          const gr = g ? g.getBoundingClientRect() : null;
          const ar = a ? a.getBoundingClientRect() : null;
          return {
            guide: !!g,
            guideX: gr ? gr.left + gr.width / 2 : null,
            halos: document.querySelectorAll('.chart-point__halo').length,
            activeCount: dots.filter(d => d.classList.contains('chart-point__dot--active')).length,
            activeIdx: a ? dots.indexOf(a) : -1,
            dotX: ar ? ar.left + ar.width / 2 : null,
            outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth,
            ringCls: svg.classList.contains('is-kbd-focus'),
            tip: document.querySelector('.chart-tip')?.innerText || '',
          };
        })()""")

    def touch(kind, x=None, y=None):
        tp = [] if kind == 'touchEnd' else [{'x': x, 'y': y, 'id': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': tp})

    # slide a finger from the 2nd-last point towards older measurements without lifting
    touch('touchStart', pts[-2]['x'], pts[-2]['y']); time.sleep(0.04)
    s0 = chart_state(pg)
    check('touch press alone does not flash a tooltip', not s0['tip'] and not s0['guide'], s0['tip'])
    for i in range(1, 7):
        t = i / 6
        touch('touchMove', pts[-2]['x'] + (pts[-4]['x'] - pts[-2]['x']) * t, pts[-2]['y'] + 1 * t); time.sleep(0.016)
    pg.wait_for_timeout(90)
    s1 = chart_state(pg)
    check('finger slide selects the point under the finger', s1['activeIdx'] == 4 and '100.4' in s1['tip'], (s1['activeIdx'], s1['tip'].replace('\n', ' / ')))
    check('vertical guide marks the selected point', s1['guide'] and abs(s1['guideX'] - s1['dotX']) < 1.5, (s1['guideX'], s1['dotX']))
    check('only one point is selected and it grows without a ring', s1['activeCount'] == 1 and s1['halos'] == 0, s1)
    check('selected point shows no outline on touch', s1['outlineStyle'] == 'none' and not s1['ringCls'], (s1['outlineStyle'], s1['outlineWidth'], s1['ringCls']))
    check('sliding on chart keeps the metric', active_metric(pg) == 'tab-height', active_metric(pg))
    shot(pg, 'ix-chart-scrub-390.png')
    # keep sliding to an earlier point: tooltip and guide follow live
    for i in range(1, 7):
        t = i / 6
        touch('touchMove', pts[-4]['x'] + (pts[1]['x'] - pts[-4]['x']) * t, pts[-2]['y']); time.sleep(0.016)
    pg.wait_for_timeout(90)
    s2 = chart_state(pg)
    check('tooltip follows the finger to another point', s2['activeIdx'] == 1 and '83' in s2['tip'], (s2['activeIdx'], s2['tip'].replace('\n', ' / ')))
    check('guide moves with the new selection', s2['guide'] and abs(s2['guideX'] - s2['dotX']) < 1.5, (s2['guideX'], s2['dotX']))
    touch('touchEnd'); pg.wait_for_timeout(160)
    s3 = chart_state(pg)
    check('selection stays after lifting the finger', s3['activeIdx'] == 1 and '83' in s3['tip'], s3['activeIdx'])

    # sliding that starts on blank plot picks points too
    blank_x, blank_y = cb['x'] + cb['w'] * 0.86, cb['y'] + 18
    touch('touchStart', blank_x, blank_y); time.sleep(0.04)
    for i in range(1, 6):
        t = i / 5
        touch('touchMove', blank_x + (pts[-2]['x'] - blank_x) * t, blank_y + (pts[-2]['y'] - blank_y) * t); time.sleep(0.016)
    pg.wait_for_timeout(90)
    s4 = chart_state(pg)
    check('slide starting on blank plot selects nearest point by age', s4['activeIdx'] == 6 and '106.9' in s4['tip'], (s4['activeIdx'], s4['tip'].replace('\n', ' / ')))
    touch('touchEnd'); pg.wait_for_timeout(120)

    # tapping a measured point still opens its tooltip, without any border
    touch('touchStart', pts[-1]['x'], pts[-1]['y']); time.sleep(0.05)
    touch('touchEnd'); pg.wait_for_timeout(160)
    s5 = chart_state(pg)
    check('tap on point opens tooltip', '108.4' in s5['tip'], s5['tip'].replace('\n', ' / '))
    check('tap on point puts guide on it', s5['activeIdx'] == 7 and s5['guide'] and abs(s5['guideX'] - s5['dotX']) < 1.5, (s5['activeIdx'], s5['guideX'], s5['dotX']))
    check('tap on point draws no frame', s5['outlineStyle'] == 'none' and not s5['ringCls'] and s5['halos'] == 0, (s5['outlineStyle'], s5['ringCls']))
    check('tap did not switch metric', active_metric(pg) == 'tab-height')
    shot(pg, 'ix-chart-tap-390.png')
    # tap empty area dismisses
    touch('touchStart', cb['x'] + 20, cb['y'] + 30); time.sleep(0.04)
    touch('touchEnd'); pg.wait_for_timeout(160)
    s6 = chart_state(pg)
    check('tap on blank clears tooltip and guide', not s6['tip'] and not s6['guide'] and s6['activeIdx'] == -1, s6)

    # vertical drag starting on a point scrolls the page and does not flash a tooltip
    # (expand the table first so the home view has somewhere to scroll)
    pg.evaluate("document.querySelector('.chart-data').open = true"); pg.wait_for_timeout(120)
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(120)
    touch('touchStart', pts[-1]['x'], pts[-1]['y']); time.sleep(0.04)
    for i in range(1, 7):
        touch('touchMove', pts[-1]['x'] + 1, pts[-1]['y'] - i * 16); time.sleep(0.016)
    pg.wait_for_timeout(80)
    mid_v = chart_state(pg)
    touch('touchEnd'); pg.wait_for_timeout(260)
    check('vertical drag on chart does not flash a tooltip', not mid_v['tip'] and mid_v['activeIdx'] == -1, (mid_v['tip'], mid_v['activeIdx']))
    check('vertical drag on chart scrolls the page instead', pg.evaluate("window.scrollY") > 10, pg.evaluate("window.scrollY"))
    check('vertical drag on chart keeps metric', active_metric(pg) == 'tab-height')
    pg.evaluate("document.querySelector('.chart-data').open = false")
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(150)

    # keyboard focus still shows a ring + last point, arrows move selection and guide
    pg.wait_for_timeout(560)
    pg.focus('#tab-height'); pg.keyboard.press('Tab'); pg.wait_for_timeout(120)
    check('Tab reaches the chart fullscreen button first', pg.evaluate("document.activeElement?.classList.contains('chart-fs-btn')"), pg.evaluate("document.activeElement?.className"))
    check('fullscreen button has an accessible name', pg.locator('.chart-card .chart-fs-btn').get_attribute('aria-label') == '全屏查看图表（也可以双击图表）', pg.locator('.chart-card .chart-fs-btn').get_attribute('aria-label'))
    pg.keyboard.press('Tab'); pg.wait_for_timeout(160)
    check('Tab reaches the chart', pg.evaluate("document.activeElement?.classList.contains('chart-svg')"), pg.evaluate("document.activeElement?.className"))
    k0 = chart_state(pg)
    check('keyboard focus shows focus ring', k0['ringCls'] and k0['outlineStyle'] == 'solid' and k0['outlineWidth'] == '2px', (k0['ringCls'], k0['outlineStyle'], k0['outlineWidth']))
    check('keyboard focus selects the latest point', k0['activeIdx'] == 7 and '108.4' in k0['tip'], (k0['activeIdx'], k0['tip'].replace('\n', ' / ')))
    pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(120)
    k1 = chart_state(pg)
    check('arrow key moves selection and guide', k1['activeIdx'] == 6 and k1['guide'] and abs(k1['guideX'] - k1['dotX']) < 1.5, (k1['activeIdx'], k1['guideX'], k1['dotX']))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(120)
    k2 = chart_state(pg)
    check('Esc clears keyboard selection', not k2['tip'] and not k2['guide'], k2['tip'])
    pg.evaluate("document.querySelector('.chart-svg').blur()"); pg.wait_for_timeout(80)

    # data table opens with the newest measurement on top
    pg.evaluate("document.querySelector('.chart-data').open = true"); pg.wait_for_timeout(140)
    rows = pg.evaluate("[...document.querySelectorAll('.chart-data tbody tr')].map(tr => tr.querySelector('.chart-data__date')?.textContent ?? tr.cells[0].textContent)")
    check('data table lists measurements newest first', len(rows) == 8 and rows == sorted(rows, reverse=True) and rows[0] == '2026-12-19' and rows[-1] == '2023-04-20', rows)
    cap = pg.evaluate("document.querySelector('.chart-data caption')?.textContent || ''")
    check('data table caption says reverse chronological', '按时间倒序' in cap, cap)
    shot(pg, 'ix-chart-table-390.png')
    pg.evaluate("document.querySelector('.chart-data').open = false"); pg.wait_for_timeout(80)

    # keyboard tabs
    pg.focus('#tab-height'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(450)
    kb = pg.evaluate("({active:document.querySelector('.metric-tab.is-active')?.id, focus:document.activeElement?.id})")
    check('keyboard ArrowRight moves tab + focus', kb['active'] == 'tab-weight' and kb['focus'] == 'tab-weight', kb)
    check('mouse/pointer errors clean (A)', not pg.errs, pg.errs)
    ctx.close()

    # ---------- B. record sheet ----------
    ctx, pg = new_page(b)
    seed(pg)
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    check('record sheet opens', pg.evaluate("document.querySelector('dialog.sheet.sheet--record')?.open === true"))
    check('close button has accessible name', pg.locator('.sheet__close').get_attribute('aria-label') == '关掉记录面板')
    check('handle sits above title, close button fixed in panel', pg.evaluate("(()=>{const g=document.querySelector('.sheet__grab-zone').getBoundingClientRect();const t=document.querySelector('.sheet__title').getBoundingClientRect();const c=document.querySelector('.sheet__close').getBoundingClientRect();const p=document.querySelector('.sheet__panel').getBoundingClientRect();return g.bottom<=t.top+2 && c.top>=p.top && c.right<=p.right})()"))
    check('height input auto-focused', pg.evaluate("document.activeElement?.id") == 'measure-height')
    shot(pg, 'ix-sheet-open-390.png')

    # Enter walks down the form, last Enter submits
    pg.keyboard.type('109.2'); pg.keyboard.press('Enter'); pg.wait_for_timeout(60)
    check('Enter moves height -> weight', pg.evaluate("document.activeElement?.id") == 'measure-weight', pg.evaluate("document.activeElement?.id"))
    pg.keyboard.type('17.9'); pg.keyboard.press('Enter'); pg.wait_for_timeout(60)
    check('Enter moves weight -> head', pg.evaluate("document.activeElement?.id") == 'measure-head', pg.evaluate("document.activeElement?.id"))
    shot(pg, 'ix-sheet-filled-390.png')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(120)
    toast_txt = pg.evaluate("document.querySelector('.toast')?.innerText || ''")
    check('Enter on last field saves and closes', pg.evaluate("!document.querySelector('dialog.sheet')") and '109.2' in toast_txt and '17.9' in toast_txt, toast_txt.replace('\n', ' '))
    shot(pg, 'ix-toast-390.png')
    pg.wait_for_function("document.querySelector('.toast')?.classList.contains('is-leaving')", timeout=6000)
    leaving = pg.evaluate("(()=>{const t=document.querySelector('.toast');return t?{cls:t.className,anim:getComputedStyle(t).animationName}:null})()")
    check('toast plays exit animation before removal', leaving is not None and 'is-leaving' in leaving['cls'] and leaving['anim'] == 'toastOut', leaving)
    pg.wait_for_timeout(400)
    check('toast removed after exit', pg.evaluate("!document.querySelector('.toast')"))

    # close button exit animation
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    pg.click('.sheet__close'); pg.wait_for_timeout(60)
    mid_close = pg.evaluate("(()=>{const d=document.querySelector('dialog.sheet');if(!d)return null;const p=d.querySelector('.sheet__panel');return {cls:d.className,anim:getComputedStyle(p).animationName,bd:getComputedStyle(d,'::backdrop').animationName}})()")
    check('close button plays slide-down + backdrop fade', mid_close is not None and 'is-closing' in mid_close['cls'] and mid_close['anim'] == 'sheetOut' and mid_close['bd'] == 'backdropOut', mid_close)
    shot(pg, 'ix-sheet-closing-390.png')
    pg.wait_for_timeout(320)
    check('sheet removed after exit', pg.evaluate("!document.querySelector('dialog.sheet')"))

    # Esc + backdrop
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(60)
    esc_mid = pg.evaluate("document.querySelector('dialog.sheet')?.classList.contains('is-closing')")
    pg.wait_for_timeout(320)
    check('Esc animates out then closes', esc_mid is True and pg.evaluate("!document.querySelector('dialog.sheet')"), esc_mid)
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    pg.mouse.click(195, 80); pg.wait_for_timeout(60)
    bd_mid = pg.evaluate("document.querySelector('dialog.sheet')?.classList.contains('is-closing')")
    pg.wait_for_timeout(320)
    check('backdrop click animates out then closes', bd_mid is True and pg.evaluate("!document.querySelector('dialog.sheet')"), bd_mid)

    # drag handle: small pull snaps back
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    gz = pg.evaluate("(()=>{const r=document.querySelector('.sheet__grab-zone').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    gx, gy = gz['x'] + gz['w'] / 2, gz['y'] + gz['h'] / 2
    pg.mouse.move(gx, gy); pg.mouse.down()
    for i in range(1, 7):
        pg.mouse.move(gx + (i % 2), gy + i * 5); pg.wait_for_timeout(22)
    midg = pg.evaluate("(()=>{const p=document.querySelector('.sheet__panel');const d=document.querySelector('dialog.sheet');return {tf:p.style.transform,cls:p.className,drag:d.style.getPropertyValue('--drag')}})()")
    check('panel follows downward drag, backdrop dims', 'translate3d(0px, 30px' in midg['tf'] and 'is-dragging' in midg['cls'] and float(midg['drag']) > 0, midg)
    shot(pg, 'ix-sheet-dragging-390.png')
    pg.wait_for_timeout(160); pg.mouse.up(); pg.wait_for_timeout(80)
    snap = pg.evaluate("(()=>{const p=document.querySelector('.sheet__panel');const d=document.querySelector('dialog.sheet');return {tf:p.style.transform,cls:p.className,drag:d?.style.getPropertyValue('--drag'),open:!!d}})()")
    check('small pull snaps back and stays open', snap['open'] and snap['tf'] == '' and 'is-dragging' not in snap['cls'] and snap['drag'] == '0', snap)
    pg.wait_for_timeout(420)
    # upward drag resists
    pg.mouse.move(gx, gy); pg.mouse.down(); pg.mouse.move(gx, gy - 60, steps=5)
    up = pg.evaluate("document.querySelector('.sheet__panel').style.transform")
    pg.mouse.up(); pg.wait_for_timeout(400)
    check('upward pull is resisted', up.startswith('translate3d(0px, -') and pg.evaluate("!!document.querySelector('dialog.sheet')"), up)

    # drag past threshold closes
    pg.mouse.move(gx, gy); pg.mouse.down()
    for i in range(1, 11):
        pg.mouse.move(gx, gy + i * 14); pg.wait_for_timeout(12)
    pg.mouse.up(); pg.wait_for_timeout(70)
    committed = pg.evaluate("(()=>{const p=document.querySelector('.sheet__panel');if(!p)return null;return {tf:p.style.transform,tr:p.style.transition,open:p.closest('dialog').open}})()")
    check('long pull commits to slide off-screen', committed is not None and committed['open'] and 'translate3d(0px,' in committed['tf'] and '0.24s' in committed['tr'], committed)
    pg.wait_for_timeout(300)
    check('sheet gone after drag close', pg.evaluate("!document.querySelector('dialog.sheet')"))

    # Enter no longer saves from weight field when height empty? (sanity validation) skipped; settings sheet
    pg.click('.avatar-btn'); pg.wait_for_timeout(460)
    check('settings sheet opens', pg.evaluate("!!document.querySelector('dialog.sheet--settings')"))
    check('settings close label', pg.locator('.sheet__close').get_attribute('aria-label') == '关掉档案与设置')
    shot(pg, 'ix-settings-open-390.png')
    pg.click('.sheet__close'); pg.wait_for_timeout(320)
    check('settings closes with animation', pg.evaluate("!document.querySelector('dialog.sheet--settings')"))
    check('pointer errors clean (B)', not pg.errs, pg.errs)
    ctx.close()

    # ---------- C. reduced motion ----------
    ctx, pg = new_page(b, reduced=True)
    seed(pg)
    pg.click('.dock__cta'); pg.wait_for_timeout(60)
    check('sheet opens under reduced motion', pg.evaluate("!!document.querySelector('dialog.sheet')"))
    pg.wait_for_timeout(100)
    pg.click('.sheet__close'); pg.wait_for_timeout(30)
    check('reduced motion: close is immediate', pg.evaluate("!document.querySelector('dialog.sheet')"))
    pg.click('.dock__cta'); pg.wait_for_timeout(120)
    gz = pg.evaluate("(()=>{const r=document.querySelector('.sheet__grab-zone').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    pg.mouse.move(gz['x'] + 80, gz['y'] + 10); pg.mouse.down(); pg.mouse.move(gz['x'] + 80, gz['y'] + 140, steps=6); pg.mouse.up(); pg.wait_for_timeout(40)
    check('reduced motion: drag close is immediate', pg.evaluate("!document.querySelector('dialog.sheet')"))
    check('errors clean (C)', not pg.errs, pg.errs)
    ctx.close()

    # ---------- D. 320 layout sanity ----------
    ctx, pg = new_page(b, 320, 688)
    seed(pg)
    check('320: no horizontal overflow', pg.evaluate("document.documentElement.scrollWidth <= 321"))
    shot(pg, 'ix-home-320.png')
    pg.click('.dock__cta'); pg.wait_for_timeout(460)
    check('320: sheet fits viewport', pg.evaluate("(()=>{const r=document.querySelector('.sheet__panel').getBoundingClientRect();return r.left>=0 && r.right<=320 && r.bottom<=688.5})()"))
    shot(pg, 'ix-sheet-320.png')
    ctx.close()

    b.close()

print('\nFAILS:', FAILS if FAILS else 'none')
