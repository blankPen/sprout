"""First-run welcome + PWA permissions QA.

Runs against a full-stack URL (wrangler dev or the deployed Worker), because the
last step creates and dissolves a real family to exercise the clipboard fallback
inside the modal recovery sheet. Set QA_PROXY=http://127.0.0.1:7890 when the
deployed host needs a proxy.

Usage: python3 qa/flow_welcome.py <base_url>
"""
import sys, os, re, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shots import *
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8787/'
PROXY = os.environ.get('QA_PROXY')
REPO = 'https://github.com/blankPen/sprout'
OK = True


def check(name, cond, extra=''):
    global OK
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''))
    if not cond:
        OK = False


def wait(fn, timeout=10, step=0.15):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            last = fn()
            if last:
                return last
        except Exception as e:  # navigation / detached nodes while polling
            last = e
        time.sleep(step)
    return last if last is True else None


def launch(p):
    kw = {'executable_path': CHROME, 'headless': True}
    if PROXY:
        kw['proxy'] = {'server': PROXY}
    return p.chromium.launch(**kw)


def new_fresh(b, w=390, h=844):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, locale='zh-CN', accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append((m.type, m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
    pg.errs = errs
    return ctx, pg


def dissolve(pg):
    """Enter the app if needed and dissolve the test family through the UI."""
    try:
        if pg.locator('.welcome').count():
            primary = pg.locator('.welcome__foot .btn--primary')
            if primary.count():
                primary.click()
            else:
                pg.click('.welcome__skip')
            pg.wait_for_timeout(700)
        for _ in range(3):
            if pg.locator('dialog[open] .sheet__close').count():
                pg.click('dialog[open] .sheet__close')
                pg.wait_for_timeout(500)
        pg.click('.sync-btn')
        pg.wait_for_selector('#sync-title', timeout=6000)
        pg.locator('dialog[open] .sync-danger__link--delete').scroll_into_view_if_needed()
        pg.click('dialog[open] .sync-danger__link--delete')
        pg.click('dialog[open] .sync-confirm__actions .btn--danger')
        return bool(wait(lambda: pg.locator('dialog[open]').count() == 0, timeout=15))
    except Exception as e:
        print('cleanup attempt failed:', str(e).splitlines()[0])
        return False


def main():
    with sync_playwright() as p:
        b = launch(p)
        ctx, pg = new_fresh(b)
        made_family = False
        try:
            pg.goto(BASE, wait_until='networkidle')
            pg.wait_for_timeout(900)

            # ---------- 1. first-run welcome ----------
            check('W1 fresh visitor sees the welcome page', pg.locator('.welcome').count() == 1)
            check('W2 title uses the new name', pg.title() == '小芽日记 · 宝宝的成长记录', pg.title())
            check('W3 brand line reads 小芽日记', pg.inner_text('.welcome__brand-name').strip() == '小芽日记')
            star = pg.locator('.welcome__star')
            check('W4 GitHub star link points at the repo',
                  star.get_attribute('href') == REPO and star.get_attribute('target') == '_blank'
                  and 'noopener' in (star.get_attribute('rel') or '') and 'Star' in star.inner_text(),
                  f"{star.get_attribute('href')} | {star.inner_text().strip()}")
            check('W5 three guide steps are listed',
                  pg.locator('.welcome-steps .wcard').count() == 3
                  and pg.locator('.wcard__title').all_inner_texts()[0].strip() == '创建宝宝档案')
            dims = pg.evaluate("() => [document.documentElement.scrollWidth, innerWidth, document.documentElement.scrollHeight, innerHeight]")
            check('W6 welcome has no horizontal overflow at 390', dims[0] <= dims[1], dims)
            check('W7 welcome fits one 390x844 screen', dims[2] <= dims[3] + 2, f'scrollHeight {dims[2]} vs {dims[3]}')
            shot(pg, 'welcome-390.png')

            # narrow phone
            ctx320, pg320 = new_fresh(b, 320, 568)
            pg320.goto(BASE, wait_until='networkidle')
            pg320.wait_for_timeout(800)
            d320 = pg320.evaluate("() => [document.documentElement.scrollWidth, innerWidth, innerHeight]")
            check('W8 welcome has no horizontal overflow at 320', d320[0] <= d320[1], d320)
            star_box = pg320.locator('.welcome__star').bounding_box()
            brand_box = pg320.locator('.welcome__brand').bounding_box()
            check('W9 brand and Star pill do not collide at 320',
                  star_box and brand_box and brand_box['x'] + brand_box['width'] <= star_box['x'] + 1,
                  f"{brand_box} | {star_box}")
            shot(pg320, 'welcome-320.png', full=True)
            ctx320.close()

            # ---------- 2. family shortcuts open the right sheet ----------
            pg.click('.wcard__btn:has-text("创建家庭")')
            pg.wait_for_selector('#sync-create-title')
            check('W10 创建家庭 opens the create step directly', pg.inner_text('#sync-create-title').strip() == '创建家庭')
            pg.click('dialog[open] .sheet__foot button:has-text("返回")')
            pg.wait_for_timeout(250)
            check('W11 back from create lands on the family intro', pg.locator('#sync-title').count() == 1)
            pg.click('dialog[open] .sheet__close')
            pg.wait_for_timeout(450)

            pg.click('.wcard__btn:has-text("加入家庭")')
            pg.wait_for_selector('#sync-join-title')
            check('W12 加入家庭 opens the join step directly', pg.inner_text('#sync-join-title').strip() == '加入家庭')
            pg.click('dialog[open] .sheet__foot button:has-text("返回")')
            pg.wait_for_timeout(250)
            check('W13 back from join lands on the family intro', pg.locator('#sync-title').count() == 1)
            pg.click('dialog[open] .sheet__close')
            pg.wait_for_timeout(450)
            check('W14 closing the sheet keeps the welcome page', pg.locator('.welcome').count() == 1)

            # ---------- 3. install step: no prompt yet -> manual hints, then a prompt arrives ----------
            check('W15 without an install prompt the step shows manual hints', pg.locator('.wcard__hints li').count() == 2)
            pg.evaluate("""() => {
              const ev = new Event('beforeinstallprompt');
              window.__prompted = 0;
              ev.prompt = async () => { window.__prompted += 1; };
              ev.userChoice = Promise.resolve({ outcome: 'accepted' });
              window.dispatchEvent(ev);
            }""")
            pg.wait_for_timeout(200)
            btn = pg.locator('.wcard__btn--wide:has-text("安装到桌面")')
            check('W16 beforeinstallprompt turns into an install button', btn.count() == 1)
            btn.click()
            pg.wait_for_timeout(300)
            check('W17 tapping install calls prompt() and marks the step done',
                  pg.evaluate('() => window.__prompted') == 1 and pg.locator('.wcard.is-done .wcard__badge:has-text("已安装")').count() == 1)

            # ---------- 4. profile creation ----------
            pg.click('button:has-text("填写宝宝档案")')
            pg.wait_for_selector('#welcome-profile-title')
            pg.click('button[type=submit][form=welcome-profile-form]')
            pg.wait_for_timeout(200)
            check('W18 empty name is rejected inline', '小名' in pg.inner_text('#welcome-profile-form .form-note--error'))
            pg.fill('#welcome-baby-name', '小满')
            pg.click('.sex-option:has-text("男宝宝")')
            pg.fill('#welcome-baby-birth', '2025-03-10')
            pg.click('button[type=submit][form=welcome-profile-form]')
            prev = wait(lambda: pg.locator('dialog[open]').count() == 0, timeout=4)
            check('W19 saving the profile closes the sheet', bool(prev))
            pg.wait_for_timeout(300)
            done_txt = pg.locator('.wcard.is-done').first.inner_text()
            check('W20 step 1 shows the created profile', '小满' in done_txt and '男宝宝' in done_txt, done_txt.replace('\n', ' | '))
            check('W21 footer switches to 开始记录', pg.locator('.welcome__foot .btn--primary:has-text("开始记录")').count() == 1)
            shot(pg, 'welcome-profile-done-390.png')

            # ---------- 5. family step from the welcome page + clipboard fallback inside the modal ----------
            pg.click('.wcard__btn:has-text("创建家庭")')
            pg.wait_for_selector('#sync-create-title')
            pg.fill('#sync-family-name', '小芽测试家')
            pg.fill('#sync-create-device', '测试设备')
            pg.click('button[type=submit][form=sync-create-form]')
            got = wait(lambda: pg.locator('#sync-recovery-title').count() == 1, timeout=15)
            if not got:
                err = pg.inner_text('dialog[open] .form-note--error') if pg.locator('dialog[open] .form-note--error').count() else '(no error text)'
                check('W22 creating a family shows the recovery code', False, err)
                raise SystemExit(1)
            made_family = True
            wait(lambda: len(pg.inner_text('.sync-code code').strip()) > 10 and '正在生成' not in pg.inner_text('.sync-code code'), timeout=6)
            code_text = pg.inner_text('.sync-code code').strip()
            check('W22 recovery code is shown', bool(re.match(r'^[A-Za-z0-9_-][A-Za-z0-9 _-]{15,}$', code_text)), code_text)

            # clipboard API rejects -> fallback textarea must live inside the inert-safe dialog
            pg.evaluate("""() => {
              Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) }, configurable: true });
              window.__copyProbe = null;
              document.execCommand = function (cmd) {
                const ae = document.activeElement;
                window.__copyProbe = {
                  cmd,
                  inDialog: !!(ae && ae.closest && ae.closest('dialog[open]')),
                  tag: ae ? ae.tagName : null,
                  value: ae && typeof ae.value === 'string' ? ae.value : null,
                };
                return cmd === 'copy';
              };
            }""")
            copy_btn = 'dialog[open] button.btn--outline.btn--block'
            pg.click(copy_btn)
            pg.wait_for_timeout(350)
            probe = pg.evaluate('() => window.__copyProbe')
            check('W23 fallback runs inside the open dialog', bool(probe) and probe['inDialog'] and probe['tag'] == 'TEXTAREA', probe)
            check('W24 fallback copies the full recovery code', bool(probe) and (probe['value'] or '').strip() == code_text, probe)
            flash = pg.inner_text('dialog[open] .sync-flash').strip() if pg.locator('dialog[open] .sync-flash').count() else ''
            check('W25 copy success is confirmed', '已复制' in flash, flash)

            # both paths blocked -> text gets selected and the user is told what to do
            pg.evaluate("""() => {
              window.__copyProbe = null;
              document.execCommand = function (cmd) {
                const ae = document.activeElement;
                window.__copyProbe = { cmd, inDialog: !!(ae && ae.closest && ae.closest('dialog[open]')) };
                return false;
              };
            }""")
            pg.click(copy_btn)
            pg.wait_for_timeout(350)
            probe2 = pg.evaluate('() => window.__copyProbe')
            flash2 = pg.inner_text('dialog[open] .sync-flash').strip() if pg.locator('dialog[open] .sync-flash').count() else ''
            sel = pg.evaluate('() => String(window.getSelection())')
            check('W26 when copy is blocked the code is selected for manual copy',
                  '已选中文字' in flash2 and sel.replace(' ', '').replace('\n', '') == code_text.replace(' ', ''), f'{flash2} | sel={sel!r}')
            check('W27 blocked fallback also ran inside the dialog', bool(probe2) and probe2['inDialog'], probe2)
            shot(pg, 'welcome-recovery-fallback-390.png')

            pg.click('dialog[open] .sheet__foot button:has-text("我已保存")')
            closed = wait(lambda: pg.locator('dialog[open]').count() == 0, timeout=4)
            pg.wait_for_timeout(500)
            check('W28 after saving the code the welcome page shows all three steps done',
                  bool(closed) and pg.locator('.welcome').count() == 1 and pg.locator('.wcard.is-done .wcard__badge').count() == 3,
                  pg.locator('.wcard').all_inner_texts())
            check('W29 family step names the new family', pg.locator('.welcome').count() == 1 and '小芽测试家' in pg.locator('.wcard').nth(1).inner_text(),
                  pg.locator('.wcard').nth(1).inner_text().replace('\n', ' | ') if pg.locator('.welcome').count() else '(welcome gone)')
            shot(pg, 'welcome-all-done-390.png')

            # ---------- 6. start using the app ----------
            pg.click('.welcome__foot .btn--primary:has-text("开始记录")')
            pg.wait_for_timeout(700)
            check('W30 开始记录 enters the app', pg.locator('.welcome').count() == 0 and pg.locator('.dock__cta').count() == 1)
            check('W31 onboarding flag is remembered', pg.evaluate("() => localStorage.getItem('sprout.onboarded.v1')") == '1')
            check('W32 document title is the baby page', pg.title() == '小满的成长记录 · 小芽日记', pg.title())
            pg.reload(wait_until='networkidle')
            pg.wait_for_timeout(1200)
            check('W33 reload goes straight to the app, not the welcome page',
                  pg.locator('.welcome').count() == 0 and pg.locator('.dock__cta').count() == 1)

            # ---------- 7. settings: name, GitHub link, native file inputs ----------
            pg.click('.avatar-btn')
            pg.wait_for_selector('#settings-title')
            pg.wait_for_timeout(400)
            check('W34 settings colophon uses 小芽日记', '小芽日记' in pg.inner_text('.settings-colophon') and '芽记' not in pg.inner_text('.settings-colophon'), pg.inner_text('.settings-colophon'))
            sstar = pg.locator('.settings-star')
            check('W35 settings has a GitHub star link', sstar.get_attribute('href') == REPO and sstar.get_attribute('target') == '_blank')
            file_probe = pg.evaluate("""() => Array.from(document.querySelectorAll('dialog[open] .file-btn')).map((label) => {
              label.scrollIntoView({ block: 'center' });
              const input = label.querySelector('input[type=file]');
              const lr = label.getBoundingClientRect();
              const ir = input.getBoundingClientRect();
              const hit = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
              return {
                label: label.innerText.trim(),
                accept: input.getAttribute('accept'),
                covers: Math.abs(lr.left - ir.left) < 1.5 && Math.abs(lr.top - ir.top) < 1.5 && Math.abs(lr.width - ir.width) < 1.5 && Math.abs(lr.height - ir.height) < 1.5,
                hitIsInput: hit === input,
                hiddenInputs: Array.from(document.querySelectorAll('dialog[open] input[type=file]')).filter((i) => i.closest('.sr-only') || i.getAttribute('aria-hidden') === 'true').length,
              };
            })""")
            check('W36 one visible native file input (JSON restore)', len(file_probe) == 1 and '从 JSON 备份恢复' in file_probe[0]['label'] and 'CSV' not in pg.inner_text('dialog[open] .sheet__scroll'), file_probe)
            check('W37 the native input covers its button face and receives the tap',
                  all(f['covers'] and f['hitIsInput'] for f in file_probe) and all(f['hiddenInputs'] == 0 for f in file_probe), file_probe)
            pg.locator('.settings-star').scroll_into_view_if_needed()
            pg.wait_for_timeout(300)
            shot(pg, 'settings-star-and-import-390.png')
            with pg.expect_file_chooser() as fc:
                pg.locator('dialog[open] .file-btn:has-text("从 JSON 备份恢复")').click()
            check('W38 tapping 从 JSON 备份恢复 opens the file chooser', fc.value is not None)
            fc.value.set_files([])
            order = pg.evaluate("() => Array.from(document.querySelectorAll('dialog[open] input[type=file]')).map(i => i.getAttribute('accept'))")
            check('W39 CSV input is gone, only JSON restore remains', len(order) == 1 and order[0].startswith('.json'), order)
            pg.click('dialog[open] .sheet__close')
            pg.wait_for_timeout(450)

            # ---------- 8. cleanup: dissolve the test family through the UI ----------
            closed = dissolve(pg)
            made_family = not bool(closed)
            check('W40 test family was dissolved', bool(closed))

            real_errs = [e for e in pg.errs if not any(t in str(e[1]) for t in ('401', 'Failed to load resource'))]
            check('W41 no unexpected console errors', len(real_errs) == 0, real_errs)
        finally:
            if made_family:
                # A failed run must not leave a test family on the server.
                if dissolve(pg):
                    made_family = False
            try:
                ctx.close()
            except Exception:
                pass
            b.close()
        if made_family:
            print('WARNING: test family not dissolved')
        print('WELCOME OK' if OK else 'WELCOME FAILED')
        sys.exit(0 if OK else 1)


if __name__ == '__main__':
    main()
