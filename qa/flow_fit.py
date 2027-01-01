"""One-screen home QA: on phones the whole home view fits above the dock without scrolling;
only expanding the data table (or a very short screen) needs a scroll. Usage: python3 qa/flow_fit.py [base]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *

FAILS = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra != '' else ''))
    if not cond: FAILS.append(name)

def metrics(pg):
    return pg.evaluate("""(() => {
        const de = document.documentElement;
        const dock = document.querySelector('.dock').getBoundingClientRect();
        const disc = document.querySelector('.home-source').getBoundingClientRect();
        const discEl = document.querySelector('.home-source');
        const card = document.querySelector('.chart-card').getBoundingClientRect();
        const svg = document.querySelector('.chart-svg').getBoundingClientRect();
        const summary = document.querySelector('.chart-data summary').getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(discEl).lineHeight);
        return {
            sh: de.scrollHeight, ih: innerHeight, sw: de.scrollWidth, iw: innerWidth,
            dockTop: dock.top, discBottom: disc.bottom, cardBottom: card.bottom,
            discLines: Math.round(disc.height / lh), discText: discEl.innerText,
            svgW: svg.width, svgH: svg.height, summaryTop: summary.top, summaryBottom: summary.bottom,
        };
    })()""")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True)

    # typical phones: everything, including the disclaimer and the table toggle, sits above the dock
    for w, h in [(390, 844), (393, 873), (360, 800), (360, 752), (412, 915)]:
        ctx, pg = new_page(b, w, h)
        seed(pg, state([dict(r) for r in RECORDS]))
        m = metrics(pg)
        tag = f'{w}x{h}'
        check(f'{tag}: home does not scroll', m['sh'] <= m['ih'], (m['sh'], m['ih']))
        check(f'{tag}: disclaimer clears the dock', m['discBottom'] <= m['dockTop'] - 2, (round(m['discBottom'], 1), round(m['dockTop'], 1)))
        check(f'{tag}: chart and table toggle sit above the dock', m['cardBottom'] <= m['dockTop'] and m['summaryBottom'] <= m['dockTop'], (round(m['cardBottom'], 1), round(m['summaryBottom'], 1), round(m['dockTop'], 1)))
        check(f'{tag}: chart keeps a readable height', m['svgH'] >= 150, round(m['svgH'], 1))
        if (w, h) == (390, 844):
            check('home source names the official standard', 'WS/T 423—2022' in m['discText'] and '7 岁以下儿童生长标准' in m['discText'] and '国家卫生健康委员会' in m['discText'], m['discText'])
            check('home source replaces the old diagnostic disclaimer', '不是健康或发育诊断' not in m['discText'] and '咨询儿保医生' not in m['discText'], m['discText'])
        check(f'{tag}: source note stays within two lines', m['discLines'] <= 2, m['discLines'])
        check(f'{tag}: no horizontal overflow', m['sw'] <= m['iw'] + 1, (m['sw'], m['iw']))
        # every metric tab uses the same compact layout
        for tab in ('weight', 'head'):
            pg.click(f'#tab-{tab}'); pg.wait_for_timeout(420)
            mt = metrics(pg)
            check(f'{tag}: {tab} home also fits one screen', mt['sh'] <= mt['ih'] and mt['discBottom'] <= mt['dockTop'] - 2, (mt['sh'], mt['ih'], round(mt['discBottom'], 1), round(mt['dockTop'], 1)))
        pg.click('#tab-height'); pg.wait_for_timeout(420)
        # expanding the data table is the only thing that asks for a scroll
        pg.locator('.chart-data summary').click(); pg.wait_for_timeout(180)
        m_open = metrics(pg)
        check(f'{tag}: expanding the data table makes the page scroll', m_open['sh'] > m_open['ih'], (m_open['sh'], m_open['ih']))
        pg.evaluate("document.querySelector('.chart-data').open = false"); pg.wait_for_timeout(150)
        pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(80)
        check(f'{tag}: closing the table returns to one screen', pg.evaluate("document.documentElement.scrollHeight <= innerHeight"))
        if (w, h) in [(390, 844), (360, 800)]:
            shot(pg, f'fit-home-{w}x{h}.png')
        check(f'{tag}: no console errors', not pg.errs, pg.errs)
        ctx.close()

    # very short / narrow phone: content may scroll, but the dock must never trap the disclaimer
    ctx, pg = new_page(b, 320, 688)
    seed(pg, state([dict(r) for r in RECORDS]))
    m = metrics(pg)
    check('320x688: no horizontal overflow', m['sw'] <= m['iw'] + 1, (m['sw'], m['iw']))
    pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); pg.wait_for_timeout(150)
    m_bottom = metrics(pg)
    check('320x688: scrolling to the end clears the dock', m_bottom['discBottom'] <= m_bottom['dockTop'] - 2, (round(m_bottom['discBottom'], 1), round(m_bottom['dockTop'], 1)))
    shot(pg, 'fit-home-320x688.png')
    check('320x688: no console errors', not pg.errs, pg.errs)
    ctx.close()

    b.close()

print('\nFAILS:', FAILS if FAILS else 'none')
