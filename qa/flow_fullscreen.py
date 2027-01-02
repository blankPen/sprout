"""Fullscreen chart QA: toggle button, double-click / double-tap shortcut, Esc, focus,
scroll lock, selection continuity, responsive fullscreen geometry. Usage: python3 qa/flow_fullscreen.py [base]"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5188/'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
from shots import state, RECORDS

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

def new_page(b, w=390, h=844, touch=True):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, locale='zh-CN', has_touch=touch)
    pg = ctx.new_page(); errs = []
    pg.on('console', lambda m: errs.append((m.type, m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
    pg.errs = errs
    return ctx, pg

def seed(pg, st=None):
    pg.goto(BASE, wait_until='networkidle')
    pg.evaluate("s=>{localStorage.setItem('sprout.growth.v2', JSON.stringify(s)); localStorage.setItem('sprout.onboarded.v1','1');}", st or state([dict(r) for r in RECORDS]))
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1700)

def shot(pg, name):
    pg.screenshot(path=os.path.join(SHOTS, name)); print('shot', name)

def chart_state(pg):
    return pg.evaluate("""(() => {
      const card = document.querySelector('.chart-card');
      const cr = card.getBoundingClientRect();
      const svg = document.querySelector('.chart-svg');
      const sr = svg.getBoundingClientRect();
      const g = document.querySelector('.chart-guide');
      const a = document.querySelector('.chart-point__dot--active');
      const dots = [...document.querySelectorAll('.chart-point__dot')];
      const gr = g ? g.getBoundingClientRect() : null;
      const ar = a ? a.getBoundingClientRect() : null;
      const btn = document.querySelector('.chart-card .chart-fs-btn');
      const fn = document.querySelector('.chart-footnote__full');
      const fnS = document.querySelector('.chart-footnote__short');
      return {
        full: card.classList.contains('chart-card--full'),
        role: card.getAttribute('role') || '',
        modal: card.getAttribute('aria-modal') || '',
        pos: getComputedStyle(card).position,
        z: getComputedStyle(card).zIndex,
        card: [cr.left, cr.top, cr.width, cr.height],
        svg: [sr.left, sr.top, sr.width, sr.height],
        viewBox: svg.getAttribute('viewBox'),
        guide: !!g,
        guideX: gr ? gr.left + gr.width / 2 : null,
        dotX: ar ? ar.left + ar.width / 2 : null,
        activeIdx: a ? dots.indexOf(a) : -1,
        tip: (document.querySelector('.chart-tip')?.innerText || '').replace(/\\n/g, ' / '),
        bodyOverflow: document.body.style.overflow,
        htmlOverflow: document.documentElement.style.overflow,
        scrollY: window.scrollY,
        sh: document.documentElement.scrollHeight, ih: innerHeight,
        sw: document.documentElement.scrollWidth, iw: innerWidth,
        active: document.activeElement?.className?.baseVal ?? document.activeElement?.className ?? document.activeElement?.tagName,
        btnLabel: btn?.getAttribute('aria-label') || '',
        btnText: btn?.innerText.trim() || '',
        inCard: !!(document.activeElement && card.contains(document.activeElement)),
        legend: getComputedStyle(document.querySelector('.chart-legend')).display,
        fullFn: fn ? getComputedStyle(fn).display : '',
        shortFn: fnS ? getComputedStyle(fnS).display : '',
        footnote: getComputedStyle(document.querySelector('.chart-footnote')).display,
        table: document.querySelector('.chart-data') ? getComputedStyle(document.querySelector('.chart-data')).display : 'absent',
        hasTable: !!document.querySelector('.chart-data'),
      };
    })()""")

def point_positions(pg):
    return pg.evaluate("(()=>[...document.querySelectorAll('.chart-point__dot')].map(c=>{const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}))()")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    # ---------- A. phone, touch: button, double tap, slide, Esc ----------
    ctx, pg = new_page(b, 390, 844, touch=True)
    seed(pg)
    cdp = ctx.new_cdp_session(pg)
    def touch(kind, x=None, y=None):
        tp = [] if kind == 'touchEnd' else [{'x': x, 'y': y, 'id': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': tp})
    def tap(x, y, hold=0.035):
        touch('touchStart', x, y); time.sleep(hold); touch('touchEnd')
    def tap_button():
        box = pg.evaluate("(()=>{const r=document.querySelector('.chart-card .chart-fs-btn').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
        tap(box['x'], box['y'])

    s0 = chart_state(pg)
    check('phone: inline fullscreen button has an accessible name', s0['btnLabel'] == '全屏查看图表（也可以双击图表）', s0['btnLabel'])
    check('phone: chart card starts inline (not fullscreen)', not s0['full'] and s0['pos'] != 'fixed', (s0['pos'], s0['full']))
    inline_svg = s0['svg']

    pts = point_positions(pg)
    check('phone: eight points on the height chart', len(pts) == 8, len(pts))

    # single tap selects a point and does NOT go fullscreen
    tap(pts[-1]['x'], pts[-1]['y']); pg.wait_for_timeout(520)
    s1 = chart_state(pg)
    check('phone: single tap selects the point, stays inline', s1['activeIdx'] == 7 and '108.4' in s1['tip'] and not s1['full'], (s1['activeIdx'], s1['full']))

    # double tap on the same point -> fullscreen, selection carried over
    tap(pts[-1]['x'], pts[-1]['y']); time.sleep(0.09); tap(pts[-1]['x'], pts[-1]['y'])
    pg.wait_for_timeout(650)
    s2 = chart_state(pg)
    check('phone: double tap enters fullscreen', s2['full'] and s2['pos'] == 'fixed', (s2['full'], s2['pos']))
    check('phone: fullscreen card fills the viewport', all(abs(a - b) < 0.6 for a, b in zip(s2['card'], [0, 0, 390, 844])), [round(v, 1) for v in s2['card']])
    check('phone: fullscreen is a modal dialog', s2['role'] == 'dialog' and s2['modal'] == 'true', (s2['role'], s2['modal']))
    check('phone: fullscreen chart is much larger than inline', s2['svg'][2] > inline_svg[2] and s2['svg'][3] > inline_svg[3] * 2.5, (inline_svg, [round(v) for v in s2['svg']]))
    check('phone: fullscreen viewBox matches the canvas box', abs(s2['svg'][2] / s2['svg'][3] - float(s2['viewBox'].split()[2]) / float(s2['viewBox'].split()[3])) < 0.01, s2['viewBox'])
    check('phone: page behind overlay is scroll-locked', s2['bodyOverflow'] == 'hidden' and s2['htmlOverflow'] == 'hidden', (s2['bodyOverflow'], s2['htmlOverflow']))
    check('phone: selection and tooltip carry into fullscreen', s2['activeIdx'] == 7 and '108.4' in s2['tip'] and s2['guide'] and abs(s2['guideX'] - s2['dotX']) < 1.5, (s2['activeIdx'], s2['tip']))
    check('phone: exit button shows its label and has focus', s2['btnLabel'] == '退出全屏' and s2['btnText'] == '退出全屏' and s2['active'] == 'chart-fs-btn' and s2['inCard'], (s2['btnLabel'], s2['btnText'], s2['active']))
    check('phone: fullscreen shows full footnote and legend, hides the data table', s2['legend'] == 'flex' and s2['footnote'] == 'block' and s2['fullFn'] == 'inline' and s2['shortFn'] == 'none' and s2['table'] == 'none', (s2['legend'], s2['footnote'], s2['fullFn'], s2['shortFn'], s2['table']))
    check('phone: fullscreen has no horizontal overflow', s2['sw'] <= s2['iw'] + 1, (s2['sw'], s2['iw']))
    top_el_full = pg.evaluate("(()=>{const e=document.elementFromPoint(195, 790);return !!(e && e.closest('.chart-card--full'))})()")
    check('phone: overlay covers the dock', top_el_full)
    shot(pg, 'fs-chart-390.png')

    # slide a finger along the enlarged plot
    fpts = point_positions(pg)
    touch('touchStart', fpts[-2]['x'], fpts[-2]['y']); time.sleep(0.04)
    for i in range(1, 7):
        t = i / 6
        touch('touchMove', fpts[-2]['x'] + (fpts[-4]['x'] - fpts[-2]['x']) * t, fpts[-2]['y'] + t); time.sleep(0.016)
    pg.wait_for_timeout(100)
    s3 = chart_state(pg)
    check('phone: sliding in fullscreen selects points with guide + tooltip', s3['full'] and s3['activeIdx'] == 4 and '100.4' in s3['tip'] and s3['guide'] and abs(s3['guideX'] - s3['dotX']) < 1.5, (s3['activeIdx'], s3['tip'], s3['guideX'], s3['dotX']))
    shot(pg, 'fs-chart-390-slide.png')
    touch('touchEnd'); pg.wait_for_timeout(450)

    # double tap blank area in fullscreen -> exits
    r = pg.evaluate("(()=>{const r=document.querySelector('.chart-svg').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    bx, by = r['x'] + 44, r['y'] + 52
    tap(bx, by); time.sleep(0.09); tap(bx, by); pg.wait_for_timeout(600)
    s4 = chart_state(pg)
    check('phone: double tap again exits fullscreen', not s4['full'] and s4['pos'] != 'fixed', (s4['full'], s4['pos']))
    check('phone: inline chart size is restored', all(abs(a - b) < 1.5 for a, b in zip(s4['svg'], inline_svg)), (s4['svg'], inline_svg))
    check('phone: scroll lock is released', s4['bodyOverflow'] == '' and s4['htmlOverflow'] == '', (s4['bodyOverflow'], s4['htmlOverflow']))
    check('phone: home is still one screen', s4['sh'] <= s4['ih'] and s4['scrollY'] == 0, (s4['sh'], s4['ih'], s4['scrollY']))
    check('phone: focus returns to the inline fullscreen button', s4['active'] == 'chart-fs-btn' and s4['btnLabel'] == '全屏查看图表（也可以双击图表）', (s4['active'], s4['btnLabel']))

    # button toggles; Esc exits and keeps selection
    pts = point_positions(pg)
    tap(pts[-2]['x'], pts[-2]['y']); pg.wait_for_timeout(520)
    tap_button(); pg.wait_for_timeout(600)
    s5 = chart_state(pg)
    check('phone: button enters fullscreen and keeps the selection', s5['full'] and s5['activeIdx'] == 6 and '106.9' in s5['tip'], (s5['full'], s5['activeIdx']))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
    s6 = chart_state(pg)
    check('phone: Esc exits fullscreen', not s6['full'], s6['full'])
    check('phone: Esc keeps the selected point back inline', s6['activeIdx'] == 6 and '106.9' in s6['tip'] and s6['guide'], (s6['activeIdx'], s6['tip']))
    check('phone: focus returns to the button after Esc', s6['active'] == 'chart-fs-btn' and s6['btnLabel'] == '全屏查看图表（也可以双击图表）', (s6['active'], s6['btnLabel']))

    # double tap on blank plot area enters fullscreen too
    pg.wait_for_timeout(420)
    cb = pg.evaluate("(()=>{const r=document.querySelector('.chart-svg').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    tap(cb['x'] + 18, cb['y'] + 34); time.sleep(0.09); tap(cb['x'] + 18, cb['y'] + 34); pg.wait_for_timeout(600)
    s7 = chart_state(pg)
    check('phone: double tap on blank area enters fullscreen', s7['full'], s7['full'])
    tap_button(); pg.wait_for_timeout(500)
    check('phone: exit button closes fullscreen', not chart_state(pg)['full'])
    check('phone: no console errors (touch)', not pg.errs, pg.errs)
    ctx.close()

    # ---------- B. desktop mouse: double click, scroll lock, keyboard ----------
    ctx, pg = new_page(b, 1280, 800, touch=False)
    seed(pg)
    pg.evaluate("document.querySelector('.chart-card').scrollIntoView({block:'center'})"); pg.wait_for_timeout(250)
    y0 = pg.evaluate("window.scrollY")
    s0 = chart_state(pg)
    check('desktop: inline chart is the roomy layout', not s0['full'] and s0['svg'][3] > 300, (s0['svg'],))
    pts = point_positions(pg)
    pg.mouse.click(pts[-1]['x'], pts[-1]['y']); pg.wait_for_timeout(520)
    s1 = chart_state(pg)
    check('desktop: single click selects a point, stays inline', s1['activeIdx'] == 7 and not s1['full'], (s1['activeIdx'], s1['full']))
    pts = point_positions(pg)
    pg.mouse.click(pts[-1]['x'], pts[-1]['y']); time.sleep(0.06); pg.mouse.click(pts[-1]['x'], pts[-1]['y'])
    pg.wait_for_timeout(650)
    s2 = chart_state(pg)
    check('desktop: double click enters fullscreen', s2['full'] and s2['pos'] == 'fixed', (s2['full'], s2['pos']))
    check('desktop: fullscreen fills a 1280x800 window', all(abs(a - b) < 0.6 for a, b in zip(s2['card'], [0, 0, 1280, 800])), [round(v, 1) for v in s2['card']])
    check('desktop: fullscreen chart uses the wide canvas', s2['svg'][2] > 1100 and s2['svg'][3] > 500, [round(v) for v in s2['svg']])
    check('desktop: double click keeps the selected point', s2['activeIdx'] == 7 and '108.4' in s2['tip'] and s2['guide'], (s2['activeIdx'], s2['tip']))
    check('desktop: focus moves to the exit button', s2['active'] == 'chart-fs-btn' and s2['btnLabel'] == '退出全屏', (s2['active'], s2['btnLabel']))
    # clicking another point while fullscreen
    fpts = point_positions(pg)
    pg.mouse.click(fpts[3]['x'], fpts[3]['y']); pg.wait_for_timeout(180)
    s3 = chart_state(pg)
    check('desktop: clicking a point in fullscreen moves guide + tooltip', s3['activeIdx'] == 3 and '97.6' in s3['tip'] and s3['guide'] and abs(s3['guideX'] - s3['dotX']) < 1.5, (s3['activeIdx'], s3['tip']))
    shot(pg, 'fs-chart-desktop.png')
    # scroll locked behind overlay even when the page is tall
    pg.mouse.wheel(0, 500); pg.wait_for_timeout(220)
    check('desktop: wheel does not scroll the page behind the overlay', pg.evaluate("window.scrollY") == y0, (pg.evaluate("window.scrollY"), y0))
    # keyboard tab cycles inside the overlay, arrows still work, Esc exits
    pg.evaluate("document.querySelector('.chart-card .chart-fs-btn').focus()"); pg.wait_for_timeout(100)
    pg.keyboard.press('Tab'); pg.wait_for_timeout(100)
    k1 = chart_state(pg)
    check('desktop: Tab moves from exit button to the chart', k1['active'] != 'chart-fs-btn' and k1['inCard'], k1['active'])
    pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(120)
    k2 = chart_state(pg)
    check('desktop: arrow keys still move selection in fullscreen', k2['activeIdx'] == 2 and k2['guide'] and abs(k2['guideX'] - k2['dotX']) < 1.5, (k2['activeIdx'], k2['guideX'], k2['dotX']))
    pg.keyboard.press('Tab'); pg.wait_for_timeout(100)
    k3 = chart_state(pg)
    check('desktop: Tab loops back to the exit button', k3['active'] == 'chart-fs-btn' and k3['inCard'], k3['active'])
    pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
    s4 = chart_state(pg)
    check('desktop: Esc closes fullscreen and unlocks scrolling', not s4['full'] and s4['bodyOverflow'] == '' and s4['htmlOverflow'] == '', (s4['full'], s4['bodyOverflow']))
    check('desktop: page scroll position is unchanged after closing', abs(s4['scrollY'] - y0) < 1, (s4['scrollY'], y0))
    # double click blank -> on, double click again -> off
    cb = pg.evaluate("(()=>{const r=document.querySelector('.chart-svg').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()")
    pg.mouse.dblclick(cb['x'] + cb['w'] * 0.9, cb['y'] + 22); pg.wait_for_timeout(600)
    check('desktop: double click on blank area enters fullscreen', chart_state(pg)['full'])
    pg.mouse.dblclick(640, 430); pg.wait_for_timeout(600)
    check('desktop: double click again exits fullscreen', not chart_state(pg)['full'])
    check('desktop: no console errors (mouse)', not pg.errs, pg.errs)
    ctx.close()

    # ---------- C. landscape phone: short fullscreen keeps the plot readable ----------
    ctx, pg = new_page(b, 844, 390, touch=True)
    seed(pg, state([dict(r) for r in RECORDS]))
    pg.evaluate("document.querySelector('.chart-card').scrollIntoView({block:'center'})"); pg.wait_for_timeout(250)
    pg.click('.chart-card .chart-fs-btn'); pg.wait_for_timeout(650)
    sl = chart_state(pg)
    check('landscape: fullscreen fills the 844x390 viewport', sl['full'] and all(abs(a - b) < 0.6 for a, b in zip(sl['card'], [0, 0, 844, 390])), [round(v, 1) for v in sl['card']])
    check('landscape: plot keeps a usable height', sl['svg'][3] >= 240, [round(v) for v in sl['svg']])
    check('landscape: legend and footnote step aside on short screens', sl['legend'] == 'none' and sl['footnote'] == 'none', (sl['legend'], sl['footnote']))
    y_before = sl['scrollY']
    pg.mouse.wheel(0, 300); pg.wait_for_timeout(200)
    check('landscape: page stays put behind the overlay', pg.evaluate("window.scrollY") == y_before, (pg.evaluate("window.scrollY"), y_before))
    shot(pg, 'fs-chart-landscape.png')
    pg.click('.chart-card .chart-fs-btn'); pg.wait_for_timeout(450)
    check('landscape: exit button returns to the page', not chart_state(pg)['full'])
    check('landscape: no console errors', not pg.errs, pg.errs)
    ctx.close()

    # ---------- D. empty chart can still go fullscreen ----------
    ctx, pg = new_page(b, 390, 844, touch=True)
    seed(pg, state([]))
    check('empty: no points yet', pg.locator('.chart-point__dot').count() == 0)
    pg.click('.chart-card .chart-fs-btn'); pg.wait_for_timeout(600)
    se = chart_state(pg)
    check('empty: fullscreen shows the reference preview large', se['full'] and se['svg'][3] > 500 and se['table'] == 'absent', ([round(v) for v in se['svg']], se['table']))
    shot(pg, 'fs-chart-empty-390.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(450)
    check('empty: Esc exits', not chart_state(pg)['full'])
    check('empty: no console errors', not pg.errs, pg.errs)
    ctx.close()

    b.close()

print('\nFAILS:', FAILS if FAILS else 'none')
