"""Soft-keyboard QA for bottom sheets.

Headless Chrome has no on-screen keyboard, so the two platform behaviours are
simulated:

  * iOS Safari / older Android WebViews: the layout viewport keeps its height,
    the visual viewport shrinks and covers the sheet from the bottom. We stub
    window.visualViewport and shrink its height while a field is focused.
  * Chrome Android with interactive-widget=resizes-content: the layout
    viewport itself shrinks (simulated with page.set_viewport_size).

Each case checks that the sheet sits above the keyboard, the focused field is
scrolled into the visible part of the sheet, the submit button is reachable,
and closing the keyboard restores the sheet to the bottom of the screen.

    python3 qa/flow_keyboard.py http://127.0.0.1:4188/
    QA_PROXY=http://127.0.0.1:7890 python3 qa/flow_keyboard.py https://sprout.529629354.workers.dev/
"""
import sys, os, time
import shots
from shots import state, new_page, RECORDS
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188/'
shots.BASE = BASE
PROXY = os.environ.get('QA_PROXY') or None
SHOTS = shots.SHOTS
FAILS = []
PASSES = []

STUB = """() => {
  const fake = new EventTarget();
  let height = window.innerHeight;
  let offsetTop = 0;
  Object.defineProperties(fake, {
    height: { get: () => height },
    width: { get: () => window.innerWidth },
    offsetTop: { get: () => offsetTop },
    offsetLeft: { get: () => 0 },
    pageTop: { get: () => offsetTop },
    pageLeft: { get: () => 0 },
    scale: { get: () => 1 },
  });
  fake.addEventListener('resize', () => {});
  window.__vv = {
    set(h, t) {
      height = h;
      offsetTop = t || 0;
      fake.dispatchEvent(new Event('resize'));
    },
  };
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
}"""

def check(name, ok, detail=''):
    if ok:
        PASSES.append(name)
        print(f'PASS {name} {detail}'.rstrip(), flush=True)
    else:
        FAILS.append((name, detail))
        print(f'FAIL {name} {detail}', flush=True)

def geometry(pg, field_selector):
    return pg.evaluate(
        """(sel) => {
          const d = document.querySelector('dialog[open]');
          if (!d) return null;
          const p = d.querySelector('.sheet__panel');
          const s = d.querySelector('.sheet__scroll');
          const foot = d.querySelector('.sheet__foot');
          const el = document.querySelector(sel);
          const r = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height) }; };
          const cs = getComputedStyle(d);
          return {
            vh: window.innerHeight,
            vv: window.visualViewport ? Math.round(window.visualViewport.height) : null,
            kbVar: cs.getPropertyValue('--sheet-kb').trim(),
            vvVar: cs.getPropertyValue('--vvh').trim(),
            keyboardClass: d.classList.contains('is-keyboard'),
            dialog: r(d), panel: r(p), scroll: r(s), foot: r(foot), field: r(el),
            active: document.activeElement && document.activeElement.id,
          };
        }""",
        field_selector,
    )

def wait_for(fn, timeout=4.0, label=''):
    t = time.time()
    last = None
    while time.time() - t < timeout:
        try:
            last = fn()
            if last:
                return last
        except Exception as e:  # noqa: BLE001
            last = repr(e)
        time.sleep(0.08)
    raise AssertionError(f'timeout: {label}; last={last!r}')

def assert_above_keyboard(prefix, g, keyboard_top, footer_needed=True):
    """Sheet + focused field must live inside [0, keyboard_top]."""
    check(f'{prefix}: sheet lifted above keyboard', g['dialog']['bottom'] <= keyboard_top + 1,
          f"dialog.bottom={g['dialog']['bottom']} keyboard_top={keyboard_top}")
    check(f'{prefix}: panel starts on screen', g['panel']['top'] >= -1, f"panel.top={g['panel']['top']}")
    check(f'{prefix}: panel height fits visible area', g['panel']['bottom'] <= keyboard_top + 1,
          f"panel.bottom={g['panel']['bottom']} keyboard_top={keyboard_top}")
    f = g['field']
    s = g['scroll']
    check(f'{prefix}: focused field above keyboard', f is not None and f['bottom'] <= keyboard_top + 1 and f['top'] >= 0,
          f"field={f}")
    check(f'{prefix}: focused field inside scroll area', f is not None and s is not None and f['top'] >= s['top'] - 1 and f['bottom'] <= s['bottom'] + 1,
          f"field={f} scroll={s}")
    if footer_needed:
        foot = g['foot']
        check(f'{prefix}: footer button visible above keyboard', foot is not None and foot['top'] >= 0 and foot['bottom'] <= keyboard_top + 1,
              f"foot={foot}")

def run_ios_record(b):
    print('\n== A. record sheet, iOS-style keyboard covers bottom ==', flush=True)
    ctx, pg = new_page(b, 390, 844)
    shots.seed(pg, state())
    pg.evaluate(STUB)
    pg.click('.dock__cta')
    pg.wait_for_selector('dialog[open] #record-sheet-title')
    pg.wait_for_timeout(500)
    g0 = geometry(pg, '#measure-head')
    check('record: sheet rests on screen bottom before keyboard', g0['dialog']['bottom'] == 844, f"bottom={g0['dialog']['bottom']}")
    pg.focus('#measure-head')
    pg.evaluate("() => window.__vv.set(508)")
    pg.wait_for_timeout(500)
    g = geometry(pg, '#measure-head')
    check('record: active field is the last measure input', g['active'] == 'measure-head', f"active={g['active']}")
    assert_above_keyboard('record', g, 508)
    check('record: sheet flagged is-keyboard', g['keyboardClass'] and g['kbVar'] == '336px', f"kb={g['kbVar']} vvh={g['vvVar']}")
    shots.shot(pg, 'keyboard-record-ios-390.png')
    # typing still works and keeps the field visible
    pg.keyboard.type('50.1')
    pg.wait_for_timeout(200)
    check('record: typing reaches the focused field', pg.input_value('#measure-head') == '50.1', pg.input_value('#measure-head'))
    # keyboard closes -> sheet back on the bottom edge, vars reset
    pg.evaluate("() => window.__vv.set(844)")
    pg.wait_for_timeout(400)
    g2 = geometry(pg, '#measure-head')
    check('record: keyboard close restores bottom', g2['dialog']['bottom'] == 844 and g2['kbVar'] == '0px' and not g2['keyboardClass'],
          f"bottom={g2['dialog']['bottom']} kb={g2['kbVar']} class={g2['keyboardClass']}")
    errs = [e for e in pg.errs if 'favicon' not in str(e[1])]
    check('record: no page errors', not errs, str(errs[:2]))
    ctx.close()

def run_ios_join(b):
    print('\n== B. join family sheet, iOS-style keyboard ==', flush=True)
    ctx, pg = new_page(b, 390, 844)
    shots.seed(pg, state())
    pg.evaluate(STUB)
    pg.click('.avatar-btn')
    pg.wait_for_selector('dialog[open] #settings-title')
    pg.locator('dialog[open] .cloud-entry').scroll_into_view_if_needed()
    pg.click('dialog[open] .cloud-entry')
    pg.wait_for_selector('dialog[open] #sync-title')
    pg.wait_for_timeout(350)
    pg.locator('dialog[open] button:has-text("用配对码加入")').click()
    pg.wait_for_selector('dialog[open] #sync-join-title')
    pg.wait_for_timeout(450)
    pg.focus('#sync-join-code')
    pg.evaluate("() => window.__vv.set(520)")
    pg.wait_for_timeout(500)
    g = geometry(pg, '#sync-join-code')
    assert_above_keyboard('join', g, 520)
    check('join: sheet flagged is-keyboard', g['keyboardClass'] and g['kbVar'] == '324px', f"kb={g['kbVar']} vvh={g['vvVar']}")
    shots.shot(pg, 'keyboard-join-ios-390.png')
    pg.keyboard.type('123456')
    pg.wait_for_timeout(150)
    check('join: 6-digit code accepted while keyboard up', pg.input_value('#sync-join-code') == '123456', pg.input_value('#sync-join-code'))
    # second field (lower) also stays visible when focused with keyboard open
    pg.focus('#sync-join-device')
    pg.wait_for_timeout(500)
    g2 = geometry(pg, '#sync-join-device')
    assert_above_keyboard('join-device', g2, 520)
    pg.evaluate("() => window.__vv.set(844)")
    pg.wait_for_timeout(350)
    g3 = geometry(pg, '#sync-join-device')
    check('join: keyboard close restores bottom', g3['dialog']['bottom'] == 844 and g3['kbVar'] == '0px', f"bottom={g3['dialog']['bottom']} kb={g3['kbVar']}")
    errs = [e for e in pg.errs if 'favicon' not in str(e[1])]
    check('join: no page errors', not errs, str(errs[:2]))
    ctx.close()

def run_ios_offsets(b):
    print('\n== C. iOS visual viewport panned by offsetTop ==', flush=True)
    ctx, pg = new_page(b, 390, 844)
    shots.seed(pg, state())
    pg.evaluate(STUB)
    pg.click('.dock__cta')
    pg.wait_for_selector('dialog[open] #record-sheet-title')
    pg.wait_for_timeout(450)
    pg.focus('#measure-weight')
    # keyboard 300px tall, visual viewport scrolled 44px into the layout viewport
    pg.evaluate("() => window.__vv.set(500, 44)")
    pg.wait_for_timeout(500)
    g = geometry(pg, '#measure-weight')
    # visible band in layout coords is [44, 544]; dialog bottom must be at 544
    check('offset: sheet bottom sits at visible-band bottom', g['dialog']['bottom'] == 544, f"bottom={g['dialog']['bottom']} kb={g['kbVar']}")
    check('offset: covered height accounts for offsetTop', g['kbVar'] == '300px', f"kb={g['kbVar']}")
    assert_above_keyboard('offset', g, 544)
    errs = [e for e in pg.errs if 'favicon' not in str(e[1])]
    check('offset: no page errors', not errs, str(errs[:2]))
    ctx.close()

def run_resized_content(b):
    print('\n== D. Chrome Android resizes-content (layout viewport shrinks) ==', flush=True)
    ctx, pg = new_page(b, 390, 844)
    shots.seed(pg, state())
    pg.click('.dock__cta')
    pg.wait_for_selector('dialog[open] #record-sheet-title')
    pg.wait_for_timeout(500)
    pg.focus('#measure-head')
    pg.set_viewport_size({'width': 390, 'height': 508})
    pg.wait_for_timeout(600)
    g = geometry(pg, '#measure-head')
    check('resized: layout viewport shrank', g['vh'] == 508, f"vh={g['vh']}")
    check('resized: covered height is zero (layout already shrunk)', g['kbVar'] == '0px' and not g['keyboardClass'], f"kb={g['kbVar']} class={g['keyboardClass']}")
    assert_above_keyboard('resized', g, 508)
    shots.shot(pg, 'keyboard-record-resized-390.png')
    # focus another lower field after the shrink, still visible without extra lift
    pg.focus('#measure-weight')
    pg.wait_for_timeout(450)
    g2 = geometry(pg, '#measure-weight')
    assert_above_keyboard('resized-weight', g2, 508)
    pg.set_viewport_size({'width': 390, 'height': 844})
    pg.wait_for_timeout(500)
    g3 = geometry(pg, '#measure-weight')
    check('resized: viewport restore puts sheet back at bottom', g3['dialog']['bottom'] == 844, f"bottom={g3['dialog']['bottom']}")
    errs = [e for e in pg.errs if 'favicon' not in str(e[1])]
    check('resized: no page errors', not errs, str(errs[:2]))
    ctx.close()

with sync_playwright() as p:
    launch = {'executable_path': shots.CHROME, 'headless': True}
    if PROXY:
        launch['proxy'] = {'server': PROXY}
    b = p.chromium.launch(**launch)
    try:
        run_ios_record(b)
        run_ios_join(b)
        run_ios_offsets(b)
        run_resized_content(b)
    finally:
        b.close()

print(f'\n{len(PASSES)} PASS, {len(FAILS)} FAIL')
if FAILS:
    for n, d in FAILS:
        print('  FAIL', n, d)
    sys.exit(1)
print('KEYBOARD OK')
